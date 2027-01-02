import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '11111111-1111-4111-8111-111111111111'
type Order = Record<string, unknown>
let order: Order
let siblings: Order[]
let updates: Order[]
let saveError: { message: string } | null

// One row, plus the lines delivered with it, standing in for the orders table.
const table = () => {
  let update: Order | null = null
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    is: () => q,
    or: () => q,
    in: () => q,
    update: (values: Order) => { update = values; return q },
    insert: () => q,
    single: async () => finish(),
    then: (resolve: (v: unknown) => void) =>
      resolve(update ? finish() : { data: [order, ...siblings], error: null }),
  }
  const finish = () => {
    if (!update) return { data: order, error: null }
    if (saveError) return { data: null, error: saveError }
    updates.push(update)
    return { data: { ...order, ...update }, error: null }
  }
  return q
}
const rpc = vi.hoisted(() => vi.fn())
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
    from: table,
    rpc,
  }),
}))

import { packOrders, printStickers, undoPick } from './picking'
import { createOrder, deleteOrder, updateFulfillmentStatus, updateOrder } from './orders'

const fetchMock = vi.fn()
const PART = `${ID}-1`
const answer = { pedido_id: PART, fecha: '2027-01-01T18:57:05Z', repetido: false, salidas: [{ id: 5, envase: 'E-01', gramos: 1000, bolsas: 4 }] }
const picking = { pedido_id: PART, fecha: answer.fecha, salidas: answer.salidas }
const parts = [{ container: 'E-01', bags: 4, grams: null }]

beforeEach(() => {
  siblings = []
  order = {
    id: ID, amount_grams: 1000, bag_count: 4, preparation_method: 'Auto-Drip', inventory_id: 'inv-1',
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
  rpc.mockReset()
})

describe('packOrders', () => {
  it('deducts in the roasting app and saves what came out', async () => {
    const res = await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }] })
    expect(res?.data).toEqual({ recovered: false, packed: [{ id: ID, part: picking }] })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      pedidos: [{
        pedido_id: PART,
        para: 'Marta',
        salidas: [{ envase: 'E-01', bolsas: 4, bolsa_g: 250, molienda: 'coffee_maker' }],
      }],
    })
    expect(updates).toEqual([{ picking: [picking], fulfillment_status: 'roasted' }])
  })

  it('packs part of the bags and the order stays pending, then the rest', async () => {
    const first = { ...picking, salidas: [{ ...picking.salidas[0], bolsas: 3, gramos: 750 }] }
    fetchMock.mockImplementation(async () => Response.json({ pedidos: [first] }))
    await packOrders({ orders: [{ id: ID, pedidoId: PART, parts: [{ container: 'E-01', bags: 3, grams: null }] }] })
    expect(updates[0]).toEqual({ picking: [first], fulfillment_status: 'pending' })

    order.picking = [first]
    const last = { ...picking, pedido_id: `${ID}-2`, salidas: [{ ...picking.salidas[0], bolsas: 1, gramos: 250 }] }
    fetchMock.mockImplementation(async () => Response.json({ pedidos: [last] }))
    await packOrders({ orders: [{ id: ID, pedidoId: `${ID}-2`, parts: [{ container: 'E-01', bags: 1, grams: null }] }] })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).pedidos[0].pedido_id).toBe(`${ID}-2`)
    expect(updates[1]).toEqual({ picking: [first, last], fulfillment_status: 'roasted' })
  })

  it('shows the reason and saves nothing when there is not enough coffee', async () => {
    fetchMock.mockImplementation(async (url: string) => url.endsWith('/salidas')
      ? Response.json({ detail: 'No alcanza: quedan 300 g.' }, { status: 409 })
      : Response.json({ detail: 'x' }, { status: 404 }))
    expect((await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }] }))?.serverError).toBe('No alcanza: quedan 300 g.')
    expect(updates).toEqual([])
  })

  it('recovers a picking whose answer was lost', async () => {
    fetchMock.mockImplementation(async (url: string) => url.endsWith('/salidas')
      ? Response.json({ detail: 'Ya se alistó con otros datos.' }, { status: 409 })
      : Response.json(answer))
    expect((await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }] }))?.data).toEqual({ recovered: true, packed: [{ id: ID, part: picking }] })
    expect(updates[0].picking).toEqual([picking])
  })

  it('does not pack again when the answer was lost after saving', async () => {
    order = { ...order, picking: [picking], fulfillment_status: 'roasted' }
    await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }] })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).pedidos[0].pedido_id).toBe(PART)
    expect(updates).toEqual([{ picking: [picking], fulfillment_status: 'roasted' }])
  })

  it('packs several orders in a single call', async () => {
    const OTHER = '22222222-2222-4222-8222-222222222222'
    siblings = [{ ...order, id: OTHER, customers: { full_name: 'Luis' } }]
    const second = { ...picking, pedido_id: `${OTHER}-1` }
    fetchMock.mockImplementation(async () => Response.json({ pedidos: [answer, second] }))
    const res = await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }, { id: OTHER, pedidoId: `${OTHER}-1`, parts }] })
    expect(res?.data?.packed).toEqual([{ id: ID, part: picking }, { id: OTHER, part: second }])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).pedidos.map((p: { para: string }) => p.para)).toEqual(['Marta', 'Luis'])
  })

  it('says it is safe to retry when the roasting app does not answer', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'))
    expect((await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }] }))?.serverError).toBe('pick_no_answer')
  })

  it.each([
    ['it is switched off', () => vi.stubEnv('VENTAS_ALISTAR', ''), 'pick_off'],
    ['the account is another', () => vi.stubEnv('VENTAS_USER_ID', 'other'), 'pick_off'],
    ['it was already packed', () => { order.fulfillment_status = 'roasted' }, 'pick_already'],
    ['there are more bags than are left', () => { order.picking = [{ ...picking, pedido_id: `${ID}-2` }] }, 'pick_bags_mismatch'],
  ])('does not call the roasting app when %s', async (_, arrange, message) => {
    arrange()
    expect((await packOrders({ orders: [{ id: ID, pedidoId: PART, parts }] }))?.serverError).toBe(message)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('undoPick', () => {
  it('puts the coffee back and the order returns to pending', async () => {
    order = { ...order, picking: [picking], fulfillment_status: 'delivered' }
    expect((await undoPick({ id: ID, pedidoId: PART }))?.data).toEqual({ success: true })
    expect(fetchMock.mock.calls[0][0]).toMatch(`/salidas/${PART}/anular`)
    // The second update brings the order's other lines back from delivered.
    expect(updates).toEqual([{ picking: null, fulfillment_status: 'pending' }, { fulfillment_status: 'roasted' }])
  })

  it('keeps the other parts', async () => {
    const second = { ...picking, pedido_id: `${ID}-2` }
    order.picking = [picking, second]
    await undoPick({ id: ID, pedidoId: PART })
    expect(updates[0].picking).toEqual([second])
  })

  it('keeps the order picked when the coffee cannot go back', async () => {
    order.picking = [picking]
    fetchMock.mockResolvedValue(Response.json({ detail: 'El envase ya se volvió a llenar.' }, { status: 409 }))
    expect((await undoPick({ id: ID, pedidoId: PART }))?.serverError).toBe('El envase ya se volvió a llenar.')
    expect(updates).toEqual([])
  })
})

describe('printStickers', () => {
  beforeEach(() => { order = { ...order, picking: [picking], fulfillment_status: 'roasted' } })

  it('prints one per bag, or a single one of a part, in the shape chosen', async () => {
    fetchMock.mockImplementation(async () => Response.json({}))
    expect((await printStickers({ id: ID, pedidoId: PART, shape: 'vertical' }))?.data).toEqual({ success: true })
    await printStickers({ id: ID, pedidoId: PART, partId: 5, shape: 'vertical' })
    expect(fetchMock.mock.calls[0][0]).toMatch(`/salidas/${PART}/imprimir`)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ stickers: [{ salida_id: 5, copias: 4, tipo: 'cafe', sentido: 'vertical' }] })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ stickers: [{ salida_id: 5, copias: 1, tipo: 'cafe', sentido: 'vertical' }] })
  })

  it('sends only what was written by hand', async () => {
    fetchMock.mockImplementation(async () => Response.json({}))
    await printStickers({ id: ID, pedidoId: PART, shape: 'vertical', colors: { 5: { agtron: 61.5 } } })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stickers).toEqual([{ salida_id: 5, copias: 4, tipo: 'cafe', sentido: 'vertical', agtron: 61.5 }])
  })

  it('asks once and does not invite to retry when there is no answer', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'))
    expect((await printStickers({ id: ID, pedidoId: PART, shape: 'vertical' }))?.serverError).toBe('print_no_answer')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows why when the printer is off', async () => {
    fetchMock.mockResolvedValue(Response.json({ detail: 'La impresora está apagada.' }, { status: 409 }))
    expect((await printStickers({ id: ID, pedidoId: PART, shape: 'vertical' }))?.serverError).toBe('La impresora está apagada.')
  })

  it("refuses orders that aren't picked and parts of another one", async () => {
    expect((await printStickers({ id: ID, pedidoId: PART, partId: 99, shape: 'vertical' }))?.serverError).toBe('print_not_picked')
    order.picking = null
    expect((await printStickers({ id: ID, pedidoId: PART, shape: 'vertical' }))?.serverError).toBe('print_not_picked')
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

  it('are only delivered once all their coffees are packed', async () => {
    order = { ...order, picking: [picking], fulfillment_status: 'roasted' }
    siblings = [{ id: 'other', delivery_id: ID, fulfillment_status: 'pending', picking: null }]
    expect((await updateFulfillmentStatus({ id: ID, status: 'delivered' }))?.serverError).toBe('pick_before_packing')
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

describe('green coffee', () => {
  const edits = async () => {
    rpc.mockResolvedValue({ data: 1000, error: null })
    // The same row also stands in for the settings.
    Object.assign(order, { green_input_per_roast_grams: 1000, roasted_output_per_roast_grams: 800 })
    const params = { customer_id: 'c-1', inventory_id: 'inv-1', preparation_method: 'Drip', roast_level: 'Medium', bag_count: 1, amount_grams: 500, total_price: 5000 }
    const results = [
      await createOrder(params),
      await updateOrder({ id: ID, params: { amount_grams: 500 } }),
      await deleteOrder({ id: ID }),
    ]
    for (const res of results) expect(res?.serverError ?? res?.validationErrors).toBeUndefined()
  }

  it('is not moved by orders when the roasting app counts it', async () => {
    await edits()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('is still moved by orders in the other accounts', async () => {
    vi.stubEnv('VENTAS_USER_ID', 'someone-else')
    await edits()
    expect(rpc.mock.calls.map(([, args]) => args.p_delta)).toEqual([-625, 625, 1250])
  })
})
