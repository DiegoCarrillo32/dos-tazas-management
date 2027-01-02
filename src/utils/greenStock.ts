import type { InventoryRecord } from '@/types'
import type { RoastAppStock } from '@/types/roastApp'

/**
 * How much green coffee is left. An account connected to the roasting app has a
 * single balance, the one kept there; the others count it here. Null when it
 * isn't known: no answer yet, or no lot linked to this coffee.
 */
export function greenStock(item: InventoryRecord, roastApp: RoastAppStock | undefined): { grams: number | null; low: boolean } {
  if (!roastApp) return { grams: null, low: false }
  if (!roastApp.enabled) {
    return { grams: item.stock_grams, low: item.stock_grams < (item.low_stock_threshold_kg ?? 5) * 1000 }
  }
  const lots = roastApp.greenLots.filter((l) => !l.de_cliente && roastApp.lotCoffees[l.codigo] === item.id)
  if (lots.length === 0) return { grams: null, low: false }
  return {
    grams: lots.reduce((sum, l) => sum + l.gramos, 0),
    // A harvest running out is fine while another one of the same coffee isn't.
    low: lots.every((l) => l.nivel !== 'ok'),
  }
}
