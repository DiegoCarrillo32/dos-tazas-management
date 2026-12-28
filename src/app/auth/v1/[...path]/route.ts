// TEST BRANCH ONLY: fake auth service with an invented user. Never merge.
import { NextResponse } from 'next/server'
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'prueba@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
export async function GET(req: Request) {
  const ok = req.headers.get('authorization')?.endsWith('.good')
  return ok ? NextResponse.json(user) : NextResponse.json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, { status: 403, headers: { 'x-supabase-api-version': '2024-01-01' } })
}
export async function PUT(req: Request) {
  const { password } = await req.json()
  const h = { 'x-supabase-api-version': '2024-01-01' }
  if (password === 'mismaclave') return NextResponse.json({ code: 'same_password', message: 'New password should be different' }, { status: 422, headers: h })
  if (password === 'debil12345') return NextResponse.json({ code: 'weak_password', message: 'weak', weak_password: { reasons: ['pwned'] } }, { status: 422, headers: h })
  return NextResponse.json(user)
}
export async function POST() { return new NextResponse(null, { status: 204 }) }
