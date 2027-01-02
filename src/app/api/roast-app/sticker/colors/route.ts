import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import { callRoastApp, roastAppKey, RoastAppError } from '@/lib/roastApp'
import type { PrintedColor } from '@/utils/stickerColor'

interface Picked {
  salidas: { id: number; sticker?: { nivel: string | null; agtron: number | null; de: PrintedColor['source'] } | null }[]
}

/** The roast level and Agtron each sticker of a packing will say, by part id. */
export async function GET(request: Request) {
  const supabase = await createClient()

  const { data: { user }, error } = await supabase.auth.getUser()
  const key = !error && user ? roastAppKey(user.id) : null
  if (!key) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const pedido = new URL(request.url).searchParams.get('pedido') ?? ''
  if (!/^[\w-]{1,80}$/.test(pedido)) return NextResponse.json({ error: 'Bad request' }, { status: 400 })

  try {
    const { salidas } = await callRoastApp<Picked>(key, `/salidas/${pedido}`)
    return NextResponse.json(Object.fromEntries(salidas.map(({ id, sticker }) => [id, {
      level: sticker?.nivel ?? null,
      agtron: sticker?.agtron ?? null,
      source: sticker?.de ?? null,
    } satisfies PrintedColor])))
  } catch (err) {
    console.error("Error reading the stickers' colors:", err)
    const status = err instanceof RoastAppError && err.status >= 400 && err.status < 500 ? 404 : 502
    return NextResponse.json({ error: 'The roast level could not be read' }, { status })
  }
}
