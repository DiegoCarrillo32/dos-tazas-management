import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'

/** A customer's latest orders, to start a new one from. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('orders')
    .select('id, inventory_id, preparation_method, roast_level, amount_grams, bag_count, bag_type_id, total_price')
    .eq('customer_id', id)
    .is('deleted_at', null)
    .order('order_date', { ascending: false })
    .limit(20)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json(data || [])
}
