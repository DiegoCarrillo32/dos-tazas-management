import { describe, expect, it } from 'vitest'
import type { OrderWithCustomer } from '@/types'
import { bagsMissing, dropStale, gramsTaken, mismatch, partsByLine, readContainerCode, type BoxRow } from './boxPacking'

const row = (extra: Partial<BoxRow> = {}): BoxRow =>
  ({ id: 'r', container: 'E-03', coffeeId: 'honey', bags: 3, bagG: 250, grind: 'Whole Bean', grams: null, topUp: null, to: {}, ...extra })
const line = (id: string, extra: Partial<OrderWithCustomer> = {}) =>
  ({ id, inventory_id: 'honey', amount_grams: 500, bag_count: 2, preparation_method: 'Whole Bean', picking: null, ...extra }) as OrderWithCustomer

describe('readContainerCode', () => {
  it.each([
    ['https://dostazas.onrender.com/s/E3', { number: 3 }],
    ['https://dostazas.onrender.com/s/E-12?x=1', { number: 12 }],
    ['e-03', { number: 3 }],
    ['3', { number: 3 }],
    ['https://dostazas.onrender.com/s/S14', 'green'],
    ['https://dostazas.onrender.com/s/L2', 'green'],
    ['https://cafedostazas.com', null],
  ])('reads %s', (text, expected) => expect(readContainerCode(text)).toEqual(expected))
})

it('only gives bags to lines with the same coffee, size and grind', () => {
  expect(mismatch(row(), line('a'))).toBeNull()
  expect(mismatch(row(), line('a', { inventory_id: 'natural' }))).toBe('box_other_coffee')
  expect(mismatch(row(), line('a', { bag_count: 1 }))).toBe('box_other_size')
  expect(mismatch(row(), line('a', { preparation_method: 'Drip' }))).toBe('box_other_grind')
})

it('counts what each container gives and what each line still needs', () => {
  const rows = [row({ to: { a: 1 } }), row({ container: 'E-04', bags: 1, grams: 100, topUp: { container: 'E-03', grams: 150 } })]
  expect(gramsTaken('E-03', rows)).toBe(900)
  expect(gramsTaken('E-04', rows)).toBe(100)
  expect(bagsMissing(line('a'), rows)).toBe(1)
})

it('takes back bags from lines that no longer need them', () => {
  const rows = [row({ to: { a: 2, gone: 1 } }), row({ to: { a: 1 } })]
  expect(dropStale(rows, [line('a')]).map((r) => r.to)).toEqual([{ a: 2 }, {}])
})

describe('partsByLine', () => {
  it('shares out a row, and what the scale read adds up', () => {
    expect(partsByLine([row({ grams: 755, to: { a: 1, b: 2 } })])).toEqual([
      { id: 'a', parts: [{ container: 'E-03', bags: 1, grams: 252 }] },
      { id: 'b', parts: [{ container: 'E-03', bags: 2, grams: 503 }] },
    ])
  })

  it('joins what a line takes from a container, with a bag topped up from another one', () => {
    const topped = row({ bags: 1, grams: 100, topUp: { container: 'E-04', grams: 150 }, to: { a: 1 } })
    expect(partsByLine([row({ bags: 1, to: { a: 1 } }), topped])).toEqual([
      { id: 'a', parts: [{ container: 'E-03', bags: 2, grams: 350 }, { container: 'E-04', bags: 0, grams: 150 }] },
    ])
  })
})
