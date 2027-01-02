import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import { callRoastApp, roastAppKey } from '@/lib/roastApp'
import type { StickerRoll } from '@/types/roastApp'

/** Whether the roastery's sticker printer can print now, and the roll its last sticker came out on. */
export async function GET() {
  const supabase = await createClient()

  const { data: { user }, error } = await supabase.auth.getUser()
  const key = !error && user ? roastAppKey(user.id) : null
  if (!key) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const { lista, ultimo_rollo } = await callRoastApp<{ lista: boolean; ultimo_rollo: StickerRoll | null }>(key, '/impresora')
    return NextResponse.json({ ready: lista, lastRoll: ultimo_rollo })
  } catch (err) {
    console.error('Error reading the printer:', err)
    return NextResponse.json({ error: 'The roasting app did not answer' }, { status: 502 })
  }
}
