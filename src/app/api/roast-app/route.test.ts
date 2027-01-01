import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getUser = vi.fn()
vi.mock('@/utils/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser },
    from: () => ({
      select: () => ({ eq: async () => ({ data: [{ lot_code: 'DEMO-TRA', inventory_id: 'inv-1' }], error: null }) }),
    }),
  }),
}))

import { GET } from './route'

const fetchMock = vi.fn()

describe('GET /api/roast-app', () => {
  beforeEach(() => {
    vi.stubEnv('VENTAS_API_KEY', 'dv_test')
    vi.stubEnv('VENTAS_USER_ID', 'owner')
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getUser.mockResolvedValue({ data: { user: { id: 'owner' } }, error: null })
    fetchMock.mockImplementation(async (url: string) =>
      Response.json(url.endsWith('/envases') ? { envases: [{ codigo: 'E-01' }] } : { lotes: [{ codigo: 'DEMO-TRA' }] })
    )
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    fetchMock.mockReset()
  })

  it('returns containers and green lots to the owner', async () => {
    const res = await GET()
    expect(await res.json()).toEqual({
      enabled: true,
      picking: false,
      containers: [{ codigo: 'E-01' }],
      greenLots: [{ codigo: 'DEMO-TRA' }],
      lotCoffees: { 'DEMO-TRA': 'inv-1' },
    })
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer dv_test')
  })

  it('rejects visitors without a session', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null })
    expect((await GET()).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['another account', () => getUser.mockResolvedValue({ data: { user: { id: 'other' } }, error: null })],
    ['a missing key', () => vi.stubEnv('VENTAS_API_KEY', '')],
    ['a missing owner', () => vi.stubEnv('VENTAS_USER_ID', '')],
  ])('stays off for %s', async (_, arrange) => {
    arrange()
    expect(await (await GET()).json()).toEqual({ enabled: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 502 when the roasting app fails', async () => {
    fetchMock.mockResolvedValue(Response.json({ detail: 'x' }, { status: 401 }))
    expect((await GET()).status).toBe(502)
  })
})
