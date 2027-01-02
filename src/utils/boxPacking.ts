import type { DictionaryKey } from '@/i18n/dictionaries'
import type { OrderWithCustomer } from '@/types'
import { bagGrams, pickedBags, type PickPart } from '@/utils/picking'

/** Equal bags taken out of a container, and the orders they go to. */
export interface BoxRow {
  id: string
  container: string
  coffeeId: string
  bags: number
  bagG: number
  grind: string
  /** What the scale read for all the row's bags. Without it, their weight is deducted. */
  grams: number | null
  /** The rest of a single bag, out of another container. */
  topUp: { container: string; grams: number } | null
  /** Order line id → bags. */
  to: Record<string, number>
}

/** What a container's QR says: its number, or that it's on green coffee. */
export function readContainerCode(text: string): { number: number } | 'green' | null {
  const code = text.trim().replace(/^.*\/s\//i, '').replace(/[/?#].*$/, '')
  if (/^[SL]/i.test(code)) return 'green'
  const number = code.match(/^(?:E-?)?0*(\d+)$/i)
  return number ? { number: Number(number[1]) } : null
}

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

/** Grams the rows take out of a container. */
export const gramsTaken = (container: string, rows: BoxRow[]) =>
  sum(rows.map((r) =>
    (r.container === container ? r.grams ?? r.bags * r.bagG : 0) +
    (r.topUp?.container === container ? r.topUp.grams : 0)
  ))

export const bagsGiven = (row: BoxRow) => sum(Object.values(row.to))

/** Bags the line still needs, besides the ones already given to it here. */
export const bagsMissing = (line: OrderWithCustomer, rows: BoxRow[]) =>
  (line.bag_count || 1) - pickedBags(line) - sum(rows.map((r) => r.to[line.id] ?? 0))

/** Why these bags can't go to this line. */
export function mismatch(row: BoxRow, line: OrderWithCustomer): DictionaryKey | null {
  if (line.inventory_id !== row.coffeeId) return 'box_other_coffee'
  if (bagGrams(line) !== row.bagG) return 'box_other_size'
  if (line.preparation_method !== row.grind) return 'box_other_grind'
  return null
}

/** Take back bags from lines that no longer need them: packed, changed or deleted since the draft was saved. */
export function dropStale(rows: BoxRow[], pending: OrderWithCustomer[]): BoxRow[] {
  const kept: BoxRow[] = []
  for (const row of rows) {
    const to: BoxRow['to'] = {}
    for (const [id, bags] of Object.entries(row.to)) {
      const line = pending.find((l) => l.id === id)
      const fits = line && !mismatch(row, line) ? Math.min(bags, bagsMissing(line, kept)) : 0
      if (fits > 0) to[id] = fits
    }
    kept.push({ ...row, to })
  }
  return kept
}

/** What to take out of each container for each line. */
export function partsByLine(rows: BoxRow[]): { id: string; parts: PickPart[] }[] {
  const lines = new Map<string, Map<string, { bags: number; grams: number; weighed: boolean }>>()
  const add = (id: string, container: string, bags: number, grams: number, weighed: boolean) => {
    const parts = lines.get(id) ?? new Map()
    const part = parts.get(container) ?? { bags: 0, grams: 0, weighed: false }
    parts.set(container, { bags: part.bags + bags, grams: part.grams + grams, weighed: part.weighed || weighed })
    lines.set(id, parts)
  }

  for (const row of rows) {
    const total = row.grams ?? row.bags * row.bagG
    const upTo = (bags: number) => Math.round((total * bags) / row.bags)
    let given = 0
    for (const [id, bags] of Object.entries(row.to)) {
      if (bags < 1) continue
      // Counted from the start, so that the shares add up to what was weighed.
      add(id, row.container, bags, upTo(given + bags) - upTo(given), row.grams !== null)
      if (row.topUp) add(id, row.topUp.container, 0, row.topUp.grams, true)
      given += bags
    }
  }

  return [...lines].map(([id, parts]) => ({
    id,
    parts: [...parts].map(([container, p]) => ({ container, bags: p.bags, grams: p.weighed ? p.grams : null })),
  }))
}
