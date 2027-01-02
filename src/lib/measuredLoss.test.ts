import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { UserSettingsRecord } from '@/types'
import { roastLossPercentage } from '@/utils/calculations'
import { withMeasuredLoss } from './measuredLoss'

const settings = { green_input_per_roast_grams: 960, roasted_output_per_roast_grams: 768 } as UserSettingsRecord
const fetchMock = vi.fn()
let codes: string[]

const supabase = {
  from: () => {
    const q = {
      select: () => q,
      eq: () => q,
      then: (resolve: (v: unknown) => void) =>
        resolve({ data: codes.map((lot_code) => ({ lot_code })), error: null }),
    }
    return q
  },
} as unknown as SupabaseClient

const lossFor = async (userId = 'owner', inventoryId: string | null = 'inv-1') =>
  roastLossPercentage(await withMeasuredLoss(supabase, userId, settings, inventoryId))

beforeEach(() => {
  codes = ['DEM-1', 'DEM-2']
  vi.stubEnv('VENTAS_API_KEY', 'dv_test')
  vi.stubEnv('VENTAS_USER_ID', 'owner')
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockImplementation(async () => Response.json({
    general_pct: 15,
    cafes: [
      { codigo: 'DEM-1', merma_pct: 16 },
      { codigo: 'DEM-2', merma_pct: 15 },
      { codigo: 'FCC-1', merma_pct: 12 },
      { codigo: 'NEW-1', merma_pct: null },
    ],
  }))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

describe('withMeasuredLoss', () => {
  it("averages the loss of the coffee's own lots", async () => {
    expect(await lossFor()).toBeCloseTo(15.5)
  })

  it('uses the general loss when its lots have none', async () => {
    codes = ['NEW-1']
    expect(await lossFor()).toBeCloseTo(15)
    codes = []
    expect(await lossFor()).toBeCloseTo(15)
  })

  it('keeps the settings when the roasting app fails or has no number', async () => {
    fetchMock.mockRejectedValueOnce(new Error('timeout'))
    expect(await lossFor()).toBeCloseTo(20)
    fetchMock.mockResolvedValueOnce(Response.json({ general_pct: null, cafes: [] }))
    expect(await lossFor()).toBeCloseTo(20)
  })

  it('does not ask for other accounts or orders without a coffee', async () => {
    expect(await lossFor('someone-else')).toBeCloseTo(20)
    expect(await lossFor('owner', null)).toBeCloseTo(20)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
