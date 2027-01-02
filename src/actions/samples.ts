'use server'

import * as z from 'zod'
import { authActionClient } from '@/lib/safe-action'
import { callRoastApp, isPickingEnabled, roastAppKey, RoastAppError } from '@/lib/roastApp'
import { buildSalidas, SAMPLE_PREFIX } from '@/utils/picking'

// Samples aren't orders: nobody pays for them, so they only live in the roasting
// app, under an id of their own. The prefix keeps these actions off the orders.
const sampleId = z.string().startsWith(SAMPLE_PREFIX).regex(/^[a-z]+-[0-9a-f-]{36}$/)

const keyFor = (userId: string) => {
  const key = roastAppKey(userId)
  if (!key || !isPickingEnabled(userId)) throw new Error('pick_off')
  return key
}

/** Take samples out of a container. The screen chooses the id, so a repeat doesn't deduct twice. */
export const takeSample = authActionClient
  .schema(z.object({
    id: sampleId,
    container: z.string().min(1),
    bags: z.number().int().min(1).max(200),
    grams: z.number().positive().max(5000),
    grind: z.string(),
  }))
  .action(async ({ parsedInput: { id, container, bags, grams, grind }, ctx: { user } }) => {
    const salidas = buildSalidas(
      { amount_grams: bags * grams, bag_count: bags, preparation_method: grind },
      [{ container, bags, grams: null }]
    )
    await callRoastApp(keyFor(user.id), '/salidas', { pedidos: [{ pedido_id: id, para: 'Muestra', motivo: 'muestra', salidas }] })
    return { success: true }
  })

/** Put a sample back in its container. */
export const undoSample = authActionClient
  .schema(z.object({ id: sampleId }))
  .action(async ({ parsedInput: { id }, ctx: { user } }) => {
    await callRoastApp(keyFor(user.id), `/salidas/${id}/anular`, {})
    return { success: true }
  })

/** Round 2x2 stickers, one per sample. Never retried: a repeat prints them again. */
export const printSample = authActionClient
  .schema(z.object({ id: sampleId, partId: z.number().int(), copies: z.number().int().min(1).max(200) }))
  .action(async ({ parsedInput: { id, partId, copies }, ctx: { user } }) => {
    try {
      await callRoastApp(keyFor(user.id), `/salidas/${id}/imprimir`, {
        stickers: [{ salida_id: partId, copias: copies, tipo: 'cafe', sentido: 'circulo' }],
      })
    } catch (err) {
      if (err instanceof RoastAppError && err.status === 0) throw new Error('print_no_answer')
      throw err
    }
    return { success: true }
  })
