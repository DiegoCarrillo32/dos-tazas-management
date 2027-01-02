import { describe, expect, it } from 'vitest'
import type { OrderWithCustomer } from '@/types'
import { bagsMissing, gramsToFinish, gramsTaken, NO_SHARE, partsByLine, readContainerCode, tidy, type Share, type Take, removeNew, type NewOrder } from './boxPacking'

const share = (extra: Partial<Share>): Share => ({ ...NO_SHARE, ...extra })
const take = (container: string, to: Take['to']): Take => ({ id: container, container, coffeeId: 'honey', to })
const line = (id: string, extra: Partial<OrderWithCustomer> = {}) =>
  ({ id, inventory_id: 'honey', amount_grams: 3000, bag_count: 3, preparation_method: 'Whole Bean', picking: null, ...extra }) as OrderWithCustomer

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

it('shares out a container among several orders', () => {
  const lines = [line('a'), line('b', { bag_count: 4, amount_grams: 1000 })]
  const takes = [take('E-03', { a: share({ bags: 3 }), b: share({ bags: 2, grams: 505 }) })]
  expect(gramsTaken(takes[0], lines)).toBe(3505)
  expect(bagsMissing(lines[1], takes)).toBe(2)
  expect(partsByLine(takes, lines)).toEqual([
    { id: 'a', parts: [{ container: 'E-03', bags: 3, grams: null }] },
    { id: 'b', parts: [{ container: 'E-03', bags: 2, grams: 505 }] },
  ])
})

it('finishes in another container a bag that was started', () => {
  const started = take('E-03', { a: share({ bags: 1, start: 600 }) })
  expect(gramsToFinish(line('a'), [started])).toBe(400)
  const takes = [started, take('E-04', { a: share({ bags: 1, finish: 400 }) })]
  expect(gramsToFinish(line('a'), takes)).toBe(0)
  expect(bagsMissing(line('a'), takes)).toBe(0)
  expect(partsByLine(takes, [line('a')])).toEqual([
    { id: 'a', parts: [{ container: 'E-03', bags: 2, grams: 1600 }, { container: 'E-04', bags: 1, grams: 1400 }] },
  ])
})

describe('tidy', () => {
  it('takes back what went to lines that are gone or need fewer bags', () => {
    const takes = [take('E-03', { a: share({ bags: 3 }), b: share({ bags: 1 }), gone: share({ bags: 1 }) })]
    expect(tidy(takes, [line('a', { bag_count: 1 }), line('b')])[0].to).toEqual({ b: share({ bags: 1 }) })
  })

  it('takes back the grams of a bag that is no longer started', () => {
    const takes = [take('E-03', {}), take('E-04', { a: share({ bags: 1, finish: 400 }) })]
    expect(tidy(takes, [line('a')])[1].to).toEqual({ a: share({ bags: 1 }) })
  })
})

describe('removeNew', () => {
  const entry = (id: string, delivery_id: string | null = null) => ({ params: { delivery_id }, line: { id, delivery_id } }) as NewOrder
  const left = (news: NewOrder[]) => news.map(({ params, line }) => [line.id, line.delivery_id, params.delivery_id])

  it('keeps together those that were going with it', () => {
    expect(left(removeNew([entry('a'), entry('b', 'a'), entry('c', 'a'), entry('d', 'saved')], 'a')))
      .toEqual([['b', null, null], ['c', 'b', 'b'], ['d', 'saved', 'saved']])
  })

  it('leaves the rest alone when it was not the first', () => {
    expect(left(removeNew([entry('a'), entry('b', 'a')], 'b'))).toEqual([['a', null, null]])
  })
})
