import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const getUser = vi.fn()
vi.mock('@/utils/supabase/server', () => ({ createClient: async () => ({ auth: { getUser } }) }))

import { GET } from './route'

const fetchMock = vi.fn()
const ask = (pedido: string) => GET(new Request(`http://localhost/api/roast-app/sticker/colors?pedido=${pedido}`))

beforeEach(() => {
  vi.stubEnv('VENTAS_API_KEY', 'dv_test')
  vi.stubEnv('VENTAS_USER_ID', 'owner')
  vi.stubGlobal('fetch', fetchMock)
  getUser.mockResolvedValue({ data: { user: { id: 'owner' } }, error: null })
  fetchMock.mockImplementation(async () => Response.json({ salidas: [
    { id: 8, agtron: null, sticker: { nivel: 'Medio', agtron: 56, medida: null, de: 'perfil' } },
    { id: 9, agtron: null, sticker: null },
  ] }))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

it('brings what each sticker will say', async () => {
  expect(await (await ask('abc-1')).json()).toEqual({
    8: { level: 'Medio', agtron: 56, source: 'perfil' },
    9: { level: null, agtron: null, source: null },
  })
  expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/ventas\/salidas\/abc-1$/)
})

it('is only for the connected account and a real id', async () => {
  expect((await ask('../llave')).status).toBe(400)
  getUser.mockResolvedValue({ data: { user: { id: 'other' } }, error: null })
  expect((await ask('abc-1')).status).toBe(401)
  expect(fetchMock).not.toHaveBeenCalled()
})
