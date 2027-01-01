import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import { callRoastApp, isPickingEnabled, roastAppKey } from '@/lib/roastApp'
import type { RoastAppContainer, RoastAppGreenLot, RoastAppStock } from '@/types/roastApp'

/** Coffee balances from the roasting app. The key never leaves the server. */
export async function GET() {
  const supabase = await createClient()

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const key = roastAppKey(user.id)
  if (!key) return NextResponse.json({ enabled: false } satisfies RoastAppStock)

  try {
    const [{ envases }, { lotes }, { data: links, error: linksError }] = await Promise.all([
      callRoastApp<{ envases: RoastAppContainer[] }>(key, '/envases'),
      callRoastApp<{ lotes: RoastAppGreenLot[] }>(key, '/verde'),
      supabase.from('roast_app_lots').select('lot_code, inventory_id').eq('user_id', user.id),
    ])
    if (linksError) throw new Error(linksError.message)

    return NextResponse.json({
      enabled: true,
      picking: isPickingEnabled(user.id),
      containers: envases,
      greenLots: lotes,
      lotCoffees: Object.fromEntries((links ?? []).map((l) => [l.lot_code, l.inventory_id])),
    } satisfies RoastAppStock)
  } catch (err) {
    console.error('Error reading the roasting app:', err)
    return NextResponse.json({ error: 'The roasting app did not answer' }, { status: 502 })
  }
}
