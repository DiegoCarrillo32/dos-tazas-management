import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getUser = vi.fn()
vi.mock('@/utils/supabase/server', () => ({ createClient: async () => ({ auth: { getUser } }) }))

import { GET } from './route'

const fetchMock = vi.fn()
const ask = (query: string) => GET(new Request(`http://localhost/api/roast-app/sticker?${query}`))

describe('GET /api/roast-app/sticker', () => {
  beforeEach(() => {
    vi.stubEnv('VENTAS_API_KEY', 'dv_test')
    vi.stubEnv('VENTAS_USER_ID', 'owner')
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getUser.mockResolvedValue({ data: { user: { id: 'owner' } }, error: null })
    fetchMock.mockImplementation(async () => new Response('png'))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    fetchMock.mockReset()
  })

  it('brings the image in the shape asked for', async () => {
    const res = await ask('pedido=abc-1&part=12&shape=vertical&attempt=0')
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(await res.text()).toBe('png')
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/ventas\/salidas\/abc-1\/etiqueta\.png\?salida_id=12&tipo=cafe&sentido=vertical$/)
  })

  it('shows the level and Agtron written by hand', async () => {
    await ask('pedido=abc-1&part=12&shape=vertical&level=Medio+claro&agtron=61.5')
    expect(fetchMock.mock.calls[0][0]).toMatch(/&sentido=vertical&nivel=Medio\+claro&agtron=61\.5$/)
    expect((await ask('pedido=abc-1&part=12&shape=vertical&agtron=200')).status).toBe(400)
  })

  it.each(['pedido=../llave&part=1&shape=vertical', 'pedido=abc&part=1%26x&shape=vertical', 'pedido=abc&part=1&shape=otra'])('refuses %s', async (query) => {
    expect((await ask(query)).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is only for the connected account', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'other' } }, error: null })
    expect((await ask('pedido=abc&part=1&shape=vertical')).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
