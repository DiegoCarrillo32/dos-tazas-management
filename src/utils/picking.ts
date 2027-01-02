import type { RoastAppContainer } from '@/types/roastApp'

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

/** `salidas` for the roasting app. Throws a dictionary key when the parts don't fit the order. */
export function buildSalidas(order: PickableOrder, parts: PickPart[]) {
  const molienda = GRINDS[order.preparation_method]
  if (!molienda) throw new Error('pick_unknown_grind')
  if (parts.reduce((sum, p) => sum + p.bags, 0) !== (order.bag_count || 1)) throw new Error('pick_bags_mismatch')

  return parts
    .filter((p) => p.bags > 0 || p.grams)
    .map((p) => ({
      envase: p.container,
      ...(p.grams ? { gramos: p.grams } : {}),
      ...(p.bags > 0 ? { bolsas: p.bags, bolsa_g: bagGrams(order), molienda } : {}),
    }))
}

/** Containers holding only this coffee, the one to use up first on top. */
export function containersFor(
  inventoryId: string | null,
  containers: RoastAppContainer[],
  lotCoffees: Record<string, string>
): RoastAppContainer[] {
  return containers
    .filter((c) =>
      !c.de_cliente && !c.sin_identificar && c.gramos > 0 && c.lotes.length > 0 &&
      c.lotes.every((l) => lotCoffees[l.codigo] && lotCoffees[l.codigo] === inventoryId)
    )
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
