import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import { callRoastApp, roastAppKey } from '@/lib/roastApp'
import { SAMPLE_PREFIX } from '@/utils/picking'
import type { RoastAppPickPart, RoastAppSample } from '@/types/roastApp'

const DAYS = 7

/** The samples of the last days, newest first. */
export async function GET() {
  const supabase = await createClient()

  const { data: { user }, error } = await supabase.auth.getUser()
  const key = !error && user ? roastAppKey(user.id) : null
  if (!key) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // The roasting app counts days in Costa Rica; en-CA writes them as YYYY-MM-DD.
  const day = (ago: number) =>
    new Date(Date.now() - ago * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' })

  try {
    const { salidas } = await callRoastApp<{
      salidas: (RoastAppPickPart & { pedido_id: string | null; fecha: string; anulada: boolean })[]
    }>(key, `/salidas?desde=${day(DAYS)}&hasta=${day(0)}`)
    const samples: RoastAppSample[] = salidas
      .filter((s) => s.pedido_id?.startsWith(SAMPLE_PREFIX) && !s.anulada)
      .map((s) => ({
        id: s.pedido_id!, partId: s.id, date: s.fecha, container: s.envase, coffee: s.cafe, grams: s.gramos, bags: s.bolsas ?? 1,
      }))
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    return NextResponse.json(samples)
  } catch (err) {
    console.error('Error reading the samples:', err)
    return NextResponse.json({ error: 'The roasting app did not answer' }, { status: 502 })
  }
}
