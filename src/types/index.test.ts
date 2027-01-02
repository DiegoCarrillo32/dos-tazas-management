import { describe, it, expect } from 'vitest'
import type {
  GreenCoffeeLotRecord,
  OrderRecord,
  OrderWithCustomer,
} from './index'

describe('Type shapes and data contracts', () => {
  describe('GreenCoffeeLotRecord', () => {
    it('should accept a valid green coffee lot shape', () => {
      const lot: GreenCoffeeLotRecord = {
        id: 'lot-001',
        user_id: 'user-001',
        inventory_id: 'inv-001',
        name: 'Ethiopia Yirgacheffe Lot 23',
        origin: 'Ethiopia',
        varietal: 'Heirloom',
        process: 'Washed',
        altitude: '1900-2100 masl',
        harvest_date: '2024-10-01',
        crop_year: '2024/2025',
        quantity_kg: 300,
        quantity_shipped_kg: 50,
        cupping_score: 87.5,
        moisture_content: 11.2,
        screen_size: '15/16',
        bag_count: 12,
        bag_weight_kg: 25,
        created_at: '2024-02-01T00:00:00Z',
      }
      expect(lot.origin).toBe('Ethiopia')
      expect(lot.varietal).toBe('Heirloom')
      expect(lot.process).toBe('Washed')
    })

    it('should allow all optional fields to be null', () => {
      const lot: GreenCoffeeLotRecord = {
        id: 'lot-002',
        user_id: 'user-001',
        inventory_id: 'inv-002',
        name: 'Unknown Lot',
        origin: null,
        varietal: null,
        process: null,
        altitude: null,
        harvest_date: null,
        crop_year: null,
        quantity_kg: null,
        quantity_shipped_kg: 0,
        cupping_score: null,
        moisture_content: null,
        screen_size: null,
        bag_count: null,
        bag_weight_kg: null,
        created_at: '2024-02-01T00:00:00Z',
      }
      expect(lot.origin).toBeNull()
      expect(lot.varietal).toBeNull()
    })
  })

  describe('OrderRecord with B2B company_name', () => {
    it('should support company_name for B2B orders', () => {
      const order: OrderRecord = {
        id: 'ord-001',
        user_id: 'user-001',
        customer_id: 'cust-001',
        partner_id: null,
        preparation_method: 'Whole Bean',
        roast_level: 'Medium',
        amount_grams: 5000,
        total_price: 150.0,
        fulfillment_status: 'pending',
        payment_status: 'pending',
        origin_notes: null,
        inventory_id: 'inv-001',
        order_date: '2024-05-01T00:00:00Z',
        bag_count: 5,
        bag_type_id: null,
        total_cost: 80.0,
        cost_breakdown: null,
        company_name: 'Central Perk Cafe',
      }
      expect(order.company_name).toBe('Central Perk Cafe')
    })

    it('should allow null company_name for non-B2B orders', () => {
      const order: OrderRecord = {
        id: 'ord-002',
        user_id: 'user-001',
        customer_id: 'cust-002',
        partner_id: null,
        preparation_method: 'Drip',
        roast_level: 'Dark',
        amount_grams: 500,
        total_price: 12.0,
        fulfillment_status: 'delivered',
        payment_status: 'paid',
        origin_notes: 'Guatemala SHB',
        inventory_id: null,
        order_date: '2024-05-10T00:00:00Z',
        bag_count: 1,
        bag_type_id: null,
        total_cost: 5.5,
        cost_breakdown: { coffee: 3, bag: 0.5, sticker: 0.15, electricity: 0.6, fuel: 0.4, labor: 0.85 },
        company_name: null,
      }
      expect(order.company_name).toBeNull()
      expect(order.cost_breakdown?.coffee).toBe(3)
    })
  })

  describe('OrderWithCustomer joined type', () => {
    it('should include nested customer and optional inventory data', () => {
      const order: OrderWithCustomer = {
        id: 'ord-001',
        user_id: 'user-001',
        customer_id: 'cust-001',
        partner_id: null,
        preparation_method: 'Whole Bean',
        roast_level: 'Medium',
        amount_grams: 5000,
        total_price: 150.0,
        fulfillment_status: 'pending',
        payment_status: 'pending',
        origin_notes: null,
        inventory_id: 'inv-001',
        order_date: '2024-05-01T00:00:00Z',
        bag_count: 5,
        bag_type_id: null,
        total_cost: 80.0,
        cost_breakdown: null,
        company_name: 'Central Perk',
        customers: {
          full_name: 'Gunther',
          phone: '555-1234',
        },
        inventory: {
          item_name: 'Ethiopian Sidamo',
        },
      }
      expect(order.customers.full_name).toBe('Gunther')
      expect(order.inventory?.item_name).toBe('Ethiopian Sidamo')
    })
  })
})
