import type { Host } from '../contract.ts'
import { RequestError } from '../contract.ts'

export type Command = {
  path: string
  method: 'PUT' | 'POST'
  payload: object
  confirmation: string
  csv?: string
}

async function send(host: Host, path: string, signal: AbortSignal, command?: Command) {
  if (command && !host.csrf) throw new RequestError(400)
  const response = await fetch('/api/' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
    method: command?.method ?? 'GET',
    headers: {
      Accept: command?.csv ? 'text/csv' : 'application/json',
      ...(command ? { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': host.csrf } : {}),
    },
    body: command ? JSON.stringify(command.payload) : undefined,
  })
  signal.throwIfAborted()
  if (response.status === 401) host.expired()
  if (!response.ok) {
    const problem = new RequestError(response.status)
    if (response.status === 400) {
      const result = await response.json().catch(() => null)
      if (typeof result?.error === 'string' && result.error.length <= 400) problem.message = result.error
    }
    throw problem
  }
  return response
}
export async function read<T>(host: Host, path: string, signal: AbortSignal): Promise<T> {
  const result: T = await (await send(host, path, signal)).json()
  signal.throwIfAborted()
  return result
}
// Never retry in the transport. Only the payment form exposes explicit same-command replay.
export async function write(host: Host, cmd: Command, signal: AbortSignal) {
  const response = await send(host, cmd.path, signal, cmd)
  if (cmd.csv) {
    const blob = await response.blob()
    signal.throwIfAborted()
    if (!blob.type.startsWith('text/csv')) throw new RequestError(0)
    const url = URL.createObjectURL(blob),
      link = document.createElement('a')
    link.href = url
    link.download = cmd.csv
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    return 'Đã tạo tệp CSV theo bộ lọc.'
  }
  if (cmd.path === 'finance/payments') {
    const result: { id: number; duplicate?: boolean } = await response.json()
    signal.throwIfAborted()
    if (!Number.isSafeInteger(result.id) || result.id < 1) throw new RequestError(0)
    return (
      (result.duplicate ? 'Đã có giao dịch #' : 'Đã ghi giao dịch #') +
      result.id +
      (result.duplicate ? '. Không tạo thêm giao dịch.' : '.')
    )
  }
  // Results.Ok() is an empty 200. Other commands return JSON objects. A proxy
  // login/error page, partial download or asynchronous 202 is not an acknowledgement.
  const body = await response.text()
  signal.throwIfAborted()
  if (response.status !== 200 && response.status !== 204) throw new RequestError(0)
  if (body) {
    if (!response.headers.get('content-type')?.toLowerCase().includes('application/json'))
      throw new RequestError(0)
    const result: unknown = JSON.parse(body)
    if (!result || typeof result !== 'object' || Array.isArray(result) || 'error' in result)
      throw new RequestError(0)
  }
  return 'Máy chủ đã xác nhận thay đổi.'
}
