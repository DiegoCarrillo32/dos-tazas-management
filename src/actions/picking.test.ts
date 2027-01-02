import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '11111111-1111-4111-8111-111111111111'
type Order = Record<string, unknown>
let order: Order
let updates: Order[]
let saveError: { message: string } | null

// A one-row stand-in for the orders table.
const table = () => {
  let update: Order | null = null
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    is: () => q,
    update: (values: Order) => { update = values; return q },
    single: async () => finish(),
    then: (resolve: (v: unknown) => void) => resolve(finish()),
  }
  const finish = () => {
    if (!update) return { data: order, error: null }
    if (saveError) return { data: null, error: saveError }
    updates.push(update)
    return { data: { ...order, ...update }, error: null }
  }
  return q
}
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
    from: table,
  }),
}))

import { pickOrder, printStickers, undoPick } from './picking'
import { deleteOrder, updateFulfillmentStatus, updateOrder } from './orders'

const fetchMock = vi.fn()
const answer = { pedido_id: ID, fecha: '2027-01-01T18:57:05Z', repetido: false, salidas: [{ id: 5, envase: 'E-01', gramos: 1000 }] }
const picking = { fecha: answer.fecha, salidas: answer.salidas }
const parts = [{ container: 'E-01', bags: 4, grams: null }]

beforeEach(() => {
  order = {
    amount_grams: 1000, bag_count: 4, preparation_method: 'Auto-Drip', inventory_id: 'inv-1',
    fulfillment_status: 'pending', picking: null, customers: { full_name: 'Marta' },
  }
  updates = []
  saveError = null
  vi.stubEnv('VENTAS_API_KEY', 'dv_test')
  vi.stubEnv('VENTAS_USER_ID', 'owner')
  vi.stubEnv('VENTAS_ALISTAR', 'true')
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockImplementation(async () => Response.json({ pedidos: [answer] }, { status: 201 }))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

describe('pickOrder', () => {
  it('deducts in the roasting app and saves what came out', async () => {
    const res = await pickOrder({ id: ID, parts })
    expect(res?.data).toEqual({ recovered: false })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      pedidos: [{
        pedido_id: ID,
        para: 'Marta',
        salidas: [{ envase: 'E-01', bolsas: 4, bolsa_g: 250, molienda: 'coffee_maker' }],
      }],
    })
    expect(updates).toEqual([{ picking, fulfillment_status: 'roasted' }])
  })

  it('shows the reason and saves nothing when there is not enough coffee', async () => {
    fetchMock.mockImplementation(async (url: string) => url.endsWith('/salidas')
      ? Response.json({ detail: 'No alcanza: quedan 300 g.' }, { status: 409 })
      : Response.json({ detail: 'x' }, { status: 404 }))
    expect((await pickOrder({ id: ID, parts }))?.serverError).toBe('No alcanza: quedan 300 g.')
    expect(updates).toEqual([])
  })

  it('recovers a picking whose answer was lost', async () => {
    fetchMock.mockImplementation(async (url: string) => url.endsWith('/salidas')
      ? Response.json({ detail: 'Ya se alistó con otros datos.' }, { status: 409 })
      : Response.json(answer))
    expect((await pickOrder({ id: ID, parts }))?.data).toEqual({ recovered: true })
    expect(updates[0].picking).toEqual(picking)
  })

  it('says it is safe to retry when the roasting app does not answer', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'))
    expect((await pickOrder({ id: ID, parts }))?.serverError).toBe('pick_no_answer')
  })

  it.each([
    ['it is switched off', () => vi.stubEnv('VENTAS_ALISTAR', ''), 'pick_off'],
    ['the account is another', () => vi.stubEnv('VENTAS_USER_ID', 'other'), 'pick_off'],
    ['it was already picked', () => { order.picking = picking }, 'pick_already'],
    ['it was packed before picking existed', () => { order.fulfillment_status = 'roasted' }, 'pick_already_packed'],
  ])('does not call the roasting app when %s', async (_, arrange, message) => {
    arrange()
    expect((await pickOrder({ id: ID, parts }))?.serverError).toBe(message)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('undoPick', () => {
  it('puts the coffee back and the order returns to pending', async () => {
    order = { ...order, picking, fulfillment_status: 'delivered' }
    expect((await undoPick({ id: ID }))?.data).toEqual({ success: true })
    expect(fetchMock.mock.calls[0][0]).toMatch(`/salidas/${ID}/anular`)
    expect(updates).toEqual([{ picking: null, fulfillment_status: 'pending' }])
  })

  it('keeps the order picked when the coffee cannot go back', async () => {
    fetchMock.mockResolvedValue(Response.json({ detail: 'El envase ya se volvió a llenar.' }, { status: 409 }))
    expect((await undoPick({ id: ID }))?.serverError).toBe('El envase ya se volvió a llenar.')
    expect(updates).toEqual([])
  })
})

describe('printStickers', () => {
  beforeEach(() => { order = { ...order, picking, fulfillment_status: 'roasted' } })

  it('prints one per bag without a body, or a single one of a part', async () => {
    fetchMock.mockImplementation(async () => Response.json({}))
    expect((await printStickers({ id: ID }))?.data).toEqual({ success: true })
    await printStickers({ id: ID, partId: 5 })
    expect(fetchMock.mock.calls[0][0]).toMatch(`/salidas/${ID}/imprimir`)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: undefined })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ stickers: [{ salida_id: 5, copias: 1 }] })
  })

  it('asks once and does not invite to retry when there is no answer', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'))
    expect((await printStickers({ id: ID }))?.serverError).toBe('print_no_answer')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows why when the printer is off', async () => {
    fetchMock.mockResolvedValue(Response.json({ detail: 'La impresora está apagada.' }, { status: 409 }))
    expect((await printStickers({ id: ID }))?.serverError).toBe('La impresora está apagada.')
  })

  it("refuses orders that aren't picked and parts of another one", async () => {
    expect((await printStickers({ id: ID, partId: 99 }))?.serverError).toBe('print_not_picked')
    order.picking = null
    expect((await printStickers({ id: ID }))?.serverError).toBe('print_not_picked')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('orders while picking is on', () => {
  it.each(['roasted', 'delivered'] as const)('only leave pending by picking them (%s)', async (status) => {
    expect((await updateFulfillmentStatus({ id: ID, status }))?.serverError).toBe('pick_before_packing')
    expect(updates).toEqual([])
  })

  it('can be delivered once picked, but not sent back to pending', async () => {
    order = { ...order, picking, fulfillment_status: 'roasted' }
    expect((await updateFulfillmentStatus({ id: ID, status: 'delivered' }))?.serverError).toBeUndefined()
    expect((await updateFulfillmentStatus({ id: ID, status: 'pending' }))?.serverError).toBe('pick_undo_before_pending')
  })

  it('can be delivered without picking if they were already packed', async () => {
    order.fulfillment_status = 'roasted'
    expect((await updateFulfillmentStatus({ id: ID, status: 'delivered' }))?.serverError).toBeUndefined()
  })

  it('can be delivered without picking while it is off', async () => {
    vi.stubEnv('VENTAS_ALISTAR', '')
    expect((await updateFulfillmentStatus({ id: ID, status: 'delivered' }))?.serverError).toBeUndefined()
  })

  it('cannot be deleted or have their coffee changed once picked', async () => {
    order.picking = picking
    expect((await deleteOrder({ id: ID }))?.serverError).toBe('pick_undo_before_delete')
    expect((await updateOrder({ id: ID, params: { bag_count: 2 } }))?.serverError).toBe('pick_undo_before_edit')
    expect((await updateOrder({ id: ID, params: { total_price: 9000 } }))?.serverError).toBeUndefined()
  })
})
