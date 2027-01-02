import { pickedBags } from '@/utils/picking'
import type { FulfillmentStatus, OrderRecord, OrderWithCustomer } from '@/types'

/** An order as the customer sees it: everything that is delivered together, one line per coffee. */
export interface Delivery {
  id: string
  lines: OrderWithCustomer[]
  status: FulfillmentStatus
  payment: OrderRecord['payment_status']
  total: number
}

export const deliveryIdOf = (line: Pick<OrderRecord, 'id' | 'delivery_id'>) => line.delivery_id ?? line.id

/** Group the lines, keeping the order in which each delivery first shows up. */
export function groupDeliveries(orders: OrderWithCustomer[]): Delivery[] {
  const byId = new Map<string, OrderWithCustomer[]>()
  for (const line of orders) {
    const id = deliveryIdOf(line)
    byId.set(id, [...(byId.get(id) ?? []), line])
  }
  return [...byId].map(([id, lines]) => ({
    id,
    lines: lines.sort((a, b) => a.order_date.localeCompare(b.order_date)),
    // It moves on once all of it has.
    status: lines.some((l) => l.fulfillment_status === 'pending')
      ? 'pending'
      : lines.some((l) => l.fulfillment_status === 'roasted') ? 'roasted' : 'delivered',
    payment: lines.every((l) => l.payment_status === 'paid') ? 'paid' : 'pending',
    total: lines.reduce((sum, l) => sum + Number(l.total_price), 0),
  }))
}

/** Bags already packed, of all the order's. */
export function bagProgress(lines: OrderWithCustomer[]): { ready: number; total: number } {
  const bags = (l: OrderWithCustomer) => l.bag_count || 1
  return {
    // Orders packed before the roasting app have no parts.
    ready: lines.reduce((sum, l) => sum + (l.fulfillment_status === 'pending' ? pickedBags(l) : bags(l)), 0),
    total: lines.reduce((sum, l) => sum + bags(l), 0),
  }
}
