import { describe, expect, it } from 'vitest'
import type { RoastAppContainer } from '@/types/roastApp'
import { buildSalidas, containersFor, suggestBags } from './picking'

const order = { amount_grams: 1000, bag_count: 4, preparation_method: 'Auto-Drip' }
const container = (codigo: string, lots: string[], extra: Partial<RoastAppContainer> = {}): RoastAppContainer => ({
  codigo,
  gramos: 5000,
  cafe: 'x',
  lotes: lots.map((l, id) => ({ id, codigo: l, nombre: l })),
  sin_identificar: false,
  sin_batch_pct: 0,
  primero: false,
  de_cliente: false,
  tostado: null,
  agtron: null,
  ...extra,
})

describe('buildSalidas', () => {
  it('sends bags, bag size and grind, and grams only when weighed', () => {
    expect(buildSalidas(order, [
      { container: 'E-01', bags: 3, grams: null },
      { container: 'E-02', bags: 1, grams: 252 },
    ])).toEqual([
      { envase: 'E-01', bolsas: 3, bolsa_g: 250, molienda: 'coffee_maker' },
      { envase: 'E-02', gramos: 252, bolsas: 1, bolsa_g: 250, molienda: 'coffee_maker' },
    ])
  })

  it('sends only grams for a container that tops up a bag, and drops empty rows', () => {
    expect(buildSalidas({ ...order, amount_grams: 1000, bag_count: null }, [
      { container: 'E-01', bags: 1, grams: 600 },
      { container: 'E-02', bags: 0, grams: 400 },
      { container: 'E-03', bags: 0, grams: null },
    ])).toEqual([
      { envase: 'E-01', gramos: 600, bolsas: 1, bolsa_g: 1000, molienda: 'coffee_maker' },
      { envase: 'E-02', gramos: 400 },
    ])
  })

  it('rejects more bags than are left, or none, and grinds the roasting app lacks', () => {
    expect(() => buildSalidas(order, [{ container: 'E-01', bags: 5, grams: null }])).toThrow('pick_bags_mismatch')
    expect(() => buildSalidas({ ...order, preparation_method: 'V60' }, [{ container: 'E-01', bags: 4, grams: null }]))
      .toThrow('pick_unknown_grind')
  })
})

describe('containersFor', () => {
  const lots = { 'TRA-1': 'tradicional', 'TRA-2': 'tradicional', 'HON-1': 'honey' }

  it('keeps containers that hold only this coffee, the one to use first on top', () => {
    const found = containersFor('tradicional', [
      container('E-01', ['TRA-1']),
      container('E-02', ['TRA-1', 'TRA-2'], { primero: true }),
      container('E-03', ['TRA-1', 'HON-1']),
      container('E-04', ['NEW-1']),
      container('E-05', ['TRA-1'], { de_cliente: true }),
      container('E-06', ['TRA-1'], { gramos: 0 }),
      container('E-07', []),
      container('E-08', ['TRA-1'], { sin_identificar: true }),
    ], lots)
    expect(found.map((c) => c.codigo)).toEqual(['E-02', 'E-01'])
  })

  it('finds nothing for an order without coffee', () => {
    expect(containersFor(null, [container('E-04', ['NEW-1'])], lots)).toEqual([])
  })
})

it('suggests whole bags, moving to the next container when one runs out', () => {
  const containers = [container('E-01', [], { gramos: 600 }), container('E-02', []), container('E-03', [])]
  expect(suggestBags(containers, 4, 250)).toEqual([2, 2, 0])
})
