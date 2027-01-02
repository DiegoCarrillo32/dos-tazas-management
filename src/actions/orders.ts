'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authActionClient } from '@/lib/safe-action'
import { orderSchema } from '@/lib/schemas'
import { B2B_AUTO_CUSTOMER_ID, findOrCreateB2BCustomer } from '@/utils/b2bCustomer'
import { calculateOrderCosts, calculateRawGrams, roastLossPercentage } from '@/utils/calculations'
import { isPickingEnabled, roastAppKey } from '@/lib/roastApp'
import { deliveryIdOf } from '@/utils/deliveries'
import { fetchSettings } from './settings'
import * as z from 'zod'

/**
 * Atomically add `delta` grams to an inventory item (negative to deduct).
 * Returns the new stock level; throws if the update fails.
 *
 * Not for accounts connected to the roasting app: green coffee is counted there,
 * when it's roasted.
 */
async function adjustStock(supabase: SupabaseClient, inventoryId: string, delta: number): Promise<number> {
  const { data, error } = await supabase.rpc('adjust_stock', {
    p_inventory_id: inventoryId,
    p_delta: Math.round(delta),
  })
  if (error) throw new Error(`Failed to update inventory: ${error.message}`)
  return data as number
}

/**
 * The B2B form submits a sentinel instead of a customer id: resolve it from
 * the linked partner, or from the typed company name when the order is a
 * manual (unlinked) B2B entry.
 */
async function resolveB2BCustomer(
  supabase: SupabaseClient,
  userId: string,
  { company_name, partner_id }: { company_name?: string | null; partner_id?: string | null }
): Promise<string> {
  let companyName = company_name?.trim() || ''
  let contactPhone: string | null = null

  if (partner_id) {
    const { data: partner, error: partnerError } = await supabase
      .from('b2b_partners')
      .select('company_name, contact_phone')
      .eq('id', partner_id)
      .single()

    if (partnerError || !partner) {
      throw new Error('The selected partner could not be found.')
    }

    companyName = partner.company_name
    contactPhone = partner.contact_phone
  }

  if (!companyName) {
    throw new Error(
      'Could not resolve a customer for this B2B order — select a partner or enter a company name.'
    )
  }

  return findOrCreateB2BCustomer(supabase, { userId, companyName, phone: contactPhone })
}

const orderId = z.string().uuid()

/** Every live line delivered with this one, itself included. */
async function deliveryLines(supabase: SupabaseClient, id: string) {
  const { data: line, error } = await supabase
    .from('orders')
    .select('id, delivery_id')
    .eq('id', id)
    .single()
  if (error || !line) throw new Error('order_update_failed')

  const delivery = deliveryIdOf(line)
  const { data: lines, error: linesError } = await supabase
    .from('orders')
    .select('id, customer_id, company_name, partner_id, picking, fulfillment_status')
    .or(`id.eq.${delivery},delivery_id.eq.${delivery}`)
    .is('deleted_at', null)
  if (linesError || !lines?.length) throw new Error('order_update_failed')
  return { delivery, lines }
}

export const createOrder = authActionClient
  .schema(orderSchema.extend({
    delivery_id: orderId.nullable().optional(),
    /** Chosen by the screen, so that saving again after a lost answer doesn't repeat the order. */
    id: orderId.optional(),
  }))
  .action(async ({ parsedInput: { delivery_id: joins, ...params }, ctx: { user, supabase } }) => {

  // A line joining an order takes its customer, whatever the form says.
  let delivery: string | null = null
  if (joins) {
    const found = await deliveryLines(supabase, joins)
    if (found.lines.every((l) => l.fulfillment_status === 'delivered')) throw new Error('order_add_delivered')
    const { customer_id, company_name, partner_id } = found.lines[0]
    Object.assign(params, { customer_id, company_name, partner_id })
    delivery = found.delivery
  }

  const customerId = params.customer_id === B2B_AUTO_CUSTOMER_ID
    ? await resolveB2BCustomer(supabase, user.id, params)
    : params.customer_id

  const settings = await fetchSettings()
  const bagCount = params.bag_count ?? 1

  let costPerKg: number | null = null
  let costCurrency: string | null = null
  let rawGramsUsed: number | null = null

  if (params.inventory_id && params.amount_grams) {
    const { data: invItem } = await supabase
      .from('inventory')
      .select('cost_per_kg, cost_currency')
      .eq('id', params.inventory_id)
      .single()

    if (invItem) {
      costPerKg = invItem.cost_per_kg ? Number(invItem.cost_per_kg) : null
      costCurrency = invItem.cost_currency
      rawGramsUsed = Math.round(calculateRawGrams(params.amount_grams, roastLossPercentage(settings)))
    }
  }

  let bagUnitCost: number | null = null
  if (params.bag_type_id) {
    const { data: bagType } = await supabase
      .from('bag_types')
      .select('cost')
      .eq('id', params.bag_type_id)
      .single()
    if (bagType) bagUnitCost = Number(bagType.cost)
  }

  const { costBreakdown, totalCost } = calculateOrderCosts({
    amountGrams: params.amount_grams ?? 0,
    bagCount,
    settings,
    costPerKg,
    costCurrency,
    bagUnitCost,
    preparationMethod: params.preparation_method
  })

  const { data, error } = await supabase
    .from('orders')
    .insert([{
      ...params,
      customer_id: customerId,
      ...(delivery ? { delivery_id: delivery } : {}),
      bag_count: bagCount,
      user_id: user.id,
      fulfillment_status: 'pending',
      payment_status: 'pending',
      total_cost: totalCost,
      cost_breakdown: costBreakdown,
      raw_grams_used: rawGramsUsed,
    }])
    .select()
    .single()

  if (error?.code === '23505' && params.id) {
    const { data: existing } = await supabase.from('orders').select().eq('id', params.id).eq('user_id', user.id).single()
    if (existing) return { ...existing, stock_went_negative: false }
  }
  if (error) {
    console.error('Error creating order:', error)
    throw new Error(error.message)
  }

  // Deduct stock only once the order exists; undo the order if that fails.
  let stockAfter: number | null = null
  if (params.inventory_id && rawGramsUsed && !roastAppKey(user.id)) {
    try {
      stockAfter = await adjustStock(supabase, params.inventory_id, -rawGramsUsed)
    } catch (err) {
      await supabase.from('orders').delete().eq('id', data.id)
      throw err
    }
  }

  revalidatePath('/', 'layout')
  return { ...data, stock_went_negative: stockAfter !== null && stockAfter < 0 }
})

export const updateFulfillmentStatus = authActionClient
  .schema(z.object({ id: orderId, status: z.enum(['pending', 'roasted', 'delivered']) }))
  .action(async ({ parsedInput: { id: orderId, status }, ctx: { user, supabase } }) => {

  // 'roasted' means packed. Packing takes the coffee out of its container, so
  // a pending order only moves on by picking it, and only goes back by undoing
  // that. Orders packed before picking existed carry on without it.
  const { lines } = await deliveryLines(supabase, orderId)
  if (isPickingEnabled(user.id)) {
    if (status === 'pending' && lines.some((l) => l.picking)) throw new Error('pick_undo_before_pending')
    if (status !== 'pending' && lines.some((l) => l.fulfillment_status === 'pending')) throw new Error('pick_before_packing')
  }

  const { error } = await supabase
    .from('orders')
    .update({ fulfillment_status: status })
    .in('id', lines.map((l) => l.id))

  if (error) {
    console.error('Error updating fulfillment status:', error)
    throw new Error(error.message)
  }

  revalidatePath('/', 'layout')
  return { success: true }
})

export const updatePaymentStatus = authActionClient
  .schema(z.object({ id: orderId, status: z.enum(['pending', 'paid']) }))
  .action(async ({ parsedInput: { id: orderId, status }, ctx: { supabase } }) => {

  const { lines } = await deliveryLines(supabase, orderId)
  const { error } = await supabase
    .from('orders')
    .update({ payment_status: status })
    .in('id', lines.map((l) => l.id))

  if (error) {
    console.error('Error updating payment status:', error)
    throw new Error(error.message)
  }

  revalidatePath('/', 'layout')
  return { success: true }
})

export const updateOrder = authActionClient
  .schema(z.object({ id: orderId, params: orderSchema.partial() }))
  .action(async ({ parsedInput: { id: orderId, params }, ctx: { user, supabase } }) => {

  // 1. Fetch original order details to reconcile inventory
  const { data: oldOrder, error: fetchError } = await supabase
    .from('orders')
    .select('inventory_id, amount_grams, bag_count, bag_type_id, raw_grams_used, preparation_method, deleted_at, picking')
    .eq('id', orderId)
    .single()

  if (fetchError) {
    console.error('Error fetching old order details:', fetchError)
    throw new Error('Failed to retrieve original order details for inventory reconciliation.')
  }
  if (oldOrder.deleted_at) {
    throw new Error('This order was deleted and can no longer be edited.')
  }

  if (params.customer_id === B2B_AUTO_CUSTOMER_ID) {
    params.customer_id = await resolveB2BCustomer(supabase, user.id, params)
  }

  const settings = await fetchSettings()
  const lossPercentage = roastLossPercentage(settings)

  const finalInventoryId = params.inventory_id !== undefined ? params.inventory_id : oldOrder.inventory_id
  const finalAmountGrams = params.amount_grams !== undefined ? params.amount_grams : oldOrder.amount_grams

  // 2. Only fields that actually changed count: the edit form always resends
  // inventory/amount, and recalculating unchanged orders would move stock and
  // rewrite historical costs with today's settings.
  const inventoryChanged = finalInventoryId !== oldOrder.inventory_id ||
    finalAmountGrams !== oldOrder.amount_grams
  const finalBagCount = params.bag_count !== undefined ? params.bag_count : (oldOrder.bag_count ?? 1)
  const finalBagTypeId = params.bag_type_id !== undefined ? params.bag_type_id : oldOrder.bag_type_id
  const finalPreparation = params.preparation_method !== undefined ? params.preparation_method : oldOrder.preparation_method
  const costRelevantChange = inventoryChanged ||
    Number(finalBagCount) !== Number(oldOrder.bag_count ?? 1) ||
    finalBagTypeId !== oldOrder.bag_type_id ||
    finalPreparation !== oldOrder.preparation_method

  // The roasting app already deducted this coffee, in these bags and grind.
  if (oldOrder.picking && (
    inventoryChanged ||
    Number(finalBagCount ?? 1) !== Number(oldOrder.bag_count ?? 1) ||
    finalPreparation !== oldOrder.preparation_method
  )) {
    throw new Error('pick_undo_before_edit')
  }

  // 3. Recompute cost breakdown if cost-relevant fields changed
  const oldRawGrams = oldOrder.inventory_id && oldOrder.amount_grams
    ? (oldOrder.raw_grams_used ?? Math.round(calculateRawGrams(oldOrder.amount_grams, lossPercentage)))
    : 0
  let newRawGrams = oldOrder.raw_grams_used ?? null
  if (inventoryChanged) {
    newRawGrams = finalInventoryId && finalAmountGrams
      ? Math.round(calculateRawGrams(finalAmountGrams, lossPercentage))
      : null
  }

  let costUpdate: Record<string, unknown> = {}

  if (costRelevantChange) {
    let costPerKg: number | null = null
    let costCurrency: string | null = null
    if (finalInventoryId && finalAmountGrams) {
      const { data: invItem } = await supabase
        .from('inventory')
        .select('cost_per_kg, cost_currency')
        .eq('id', finalInventoryId)
        .single()

      if (invItem) {
        costPerKg = invItem.cost_per_kg ? Number(invItem.cost_per_kg) : null
        costCurrency = invItem.cost_currency
      }
    }

    let bagUnitCost: number | null = null
    if (finalBagTypeId) {
      const { data: bagType } = await supabase
        .from('bag_types')
        .select('cost')
        .eq('id', finalBagTypeId)
        .single()
      if (bagType) bagUnitCost = Number(bagType.cost)
    }

    const { costBreakdown, totalCost } = calculateOrderCosts({
      amountGrams: finalAmountGrams ?? 0,
      bagCount: finalBagCount ?? 1,
      settings,
      costPerKg,
      costCurrency,
      bagUnitCost,
      preparationMethod: finalPreparation
    })

    costUpdate = { total_cost: totalCost, cost_breakdown: costBreakdown, raw_grams_used: newRawGrams }
  }

  // 4. Reconcile inventory: give back what this order actually consumed (older
  // rows predate raw_grams_used, so fall back to recomputing), then take the
  // new amount. Each step is recorded so a later failure can undo it.
  const applied: Array<[string, number]> = []
  const undoStock = async () => {
    for (const [inventoryId, delta] of applied.reverse()) {
      await adjustStock(supabase, inventoryId, -delta).catch((err) =>
        console.error('Failed to undo stock adjustment:', err)
      )
    }
  }
  const apply = async (inventoryId: string, delta: number) => {
    await adjustStock(supabase, inventoryId, delta)
    applied.push([inventoryId, delta])
  }

  try {
    if (inventoryChanged && !roastAppKey(user.id)) {
      if (finalInventoryId === oldOrder.inventory_id) {
        const diff = (newRawGrams ?? 0) - oldRawGrams
        if (finalInventoryId && diff !== 0) await apply(finalInventoryId, -diff)
      } else {
        if (oldOrder.inventory_id && oldRawGrams) await apply(oldOrder.inventory_id, oldRawGrams)
        if (finalInventoryId && newRawGrams) await apply(finalInventoryId, -newRawGrams)
      }
    }
  } catch (err) {
    await undoStock()
    throw err
  }

  // 5. Perform database update
  const { data, error } = await supabase
    .from('orders')
    .update({ ...params, ...costUpdate })
    .eq('id', orderId)
    .select()
    .single()

  if (error) {
    console.error('Error updating order:', error)
    await undoStock()
    throw new Error(error.message)
  }

  revalidatePath('/', 'layout')
  return data
})

// Orders are never removed: a delete hides the order (deleted_at) and the
// database keeps its full history in order_events.
export const deleteOrder = authActionClient
  .schema(z.object({ id: orderId, reason: z.string().trim().max(500).optional().nullable() }))
  .action(async ({ parsedInput: { id: orderId, reason }, ctx: { user, supabase } }) => {

  const { data: oldOrder, error: fetchError } = await supabase
    .from('orders')
    .select('inventory_id, amount_grams, raw_grams_used, deleted_at, picking')
    .eq('id', orderId)
    .single()

  if (fetchError) {
    console.error('Error fetching old order details:', fetchError)
    throw new Error('Failed to retrieve order details for deletion.')
  }
  if (oldOrder.deleted_at) {
    return { success: true }
  }
  if (oldOrder.picking) throw new Error('pick_undo_before_delete')

  // Give back the coffee this order consumed, and take it again if the
  // delete fails.
  let restored = 0
  if (oldOrder.inventory_id && oldOrder.amount_grams && !roastAppKey(user.id)) {
    restored = oldOrder.raw_grams_used ??
      Math.round(calculateRawGrams(oldOrder.amount_grams, roastLossPercentage(await fetchSettings())))
    await adjustStock(supabase, oldOrder.inventory_id, restored)
  }

  const { error } = await supabase
    .from('orders')
    .update({ deleted_at: new Date().toISOString(), delete_reason: reason || null })
    .eq('id', orderId)
    .is('deleted_at', null)

  if (error) {
    console.error('Error deleting order:', error)
    if (oldOrder.inventory_id && restored) await adjustStock(supabase, oldOrder.inventory_id, -restored)
    throw new Error(error.message)
  }

  revalidatePath('/', 'layout')
  return { success: true }
})
