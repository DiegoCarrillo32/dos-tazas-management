// TEMPORARY, preview only: removed before merging. Runs one picking cycle on
// the roasting app's test container, with the test key, and always undoes it.
import { NextResponse } from 'next/server'
import { buildSalidas } from '@/utils/picking'

export const dynamic = 'force-dynamic'
const BASE = 'https://dostazas.onrender.com/api/ventas'

export async function GET() {
  if (process.env.VERCEL_ENV !== 'preview') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const key = process.env.VENTAS_API_KEY_PRUEBA
  if (!key) return NextResponse.json({ error: 'VENTAS_API_KEY_PRUEBA is missing' }, { status: 503 })

  const log: { step: string; status: number; body: unknown }[] = []
  const call = async (step: string, path: string, body?: unknown) => {
    const res = await fetch(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(40_000),
    })
    const json = await res.json().catch(() => null)
    log.push({ step, status: res.status, body: json })
    console.log(`[prueba] ${step} ${res.status} ${JSON.stringify(json)}`)
    return json
  }

  const before = await call('containers', '/envases')
  const container = before?.envases?.length === 1 ? before.envases[0] : null
  if (!container || container.gramos < 500) {
    return NextResponse.json({ error: 'Expected one test container with at least 500 g', log })
  }

  const id = `prueba-${Date.now()}`
  const order = { amount_grams: 100, bag_count: 1, preparation_method: 'Auto-Drip' }
  const pedido = (grams: number | null) => ({
    pedidos: [{ pedido_id: id, para: 'Prueba', salidas: buildSalidas(order, [{ container: container.codigo, bags: 1, grams }]) }],
  })
  try {
    await call('pick', '/salidas', pedido(null))
    await call('same again', '/salidas', pedido(null))
    await call('other data', '/salidas', pedido(105))
    await call('read it', `/salidas/${id}`)
    await call('undo', `/salidas/${id}/anular`, {})
    await call('undo again', `/salidas/${id}/anular`, {})
    await call('read it undone', `/salidas/${id}`)
    await call('too much', '/salidas', pedido(container.gramos + 5000))
    await call('pick after undo', '/salidas', pedido(105))
  } finally {
    await call('final undo', `/salidas/${id}/anular`, {})
    await call('containers after', '/envases')
  }
  const undone = log.at(-2)?.status === 200
  return new NextResponse(
    undone ? 'Prueba terminada y anulada. Ya podes cerrar esta pagina.' : 'La prueba termino, pero no se pudo anular. Avisale a Claude.'
  )
}
