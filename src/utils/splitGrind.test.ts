import { describe, expect, it } from 'vitest'
import { splitGrind } from './splitGrind'

const line = { amount_grams: 500, bag_count: 2, total_price: 9000, preparation_method: 'Whole Bean', origin_notes: 'x' }

describe('splitGrind', () => {
  it('shares grams and price by bags', () => {
    expect(splitGrind(line, { bags: 1, grind: 'Drip' })).toEqual([
      { ...line, amount_grams: 250, bag_count: 1, total_price: 4500 },
      { ...line, amount_grams: 250, bag_count: 1, total_price: 4500, preparation_method: 'Drip' },
    ])
  })

  it.each([10000, 19.99])('always adds up to %s', (total_price) => {
    const [main, other] = splitGrind({ ...line, amount_grams: 750, bag_count: 3, total_price }, { bags: 1, grind: 'Drip' })
    expect(main.total_price + other.total_price).toBeCloseTo(total_price, 10)
    expect(Number.isInteger(other.total_price)).toBe(Number.isInteger(total_price))
    expect([main.bag_count, main.amount_grams, other.amount_grams]).toEqual([2, 500, 250])
  })
})
