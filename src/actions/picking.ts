'use server'

import { revalidatePath } from 'next/cache'
import * as z from 'zod'
import { authActionClient } from '@/lib/safe-action'
import { callRoastApp, isPickingEnabled, roastAppKey, RoastAppError } from '@/lib/roastApp'
import { buildSalidas, partBags, pickedBags, pickedParts } from '@/utils/picking'
import { deliveryIdOf } from '@/utils/deliveries'
import type { OrderPicking } from '@/types/roastApp'

// Errors thrown here are dictionary keys, or the roasting app's own message.

const toPicking = ({ pedido_id, fecha, salidas }: OrderPicking): OrderPicking => ({ pedido_id, fecha, salidas })

/**
 * Take a line's bags out of their containers: all of them, or the ones packed
 * now. Each time has its own id in the roasting app: the line's and a number.
 */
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
    .select('id, amount_grams, bag_count, preparation_method, fulfillment_status, picking, customers (full_name)')
    .eq('id', id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single()
  if (error || !order) throw new Error('order_update_failed')
  // All packed, or packed before the containers were counted.
  if (order.fulfillment_status !== 'pending') throw new Error('pick_already')
  const packed = pickedParts(order)
  const bagsLeft = (order.bag_count || 1) - pickedBags(order)

  const customer = Array.isArray(order.customers) ? order.customers[0] : order.customers
  let number = 1
  while (packed.some((p) => p.pedido_id === `${id}-${number}`)) number++
  const pedidoId = `${id}-${number}`
  const pedido = { pedido_id: pedidoId, para: customer?.full_name ?? '', salidas: buildSalidas(order, parts, bagsLeft) }

  let part: OrderPicking
  let recovered = false
  try {
    const { pedidos } = await callRoastApp<{ pedidos: OrderPicking[] }>(key, '/salidas', { pedidos: [pedido] })
    part = toPicking(pedidos[0])
  } catch (err) {
    // 409 is either "not enough coffee" or "already picked with other data":
    // the latter means an earlier answer never reached us, so keep that one.
    if (!(err instanceof RoastAppError) || err.status !== 409) throw err
    const existing = await callRoastApp<OrderPicking & { anulada?: boolean }>(key, `/salidas/${pedidoId}`).catch(() => null)
    if (!existing?.salidas?.length || existing.anulada) throw err
    part = toPicking({ ...existing, pedido_id: pedidoId })
    recovered = true
  }

  // If this fails, picking again with the same data doesn't deduct twice.
  const { error: saveError } = await supabase
    .from('orders')
    .update({
      picking: [...packed, part],
      fulfillment_status: partBags(part) >= bagsLeft ? 'roasted' : 'pending',
    })
    .eq('id', id)
  if (saveError) {
    console.error('Error saving the picking:', saveError)
    throw new Error('pick_not_saved')
  }

  revalidatePath('/', 'layout')
  return { recovered, pedidoId }
})

/** Put what was packed one time back in its containers. The order goes back to pending. */
export const undoPick = authActionClient
  .schema(z.object({ id: z.string().uuid(), pedidoId: z.string() }))
  .action(async ({ parsedInput: { id, pedidoId }, ctx: { user, supabase } }) => {

  const key = roastAppKey(user.id)
  if (!key || !isPickingEnabled(user.id)) throw new Error('pick_off')

  const { data: order, error } = await supabase
    .from('orders')
    .select('id, delivery_id, picking')
    .eq('id', id)
    .eq('user_id', user.id)
    .single()
  if (error || !order) throw new Error('order_update_failed')

  const packed = pickedParts(order)
  if (!packed.some((p) => p.pedido_id === pedidoId)) throw new Error('pick_undo_gone')

  // Repeating it changes nothing there, so a failed save below can be retried.
  await callRoastApp(key, `/salidas/${pedidoId}/anular`, {})
  const rest = packed.filter((p) => p.pedido_id !== pedidoId)

  const { error: saveError } = await supabase
    .from('orders')
    .update({ picking: rest.length > 0 ? rest : null, fulfillment_status: 'pending' })
    .eq('id', id)
  if (saveError) {
    console.error('Error clearing the picking:', saveError)
    throw new Error('pick_undo_not_saved')
  }

  // The order is delivered whole, so its other lines aren't delivered either.
  const delivery = deliveryIdOf(order)
  const { error: linesError } = await supabase
    .from('orders')
    .update({ fulfillment_status: 'roasted' })
    .or(`id.eq.${delivery},delivery_id.eq.${delivery}`)
    .eq('fulfillment_status', 'delivered')
  if (linesError) console.error('Error bringing back the other lines:', linesError)

  revalidatePath('/', 'layout')
  return { success: true }
})

/**
 * Send the picked bags' stickers to the roastery's printer: one per bag, or a
 * single one for a part. Never retried: a repeat prints them again.
 */
export const printStickers = authActionClient
  .schema(z.object({ id: z.string().uuid(), pedidoId: z.string(), partId: z.number().int().optional() }))
  .action(async ({ parsedInput: { id, pedidoId, partId }, ctx: { user, supabase } }) => {

  const key = roastAppKey(user.id)
  if (!key || !isPickingEnabled(user.id)) throw new Error('pick_off')

  const { data: order, error } = await supabase
    .from('orders')
    .select('id, picking')
    .eq('id', id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single()
  if (error || !order) throw new Error('order_update_failed')
  const picking = pickedParts(order).find((p) => p.pedido_id === pedidoId)
  if (!picking || (partId && !picking.salidas.some((s) => s.id === partId))) throw new Error('print_not_picked')

  try {
    await callRoastApp(key, `/salidas/${pedidoId}/imprimir`, partId ? { stickers: [{ salida_id: partId, copias: 1 }] } : null)
  } catch (err) {
    if (err instanceof RoastAppError && err.status === 0) throw new Error('print_no_answer')
    throw err
  }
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
