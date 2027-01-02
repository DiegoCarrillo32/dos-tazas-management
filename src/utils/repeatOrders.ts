/** What a new order can copy from an earlier one. */
export interface RepeatableOrder {
  id: string
  inventory_id: string | null
  preparation_method: string
  roast_level: string
  amount_grams: number
  bag_count: number | null
  bag_type_id: string | null
  total_price: number
}

/** The customer's latest different orders, newest first; the same order at an older price shows once. */
export function distinctOrders(orders: RepeatableOrder[], max = 3): RepeatableOrder[] {
  const seen = new Set<string>()
  return orders
    .filter((o) => {
      const key = [o.inventory_id, o.preparation_method, o.roast_level, o.amount_grams, o.bag_count || 1].join('|')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, max)
}
