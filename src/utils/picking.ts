import type { OrderRecord } from '@/types'
import type { OrderPicking, RoastAppContainer } from '@/types/roastApp'

/** Starts a sample's id in the roasting app, so that it isn't taken for an order's. */
export const SAMPLE_PREFIX = 'muestra-'

/** Our preparation methods, as the roasting app names the grinds. */
const GRINDS: Record<string, string> = {
  'Whole Bean': 'grano',
  'Elec Perk': 'percolador',
  'Drip': 'drip',
  'Auto-Drip': 'coffee_maker',
  'Coarse': 'prensa_francesa',
  'Espresso': 'espresso',
}

export interface PickPart {
  container: string
  /** Bags filled from this container; 0 when it only tops up another one's bag. */
  bags: number
  /** What the scale read. Without it, the bags' weight is deducted. */
  grams: number | null
}

interface PickableOrder {
  amount_grams: number
  bag_count: number | null
  preparation_method: string
}

export const bagGrams = (order: Pick<PickableOrder, 'amount_grams' | 'bag_count'>) =>
  Math.round(order.amount_grams / (order.bag_count || 1))

/** Every time something of this line was packed. The first orders saved a single one, under the order's own id. */
export function pickedParts(order: Pick<OrderRecord, 'id' | 'picking'>): OrderPicking[] {
  if (!order.picking) return []
  return Array.isArray(order.picking) ? order.picking : [{ pedido_id: order.id, ...order.picking }]
}

export const partBags = (part: OrderPicking) => part.salidas.reduce((sum, s) => sum + (s.bolsas ?? 0), 0)

export const pickedBags = (order: Pick<OrderRecord, 'id' | 'picking'>) =>
  pickedParts(order).reduce((sum, part) => sum + partBags(part), 0)

/** The id for the next time something of this line is packed. */
export function nextPedidoId(order: Pick<OrderRecord, 'id' | 'picking'>): string {
  const used = pickedParts(order).map((p) => p.pedido_id)
  let number = 1
  while (used.includes(`${order.id}-${number}`)) number++
  return `${order.id}-${number}`
}

/** `salidas` for the roasting app. Throws a dictionary key when the parts don't fit the order. */
export function buildSalidas(order: PickableOrder, parts: PickPart[], bagsLeft = order.bag_count || 1) {
  const molienda = GRINDS[order.preparation_method]
  if (!molienda) throw new Error('pick_unknown_grind')
  const bags = parts.reduce((sum, p) => sum + p.bags, 0)
  if (bags < 1 || bags > bagsLeft) throw new Error('pick_bags_mismatch')

  return parts
    .filter((p) => p.bags > 0 || p.grams)
    .map((p) => ({
      envase: p.container,
      ...(p.grams ? { gramos: p.grams } : {}),
      ...(p.bags > 0 ? { bolsas: p.bags, bolsa_g: bagGrams(order), molienda } : {}),
    }))
}

/** The coffee a container holds, when all of it is known to be the same one of ours. */
export function containerCoffee(c: RoastAppContainer, lotCoffees: Record<string, string>): string | null {
  if (c.de_cliente || c.sin_identificar || c.lotes.length === 0) return null
  const coffee = lotCoffees[c.lotes[0].codigo]
  return coffee && c.lotes.every((l) => lotCoffees[l.codigo] === coffee) ? coffee : null
}

/** Containers holding only this coffee, the one to use up first on top. */
export function containersFor(
  inventoryId: string | null,
  containers: RoastAppContainer[],
  lotCoffees: Record<string, string>
): RoastAppContainer[] {
  return containers
    .filter((c) => c.gramos > 0 && inventoryId !== null && containerCoffee(c, lotCoffees) === inventoryId)
    .sort((a, b) => Number(b.primero) - Number(a.primero))
}

/** Starting point for the form: whole bags from each container, in order. */
export function suggestBags(containers: RoastAppContainer[], bagCount: number, gramsPerBag: number): number[] {
  let left = bagCount
  return containers.map((c) => {
    const bags = Math.min(left, Math.floor(c.gramos / gramsPerBag))
    left -= bags
    return bags
  })
}
