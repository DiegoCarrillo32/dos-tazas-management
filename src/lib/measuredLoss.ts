import type { SupabaseClient } from '@supabase/supabase-js'
import type { UserSettingsRecord } from '@/types'
import { callRoastApp, roastAppKey } from './roastApp'

interface MeasuredLoss {
  general_pct: number | null
  cafes: { codigo: string; merma_pct: number | null }[]
}

const isLoss = (pct: number | null | undefined): pct is number =>
  typeof pct === 'number' && pct > 0 && pct < 100

/**
 * Settings with the roast loss the roasting app measured for this coffee: the
 * average of its lots, or the general one when none of them has it. Without an
 * answer the settings stay as they are, so an order can always be saved.
 */
export async function withMeasuredLoss(
  supabase: SupabaseClient,
  userId: string,
  settings: UserSettingsRecord,
  inventoryId: string | null | undefined
): Promise<UserSettingsRecord> {
  const key = roastAppKey(userId)
  if (!key || !inventoryId) return settings

  try {
    const [{ general_pct, cafes }, { data: links, error }] = await Promise.all([
      callRoastApp<MeasuredLoss>(key, '/merma', undefined, 5_000),
      supabase.from('roast_app_lots').select('lot_code').eq('user_id', userId).eq('inventory_id', inventoryId),
    ])
    if (error) throw new Error(error.message)

    const codes = new Set((links ?? []).map((l) => l.lot_code))
    const measured = cafes.filter((c) => codes.has(c.codigo)).map((c) => c.merma_pct).filter(isLoss)
    const loss = measured.length
      ? measured.reduce((sum, pct) => sum + pct, 0) / measured.length
      : general_pct
    if (!isLoss(loss)) return settings

    return {
      ...settings,
      roasted_output_per_roast_grams: Number(settings.green_input_per_roast_grams) * (1 - loss / 100),
    }
  } catch (err) {
    console.error('Using the roast loss from settings:', err)
    return settings
  }
}
