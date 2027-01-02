'use server'

import { revalidatePath } from 'next/cache'
import * as z from 'zod'
import { authActionClient } from '@/lib/safe-action'
import { callRoastApp, isPickingEnabled, roastAppKey, RoastAppError } from '@/lib/roastApp'
import { buildSalidas, partBags, pickedBags, pickedParts } from '@/utils/picking'
import { deliveryIdOf } from '@/utils/deliveries'
import { colorParams, stickerColorSchema } from '@/utils/stickerColor'
import type { OrderPicking } from '@/types/roastApp'

// Errors thrown here are dictionary keys, or the roasting app's own message.

const toPicking = ({ pedido_id, fecha, salidas }: OrderPicking): OrderPicking => ({ pedido_id, fecha, salidas })

/**
 * Take bags out of their containers for one or several lines, all or nothing.
 * Each time has its own id in the roasting app, chosen by the screen, so that
 * repeating a request whose answer was lost doesn't deduct twice.
 */
export const packOrders = authActionClient
  .schema(z.object({
    orders: z.array(z.object({
      id: z.string().uuid(),
      pedidoId: z.string(),
      parts: z.array(z.object({
        container: z.string().min(1),
        bags: z.number().int().min(0),
        grams: z.number().positive().nullable(),
      })).min(1),
    })).min(1).max(30),
  }))
  .action(async ({ parsedInput: { orders }, ctx: { user, supabase } }) => {

  const key = roastAppKey(user.id)
  if (!key || !isPickingEnabled(user.id)) throw new Error('pick_off')

  const { data: rows, error } = await supabase
    .from('orders')
    .select('id, amount_grams, bag_count, preparation_method, fulfillment_status, picking, customers (full_name)')
    .in('id', orders.map((o) => o.id))
    .eq('user_id', user.id)
    .is('deleted_at', null)
  if (error || !rows) throw new Error('order_update_failed')

  const lines = orders.map(({ id, pedidoId, parts }) => {
    const order = rows.find((r) => r.id === id)
    if (!order || !/^-\d+$/.test(pedidoId.replace(id, ''))) throw new Error('order_update_failed')
    const packed = pickedParts(order)
    const others = packed.filter((p) => p.pedido_id !== pedidoId)
    // All packed, or packed before the containers were counted. Unless this
    // very request is what packed it, and its answer got lost.
    if (order.fulfillment_status !== 'pending' && others.length === packed.length) throw new Error('pick_already')

    const bagsLeft = (order.bag_count || 1) - others.reduce((sum, p) => sum + partBags(p), 0)
    const customer = Array.isArray(order.customers) ? order.customers[0] : order.customers
    return {
      id,
      others,
      bagsLeft,
      pedido: { pedido_id: pedidoId, para: customer?.full_name ?? '', salidas: buildSalidas(order, parts, bagsLeft) },
    }
  })

  let packed: OrderPicking[]
  let recovered = false
  try {
    packed = (await callRoastApp<{ pedidos: OrderPicking[] }>(key, '/salidas', { pedidos: lines.map((l) => l.pedido) })).pedidos
  } catch (err) {
    // 409 is either "not enough coffee" or "already packed with other data":
    // the latter means an earlier answer never reached us, so keep that one.
    if (!(err instanceof RoastAppError) || err.status !== 409) throw err
    const existing = await Promise.all(lines.map(({ pedido: { pedido_id } }) =>
      callRoastApp<OrderPicking & { anulada?: boolean }>(key, `/salidas/${pedido_id}`)
        .then((found) => ({ ...found, pedido_id }))
        .catch(() => null)
    ))
    packed = existing.filter((p) => p !== null && !p.anulada && p.salidas?.length > 0) as OrderPicking[]
    if (packed.length === 0) throw err
    recovered = true
  }

  // If this fails, packing again with the same data doesn't deduct twice.
  const done = lines.flatMap((line) => {
    const part = packed.find((p) => p.pedido_id === line.pedido.pedido_id)
    return part ? [{ ...line, part: toPicking(part) }] : []
  })
  const saved = await Promise.all(done.map(({ id, others, bagsLeft, part }) =>
    supabase
      .from('orders')
      .update({
        picking: [...others, part],
        fulfillment_status: partBags(part) >= bagsLeft ? 'roasted' : 'pending',
      })
      .eq('id', id)
  ))
  const saveError = saved.find((r) => r.error)?.error
  if (saveError) {
    console.error('Error saving the picking:', saveError)
    throw new Error('pick_not_saved')
  }

  revalidatePath('/', 'layout')
  return { recovered, packed: done.map(({ id, part }) => ({ id, part })) }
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
 * single one for a part. `colors` is what was written by hand, by part, and
 * printing saves it. Never retried: a repeat prints them again.
 */
export const printStickers = authActionClient
  .schema(z.object({ id: z.string().uuid(), pedidoId: z.string(), partId: z.number().int().optional(), shape: z.enum(['vertical', 'horizontal']), colors: z.record(z.string(), stickerColorSchema).optional() }))
  .action(async ({ parsedInput: { id, pedidoId, partId, shape, colors }, ctx: { user, supabase } }) => {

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

  const stickers = picking.salidas
    // A part without bags only topped up another one's.
    .filter((s) => (partId ? s.id === partId : s.bolsas))
    .map((s) => ({ salida_id: s.id, copias: partId ? 1 : s.bolsas, tipo: 'cafe', sentido: shape, ...colorParams(colors?.[s.id] ?? {}) }))

  try {
    await callRoastApp(key, `/salidas/${pedidoId}/imprimir`, { stickers })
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
