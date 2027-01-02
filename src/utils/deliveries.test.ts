import { describe, expect, it } from 'vitest'
import type { OrderWithCustomer } from '@/types'
import { bagProgress, groupDeliveries } from './deliveries'

const line = (id: string, extra: Partial<OrderWithCustomer> = {}) =>
  ({ id, order_date: '2027-01-02', bag_count: 2, total_price: 1000, fulfillment_status: 'roasted', payment_status: 'paid', ...extra }) as OrderWithCustomer

describe('groupDeliveries', () => {
  it('puts the lines of an order together, and it is as far as its slowest line', () => {
    const [first, second] = groupDeliveries([
      line('b', { delivery_id: 'a', order_date: '2027-01-03', fulfillment_status: 'pending', payment_status: 'pending' }),
      line('z', { fulfillment_status: 'delivered' }),
      line('a'),
    ])
    expect(first).toMatchObject({ id: 'a', status: 'pending', payment: 'pending', total: 2000 })
    expect(first.lines.map((l) => l.id)).toEqual(['a', 'b'])
    expect(second).toMatchObject({ id: 'z', status: 'delivered', payment: 'paid' })
  })

  it('keeps together what is left when the first line is gone', () => {
    expect(groupDeliveries([line('b', { delivery_id: 'a' }), line('c', { delivery_id: 'a' })])).toHaveLength(1)
  })
})

it('counts the bags ready across lines, and orders packed without parts as ready', () => {
  const part = { pedido_id: 'b-1', fecha: '', salidas: [{ id: 1, envase: 'E-01', gramos: 250, bolsas: 1, cafe: null, tostado: null, batches: [] }] }
  expect(bagProgress([line('a'), line('b', { fulfillment_status: 'pending', picking: [part] })])).toEqual({ ready: 3, total: 4 })
})
