import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) } }),
}))

import { printSample, takeSample, undoSample } from './samples'
import { GET } from '@/app/api/roast-app/samples/route'

const ID = 'muestra-11111111-1111-4111-8111-111111111111'
const ORDER = '11111111-1111-4111-8111-111111111111-1'
const fetchMock = vi.fn()
const sent = () => ({ url: fetchMock.mock.calls[0][0].split('/api/ventas')[1], body: JSON.parse(fetchMock.mock.calls[0][1].body) })

beforeEach(() => {
  vi.stubEnv('VENTAS_API_KEY', 'dv_test')
  vi.stubEnv('VENTAS_USER_ID', 'owner')
  vi.stubEnv('VENTAS_ALISTAR', 'true')
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockImplementation(async () => Response.json({}))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

describe('samples', () => {
  it('deducts them under an id that says they are samples', async () => {
    await takeSample({ id: ID, container: 'E-01', bags: 3, grams: 50, grind: 'Drip' })
    expect(sent()).toEqual({
      url: '/salidas',
      body: { pedidos: [{ pedido_id: ID, para: 'Muestra', motivo: 'muestra', salidas: [{ envase: 'E-01', bolsas: 3, bolsa_g: 50, molienda: 'drip' }] }] },
    })
  })

  it('prints them round', async () => {
    await printSample({ id: ID, partId: 7, copies: 3 })
    expect(sent()).toEqual({
      url: `/salidas/${ID}/imprimir`,
      body: { stickers: [{ salida_id: 7, copias: 3, tipo: 'cafe', sentido: 'circulo' }] },
    })
  })

  it('never prints again by itself when there is no answer', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'))
    expect((await printSample({ id: ID, partId: 7, copies: 1 }))?.serverError).toBe('print_no_answer')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("can't touch an order, nor work with picking off", async () => {
    expect((await undoSample({ id: ORDER }))?.validationErrors).toBeTruthy()
    vi.stubEnv('VENTAS_ALISTAR', 'false')
    expect((await undoSample({ id: ID }))?.serverError).toBe('pick_off')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists only the samples that are still out', async () => {
    const out = { id: 7, pedido_id: ID, fecha: '2027-01-02T12:00:00-06:00', anulada: false, envase: 'E-01', gramos: 150, bolsas: 3, cafe: 'Miel' }
    fetchMock.mockImplementation(async () => Response.json({
      salidas: [out, { ...out, id: 8, anulada: true }, { ...out, id: 9, pedido_id: ORDER }, { ...out, id: 10, pedido_id: null }],
    }))
    expect(await (await GET()).json()).toEqual([
      { id: ID, partId: 7, date: out.fecha, container: 'E-01', coffee: 'Miel', grams: 150, bags: 3 },
    ])
  })
})
