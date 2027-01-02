import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import * as z from 'zod'
import { colorParams, stickerColorSchema } from '@/utils/stickerColor'
import { requestRoastApp, roastAppKey, RoastAppError } from '@/lib/roastApp'

const query = stickerColorSchema.extend({
  pedido: z.string().regex(/^[\w-]{1,80}$/),
  part: z.string().regex(/^\d+$/),
  shape: z.enum(['vertical', 'horizontal', 'circulo']),
})

/** How a packed bag's sticker will come out. The browser doesn't have the key, so it asks here. */
export async function GET(request: Request) {
  const supabase = await createClient()

  const { data: { user }, error } = await supabase.auth.getUser()
  const key = !error && user ? roastAppKey(user.id) : null
  if (!key) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  const { pedido, part, shape, ...color } = parsed.data
  const params = new URLSearchParams({ salida_id: part, tipo: 'cafe', sentido: shape })
  for (const [name, value] of Object.entries(colorParams(color))) params.set(name, String(value))

  try {
    const image = await requestRoastApp(key, `/salidas/${pedido}/etiqueta.png?${params}`)
    // Its QR changes once it has been printed, so it is never kept.
    return new NextResponse(image.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('Error reading the sticker:', err)
    const status = err instanceof RoastAppError && err.status >= 400 && err.status < 500 ? 404 : 502
    return NextResponse.json({ error: 'The sticker could not be shown' }, { status })
  }
}
