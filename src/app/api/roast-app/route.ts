import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import type { RoastAppStock } from '@/types/roastApp'
import { previewSample } from './previewSample'

const BASE_URL = 'https://dostazas.onrender.com/api/ventas'

async function getFromRoastApp(path: string, key: string) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`${path} answered ${res.status}`)
  return res.json()
}

/** Read-only: coffee balances from the roasting app. The key never leaves the server. */
export async function GET() {
  const supabase = await createClient()

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // The key reads one business' stock, but this app has accounts from several
  // (partners, other roasters), so only the configured owner gets the data.
  const key = process.env.VENTAS_API_KEY
  const ownerId = process.env.VENTAS_USER_ID
  if (!key && process.env.VERCEL_ENV === 'preview') return NextResponse.json(previewSample)
  if (!key || !ownerId || user.id !== ownerId) {
    return NextResponse.json({ enabled: false } satisfies RoastAppStock)
  }

  try {
    const [{ envases }, { lotes }] = await Promise.all([
      getFromRoastApp('/envases', key),
      getFromRoastApp('/verde', key),
    ])
    return NextResponse.json({ enabled: true, containers: envases, greenLots: lotes } satisfies RoastAppStock)
  } catch (err) {
    console.error('Error reading the roasting app:', err)
    return NextResponse.json({ error: 'The roasting app did not answer' }, { status: 502 })
  }
}
