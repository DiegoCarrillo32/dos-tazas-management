import { describe, expect, it } from 'vitest'
import type { InventoryRecord } from '@/types'
import type { RoastAppStock } from '@/types/roastApp'
import { greenStock } from './greenStock'

const item = { id: 'honey', category: 'green_coffee', stock_grams: -29322, low_stock_threshold_kg: null } as InventoryRecord
const lot = (codigo: string, gramos: number, nivel = 'ok', de_cliente = false) => ({ id: 1, nombre: codigo, codigo, gramos, nivel, de_cliente })
const app = (greenLots: ReturnType<typeof lot>[]): RoastAppStock => ({
  enabled: true, picking: true, containers: [], greenLots, lotCoffees: { A: 'honey', B: 'honey', C: 'other' },
})

describe('greenStock', () => {
  it("adds up the coffee's lots in the roasting app, not our own count", () => {
    expect(greenStock(item, app([lot('A', 1000, 'bajo'), lot('B', 40000), lot('C', 7000), lot('A', 500, 'ok', true)])))
      .toEqual({ grams: 41000, low: false })
  })
  it('is low when all its lots are', () => {
    expect(greenStock(item, app([lot('A', 1000, 'bajo')]))).toEqual({ grams: 1000, low: true })
  })
  it("never falls back to our count when the roasting app's isn't known", () => {
    expect(greenStock(item, undefined).grams).toBeNull()
    expect(greenStock(item, app([lot('C', 7000)]))).toEqual({ grams: null, low: false })
  })
  it('keeps our count for accounts without the roasting app', () => {
    expect(greenStock({ ...item, stock_grams: 4000 }, { enabled: false })).toEqual({ grams: 4000, low: true })
  })
})
