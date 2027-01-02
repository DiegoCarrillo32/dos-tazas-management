import type { OrderInsertParams } from '@/types'

/**
 * Take `bags` out of a line into another one with its own grind: a line has a
 * single grind. The price is shared by bags, and both still add up to the total.
 */
export function splitGrind<T extends Pick<OrderInsertParams, 'amount_grams' | 'bag_count' | 'total_price' | 'preparation_method'>>(
  line: T,
  other: { bags: number; grind: string }
): [T, T] {
  const count = line.bag_count ?? 1
  const grams = Math.round(line.amount_grams / count) * other.bags
  // Whole amounts stay whole: colones have no cents.
  const unit = Number.isInteger(line.total_price) ? 1 : 100
  const price = Math.round((line.total_price * other.bags * unit) / count) / unit
  return [
    { ...line, bag_count: count - other.bags, amount_grams: line.amount_grams - grams, total_price: Math.round((line.total_price - price) * 100) / 100 },
    { ...line, bag_count: other.bags, amount_grams: grams, total_price: price, preparation_method: other.grind },
  ]
}
