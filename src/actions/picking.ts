'use server'

import { revalidatePath } from 'next/cache'
import * as z from 'zod'
import { authActionClient } from '@/lib/safe-action'
import { callRoastApp, isPickingEnabled, roastAppKey, RoastAppError } from '@/lib/roastApp'
import { buildSalidas } from '@/utils/picking'
import type { OrderPicking } from '@/types/roastApp'

// Errors thrown here are dictionary keys, or the roasting app's own message.

const toPicking = ({ fecha, salidas }: OrderPicking): OrderPicking => ({ fecha, salidas })

/** Take the order's coffee out of its containers. All or nothing. */
export const pickOrder = authActionClient
  .schema(z.object({
    id: z.string().uuid(),
    parts: z.array(z.object({
      container: z.string().min(1),
      bags: z.number().int().min(0),
      grams: z.number().positive().nullable(),
    })).min(1),
  }))
  .action(async ({ parsedInput: { id, parts }, ctx: { user, supabase } }) => {

  const key = roastAppKey(user.id)
  if (!key || !isPickingEnabled(user.id)) throw new Error('pick_off')

  const { data: order, error } = await supabase
    .from('orders')
    .select('amount_grams, bag_count, preparation_method, fulfillment_status, picking, customers (full_name)')
    .eq('id', id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single()
  if (error || !order) throw new Error('order_update_failed')
  if (order.picking) throw new Error('pick_already')

  const customer = Array.isArray(order.customers) ? order.customers[0] : order.customers
  const pedido = { pedido_id: id, para: customer?.full_name ?? '', salidas: buildSalidas(order, parts) }

  let picking: OrderPicking
  let recovered = false
  try {
    const { pedidos } = await callRoastApp<{ pedidos: OrderPicking[] }>(key, '/salidas', { pedidos: [pedido] })
    picking = toPicking(pedidos[0])
  } catch (err) {
    // 409 is either "not enough coffee" or "already picked with other data":
    // the latter means an earlier answer never reached us, so keep that one.
    if (!(err instanceof RoastAppError) || err.status !== 409) throw err
    const existing = await callRoastApp<OrderPicking & { anulada?: boolean }>(key, `/salidas/${id}`).catch(() => null)
    if (!existing?.salidas?.length || existing.anulada) throw err
    picking = toPicking(existing)
    recovered = true
  }

  // If this fails, picking again with the same data doesn't deduct twice.
  const { error: saveError } = await supabase
    .from('orders')
    .update({
      picking,
      ...(order.fulfillment_status === 'pending' ? { fulfillment_status: 'roasted' } : {}),
    })
    .eq('id', id)
  if (saveError) {
    console.error('Error saving the picking:', saveError)
    throw new Error('pick_not_saved')
  }

  revalidatePath('/', 'layout')
  return { recovered }
})

/** Put the coffee back in its containers. A delivered order goes back to roasted. */
export const undoPick = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput: { id }, ctx: { user, supabase } }) => {

  const key = roastAppKey(user.id)
  if (!key || !isPickingEnabled(user.id)) throw new Error('pick_off')

  const { data: order, error } = await supabase
    .from('orders')
    .select('fulfillment_status')
    .eq('id', id)
    .eq('user_id', user.id)
    .single()
  if (error || !order) throw new Error('order_update_failed')

  // Repeating it changes nothing there, so a failed save below can be retried.
  await callRoastApp(key, `/salidas/${id}/anular`, {})

  const { error: saveError } = await supabase
    .from('orders')
    .update({
      picking: null,
      ...(order.fulfillment_status === 'delivered' ? { fulfillment_status: 'roasted' } : {}),
    })
    .eq('id', id)
  if (saveError) {
    console.error('Error clearing the picking:', saveError)
    throw new Error('pick_undo_not_saved')
  }

  revalidatePath('/', 'layout')
  return { success: true }
})

/** Say which coffee a roasting app lot is, or null to unlink it. */
export const setLotCoffee = authActionClient
  .schema(z.object({ lotCode: z.string().min(1), inventoryId: z.string().uuid().nullable() }))
  .action(async ({ parsedInput: { lotCode, inventoryId }, ctx: { user, supabase } }) => {

  const { error } = inventoryId
    ? await supabase.from('roast_app_lots').upsert({ user_id: user.id, lot_code: lotCode, inventory_id: inventoryId })
    : await supabase.from('roast_app_lots').delete().eq('user_id', user.id).eq('lot_code', lotCode)
  if (error) {
    console.error('Error linking the lot:', error)
    throw new Error(error.message)
  }
  return { success: true }
})
