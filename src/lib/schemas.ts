import * as z from 'zod'

// Messages that are dictionary keys are translated where they are shown.
export const customerSchema = z.object({
  full_name: z.string().min(1, 'cust_form_err_name'),
  phone: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
})

export const equipmentSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: z.string().min(1, 'Type is required'),
  manufacturer: z.string().optional(),
  model: z.string().optional(),
  purchase_date: z.string().optional(),
})

export const greenCoffeeLotSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  origin: z.string().optional(),
  varietal: z.string().optional(),
  process: z.string().optional(),
  altitude: z.string().optional(),
  harvest_date: z.string().optional(),
  crop_year: z.string().optional(),
  quantity_kg: z.number().min(0, 'Must be 0 or more').nullable().optional(),
  quantity_shipped_kg: z.number().min(0, 'Must be 0 or more').optional(),
  cupping_score: z.number().min(0).max(100).nullable().optional(),
  moisture_content: z.number().min(0).max(100).nullable().optional(),
  screen_size: z.string().optional(),
  bag_count: z.number().int().min(0).nullable().optional(),
  bag_weight_kg: z.number().min(0).nullable().optional(),
})

export const inventorySchema = z.object({
  item_name: z.string().min(1, 'Item name is required'),
  category: z.string().min(1, 'Category is required'),
  stock_grams: z.number().min(0, 'Quantity cannot be negative'),
  cost_per_kg: z.number().nullable().optional(),
  cost_currency: z.string().nullable().optional(),
  notes: z.string().optional(),
  low_stock_threshold_kg: z.number().min(0).nullable().optional(),
})

export const maintenanceSchema = z.object({
  maintenance_type: z.string().min(1, 'Type is required'),
  description: z.string().min(1, 'Description is required'),
  cost: z.number().nullable().optional(),
  date: z.string().min(1, 'Date is required'),
})

export const orderSchema = z.object({
  customer_id: z.string().min(1, 'order_form_err_customer'),
  inventory_id: z.string().optional().nullable(),
  preparation_method: z.string().min(1, 'Preparation method is required'),
  roast_level: z.string().min(1, 'Roast level is required'),
  amount_grams: z.number({ error: 'order_form_err_amount' }).min(1, 'order_form_err_amount'),
  bag_count: z.number().min(1, 'order_form_err_bags').optional().nullable(),
  bag_type_id: z.string().optional().nullable(),
  total_price: z.number({ error: 'order_form_err_price' }).min(0, 'order_form_err_price'),
  origin_notes: z.string().optional().nullable(),
  company_name: z.string().optional().nullable(),
  partner_id: z.string().optional().nullable(),
  // Optional on purpose: not every sale has a POS order behind it.
  pos_reference: z.string().trim().max(100).optional().nullable(),
})

/**
 * B2B variant of `orderSchema`. The B2B form has no customer picker — it
 * submits the `B2B_AUTO` sentinel and the server resolves a customer from the
 * linked partner or the typed company name — so at least one of those must be
 * present. Kept separate so the POS form and `orderSchema.partial()` (used by
 * `updateOrder`) are unaffected.
 */
export const b2bOrderSchema = orderSchema.superRefine((data, ctx) => {
  if (data.customer_id !== 'B2B_AUTO') return
  if (data.partner_id) return
  if (!data.company_name || data.company_name.trim() === '') {
    ctx.addIssue({
      code: 'custom',
      path: ['company_name'],
      message: 'Select a partner or enter a company name',
    })
  }
})

export const recurringSchema = z.object({
  inventory_id: z.string().min(1, 'Coffee bean is required'),
  preparation_method: z.string().min(1, 'Preparation method is required'),
  roast_level: z.string().min(1, 'Roast level is required'),
  amount_grams: z.number().min(1, 'Amount must be greater than 0'),
  bag_count: z.number().min(1, 'At least 1 bag required'),
  bag_type_id: z.string().optional().nullable(),
  frequency: z.enum(["weekly", "biweekly", "monthly"]),
  day_of_week: z.number().min(0).max(6),
})

export const roastBatchSchema = z.object({
  equipment_id: z.string().optional().nullable(),
  green_lot_id: z.string().min(1, 'Green coffee lot is required'),
  weight_in_grams: z.number().min(1, 'Weight in must be greater than 0'),
  weight_out_grams: z.number().min(1, 'Weight out must be greater than 0'),
  roast_time_minutes: z.number().nullable().optional(),
  notes: z.string().optional(),
})

export const settingsSchema = z.object({
  business_name: z.string().optional(),
  currency_symbol: z.string().max(3, 'Max 3 chars').min(1, 'Required'),
  cost_per_bag: z.number().min(0),
  cost_per_sticker: z.number().min(0),
  cost_electricity: z.number().min(0),
  cost_fuel: z.number().min(0),
  roaster_capacity_grams: z.number().int('Whole grams only').min(1, 'Must be greater than 0'),
  green_input_per_roast_grams: z.number().int('Whole grams only').min(1, 'Must be greater than 0'),
  roasted_output_per_roast_grams: z.number().int('Whole grams only').min(1, 'Must be greater than 0'),
  labor_hourly_rate: z.number().min(0),
  roasts_per_hour: z.number().min(0.01, 'Must be greater than 0'),
  cost_overhead_per_roast: z.number().min(0),
  cost_grinding_per_kg: z.number().min(0),
  grind_loss_percentage: z.number().min(0).max(99, 'Must be under 100'),
  usd_exchange_rate: z.number().positive('Must be greater than 0').nullable().optional(),
  worker_name: z.string().optional(),
}).refine((data) => data.green_input_per_roast_grams <= data.roaster_capacity_grams, {
  message: 'Cannot exceed roaster capacity',
  path: ['green_input_per_roast_grams'],
}).refine((data) => data.roasted_output_per_roast_grams <= data.green_input_per_roast_grams, {
  message: 'Roasted output cannot exceed green input',
  path: ['roasted_output_per_roast_grams'],
})

export const bagTypeSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  size_grams: z.number().min(0).nullable().optional(),
  cost: z.number().min(0),
})
