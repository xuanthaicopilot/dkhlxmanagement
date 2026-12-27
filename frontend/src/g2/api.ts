import { RequestError, type Host } from '../contract.ts'

/** Same-origin, abortable, single-attempt requests to existing endpoints only. */
export async function call<T = void>(
  host: Host,
  signal: AbortSignal,
  path: string,
  verb: 'GET' | 'POST' | 'PUT' = 'GET',
  payload?: unknown,
  csv = false,
): Promise<T> {
  const write = verb !== 'GET'
  signal.throwIfAborted()
  if (!path.startsWith('/') || path.split('?')[0]!.includes('..') || (write && !host.csrf))
    throw new RequestError(400)
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method: verb,
      signal,
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      headers: {
        Accept: csv ? 'text/csv' : 'application/json',
        ...(write ? { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': host.csrf } : {}),
      },
      body: write ? JSON.stringify(payload) : undefined,
    })
  } catch {
    throw new RequestError(0)
  }
  signal.throwIfAborted()
  if (res.status === 401) host.expired()
  if (!res.ok) {
    const err = new RequestError(res.status)
    if (res.status === 400 || (res.status === 409 && path.startsWith("/license-lookups"))) {
      const data = await res.json().catch(() => null)
      if (typeof data?.error === 'string') err.message = data.error.slice(0, 500)
    }
    throw err
  }
  try {
    if (csv) {
      if (!res.headers.get('Content-Type')?.startsWith('text/csv')) throw new RequestError(0)
      return (await res.blob()) as T
    }
    const text = await res.text()
    signal.throwIfAborted()
    return (text ? JSON.parse(text) : undefined) as T
  } catch {
    throw new RequestError(0)
  }
}
export const local = (utc?: string | null) =>
  utc
    ? new Date(new Date(/Z$|[+-]\d\d:\d\d$/.test(utc) ? utc : utc + 'Z').valueOf() + 25_200_000)
        .toISOString()
        .slice(0, 16)
    : ''
export const utc = (v: string, orig?: string | null) =>
  !v ? null : orig && v === local(orig) ? orig : new Date(v + '+07:00').toISOString()
export const encoded = encodeURIComponent
