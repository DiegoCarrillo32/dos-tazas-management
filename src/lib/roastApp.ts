// Server only: the key must never reach the browser.
const BASE_URL = 'https://dostazas.onrender.com/api/ventas'

/** The roasting app answered with an error; `message` is its own text, ready to show. */
export class RoastAppError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/**
 * The key reads and moves one business' stock, but this app has accounts from
 * several (partners, other roasters), so only the configured owner gets it.
 */
export function roastAppKey(userId: string): string | null {
  const key = process.env.VENTAS_API_KEY
  const ownerId = process.env.VENTAS_USER_ID
  return key && ownerId && userId === ownerId ? key : null
}

/** Picking needs the full key, so it has its own switch. */
export function isPickingEnabled(userId: string): boolean {
  return process.env.VENTAS_ALISTAR === 'true' && roastAppKey(userId) !== null
}

/** Without `body` it is a GET; `null` is a POST without one. */
export async function requestRoastApp(key: string, path: string, body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body == null ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body == null ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
  } catch (err) {
    console.error(`Roasting app ${path}:`, err)
    throw new RoastAppError(0, 'pick_no_answer')
  }
  if (!res.ok) {
    const { detail } = await res.json().catch(() => ({ detail: null }))
    throw new RoastAppError(res.status, typeof detail === 'string' ? detail : `${path} answered ${res.status}`)
  }
  return res
}

export const callRoastApp = async <T>(key: string, path: string, body?: unknown): Promise<T> =>
  (await requestRoastApp(key, path, body)).json()
