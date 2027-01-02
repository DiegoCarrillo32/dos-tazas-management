import type { OrderInsertParams, OrderWithCustomer } from '@/types'
import { bagGrams, pickedBags, type PickPart } from '@/utils/picking'

/** What a line gets out of one container. */
export interface Share {
  /** Bags filled whole. */
  bags: number
  /** What the scale read for those bags. Without it, their weight is deducted. */
  grams: number | null
  /** Grams of one more bag, when the coffee wasn't enough to fill it. */
  start: number
  /** Grams that finish a bag started in another container. */
  finish: number
}

/** A container, and the order lines its coffee goes to. */
export interface Take {
  id: string
  container: string
  coffeeId: string
  /** Order line id → its share. */
  to: Record<string, Share>
}

/** An order written down while packing. It's only saved on confirming. */
export interface NewOrder {
  params: OrderInsertParams
  line: OrderWithCustomer
}

/** Take out a new order. Those that were going with it stay together. */
export function removeNew(news: NewOrder[], id: string): NewOrder[] {
  const head = news.find((n) => n.line.id !== id && n.line.delivery_id === id)?.line.id ?? null
  return news.filter((n) => n.line.id !== id).map((n) => {
    if (n.line.delivery_id !== id) return n
    const delivery_id = n.line.id === head ? null : head
    return { params: { ...n.params, delivery_id }, line: { ...n.line, delivery_id } }
  })
}

export const NO_SHARE: Share = { bags: 0, grams: null, start: 0, finish: 0 }

/** What a container's QR says: its number, or that it's on green coffee. */
export function readContainerCode(text: string): { number: number } | 'green' | null {
  const code = text.trim().replace(/^.*\/s\//i, '').replace(/[/?#].*$/, '')
  if (/^[SL]/i.test(code)) return 'green'
  const number = code.match(/^(?:E-?)?0*(\d+)$/i)
  return number ? { number: Number(number[1]) } : null
}

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

const shareBags = (share?: Share) => (share ? share.bags + (share.start > 0 ? 1 : 0) : 0)

const shareGrams = (share: Share, line: OrderWithCustomer) =>
  (share.grams ?? share.bags * bagGrams(line)) + share.start + share.finish

/** Everything that comes out of the container. */
export const gramsTaken = (take: Take, lines: OrderWithCustomer[]) =>
  sum(lines.map((line) => (take.to[line.id] ? shareGrams(take.to[line.id], line) : 0)))

/** Bags the line still needs, besides the ones already given to it here. */
export const bagsMissing = (line: OrderWithCustomer, takes: Take[]) =>
  (line.bag_count || 1) - pickedBags(line) - sum(takes.map((t) => shareBags(t.to[line.id])))

/** Grams left to finish the bags that were started for the line. */
export const gramsToFinish = (line: OrderWithCustomer, takes: Take[]) =>
  sum(takes.map((t) => {
    const share = t.to[line.id]
    return share ? (share.start > 0 ? bagGrams(line) - share.start : 0) - share.finish : 0
  }))

const without = (takes: Take[], lineId: string) =>
  takes.map((t) => ({ ...t, to: Object.fromEntries(Object.entries(t.to).filter(([id]) => id !== lineId)) }))

/**
 * Keep the shares that still make sense: not those of lines that were packed,
 * changed or deleted since, nor grams that finish a bag nobody started.
 */
export function tidy(takes: Take[], pending: OrderWithCustomer[]): Take[] {
  let kept = takes
  for (const id of new Set(takes.flatMap((t) => Object.keys(t.to)))) {
    const line = pending.find((l) => l.id === id)
    if (!line || bagsMissing(line, kept) < 0 || takes.some((t) => t.to[id] && t.coffeeId !== line.inventory_id)) {
      kept = without(kept, id)
    } else if (gramsToFinish(line, kept) < 0) {
      kept = kept.map((t) => (t.to[id] ? { ...t, to: { ...t.to, [id]: { ...t.to[id], finish: 0 } } } : t))
    }
  }
  return kept
}

/** What to take out of each container for each line. */
export function partsByLine(takes: Take[], lines: OrderWithCustomer[]): { id: string; parts: PickPart[] }[] {
  return lines.flatMap((line) => {
    const parts = new Map<string, { bags: number; grams: number; weighed: boolean }>()
    for (const take of takes) {
      const share = take.to[line.id]
      if (!share) continue
      const part = parts.get(take.container) ?? { bags: 0, grams: 0, weighed: false }
      parts.set(take.container, {
        bags: part.bags + shareBags(share),
        grams: part.grams + shareGrams(share, line),
        weighed: part.weighed || share.grams !== null || share.start > 0 || share.finish > 0,
      })
    }
    const used = [...parts].filter(([, part]) => part.grams > 0)
    return used.length === 0 ? [] : [{
      id: line.id,
      parts: used.map(([container, part]) => ({ container, bags: part.bags, grams: part.weighed ? part.grams : null })),
    }]
  })
}
