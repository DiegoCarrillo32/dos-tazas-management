import { describe, expect, it } from 'vitest'
import { distinctOrders, type RepeatableOrder } from './repeatOrders'
import { formatBags, normalizeText } from '@/lib/format'

const order = (id: string, over: Partial<RepeatableOrder> = {}): RepeatableOrder => ({
  id, inventory_id: 'a', preparation_method: 'Whole Bean', roast_level: 'Medium',
  amount_grams: 1000, bag_count: 1, bag_type_id: null, total_price: 9500, ...over,
})

describe('distinctOrders', () => {
  it('keeps the newest of equal orders, whatever their price', () => {
    const result = distinctOrders([order('1'), order('2', { total_price: 9000, bag_count: null }), order('3', { amount_grams: 500 })])
    expect(result.map((o) => o.id)).toEqual(['1', '3'])
  })

  it('stops at the maximum', () => {
    expect(distinctOrders([1, 2, 3, 4].map((n) => order(String(n), { amount_grams: n * 250 })))).toHaveLength(3)
  })
})

describe('order text', () => {
  it('writes bags and weight', () => {
    expect(formatBags({ amount_grams: 3000, bag_count: 3 })).toBe('3 × 1 kg')
    expect(formatBags({ amount_grams: 250, bag_count: null })).toBe('1 × 250 g')
  })

  it('ignores accents and case', () => {
    expect(normalizeText('Óscar Méndez')).toBe('oscar mendez')
  })
})
