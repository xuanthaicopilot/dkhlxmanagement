import { confirmDialog } from '../confirmation.ts'
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { failure, type Host } from '../contract.ts'
import { read, write, type Command } from './api.ts'
import { numberValue, type Filters, type Page, type Partner } from './model.ts'

export const Session = createContext<Host | null>(null)
export const useHost = () => useContext(Session)!
export const isFinance = (host: Host) => host.role === 'Admin' || host.role === 'Finance'
export type Finish = (notice?: string) => void
export type Actions = { close: () => void; done: Finish }

export function useRead<T>(path: string) {
  const host = useHost()
  const [seq, setSeq] = useState(0)
  const [result, setResult] = useState<{ path: string; seq: number; value?: T; error?: string }>()
  useEffect(() => {
    const ctrl = new AbortController()
    read<T>(host, path, ctrl.signal)
      .then((value) => {
        if (!ctrl.signal.aborted) setResult({ path, seq, value })
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setResult({ path, seq, error: failure(err).message })
      })
    return () => ctrl.abort()
  }, [path, host, seq])
  const current = result?.path === path && result.seq === seq ? result : undefined
  const reload = () => setSeq((s) => s + 1)
  const fallback = current?.error ? (
    <p role="alert">
      {current.error}{' '}
      <button type="button" onClick={reload}>
        Tải lại dữ liệu
      </button>
    </p>
  ) : (
    <p role="status">Đang tải…</p>
  )
  return { value: current?.value, reload, fallback }
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="g5-panel">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
export function Numbers({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="g5-numbers">
      {items.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
type Column<T> = [string, (row: T) => ReactNode, ((row: T) => number | string | null)?]
// Only sort the loaded rows. Whole-result ordering is explicitly a server filter.
export function Table<T>({
  title,
  rows,
  columns,
  open,
}: {
  title: string
  rows: T[]
  columns: Column<T>[]
  open?: (row: T) => void
}) {
  const [sort, setSort] = useState({ key: '', dir: 1 })
  const [hidden, setHidden] = useState<string[]>([])
  const [order, setOrder] = useState(() => columns.map((c) => c[0]))
  const [dense, setDense] = useState(false)
  const key = columns.find((c) => c[0] === sort.key)?.[2]
  const visible = columns
    .filter((c) => !hidden.includes(c[0]))
    .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
  const shown = key
    ? [...rows].sort((a, b) => {
        const x = key(a),
          y = key(b)
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
        return (
          sort.dir *
          (typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x).localeCompare(String(y), 'vi', { numeric: true }))
        )
      })
    : rows
  function move(i: number, step: number) {
    const next = [...order]
    next.splice(i + step, 0, ...next.splice(i, 1))
    setOrder(next)
  }
  if (!rows.length) return <p className="g5-empty">Chưa có dữ liệu.</p>
  return (
    <div className="g5-grid">
      {columns.length > 4 && (
        <details>
          <summary>Tùy chỉnh cột</summary>
          <div className="g5-cols">
            <label>
              <input type="checkbox" checked={dense} onChange={(e) => setDense(e.target.checked)} /> Thu gọn
              dòng
            </label>
            {order.map((name, i) => (
              <div key={name}>
                <label>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(name)}
                    disabled={!i || name === 'Thao tác'}
                    onChange={(e) => {
                      setHidden(e.target.checked ? hidden.filter((h) => h !== name) : [...hidden, name])
                      if (sort.key === name) setSort({ key: '', dir: 1 })
                    }}
                  />
                  {name}
                </label>
                {i > 0 && (
                  <>
                    <button
                      type="button"
                      aria-label={'Sang trái: ' + name}
                      disabled={i <= 1}
                      onClick={() => move(i, -1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      aria-label={'Sang phải: ' + name}
                      disabled={i === order.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      →
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {columns.some((c) => c[2]) && (
        <small>
          Bấm tiêu đề để xếp trong trang này.{' '}
          {sort.key && (
            <button type="button" onClick={() => setSort({ key: '', dir: 1 })}>
              Bỏ xếp theo {sort.key}
            </button>
          )}
        </small>
      )}
      <div className="g5-scroll" role="region" tabIndex={0} aria-label={title}>
        <table aria-label={title} className={dense ? 'g5-dense' : ''}>
          <thead>
            <tr>
              {visible.map(([name, , sortable]) => (
                <th
                  key={name}
                  scope="col"
                  aria-sort={name === sort.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => setSort({ key: name, dir: sort.key === name ? -sort.dir : 1 })}
                    >
                      {name}
                      <span aria-hidden="true">
                        {' '}
                        {sort.key === name ? (sort.dir === 1 ? '↑' : '↓') : '↕'}
                      </span>
                    </button>
                  ) : (
                    name
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr
                key={i}
                onDoubleClick={(e) => {
                  if (!(e.target as Element).closest('button,a,details,input,label,select,textarea'))
                    open?.(row)
                }}
              >
                {visible.map(([name, render]) => (
                  <td key={name} data-label={name}>
                    {render(row) ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
export function Pager({
  page,
  set,
}: {
  page: Pick<Page<unknown>, 'page' | 'size' | 'total'>
  set: (p: number) => void
}) {
  const last = Math.max(1, Math.ceil(page.total / page.size))
  return (
    <div className="g5-row">
      <small>
        {page.total} kết quả · Trang {page.page}/{last}
      </small>
      <button type="button" disabled={page.page <= 1} onClick={() => set(page.page - 1)}>
        Trước
      </button>
      <button type="button" disabled={page.page >= last} onClick={() => set(page.page + 1)}>
        Sau
      </button>
    </div>
  )
}

export function Partners({ rows, value, required }: { rows: Partner[]; value?: string; required?: boolean }) {
  return (
    <label>
      Đối tác
      <select name="partnerId" defaultValue={value ?? ''} required={required}>
        <option value="">{required ? 'Chọn đối tác' : 'Tất cả đối tác'}</option>
        {rows.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Dates({
  filters,
  exclusive = false,
  required = false,
}: {
  filters: Filters
  exclusive?: boolean
  required?: boolean
}) {
  return (
    <>
      <label>
        Từ ngày
        <input type="date" name="from" min="2000-01-01" required={required} defaultValue={filters.from} />
      </label>
      <label>
        {exclusive ? 'Đến trước ngày' : 'Đến ngày'}
        <input type="date" name="to" required={required} defaultValue={filters.to} max="9998-12-31" />
      </label>
    </>
  )
}
export function Filter({
  children,
  apply,
  reset,
  exclusive = false,
}: {
  children: ReactNode
  apply: (f: Filters) => void
  reset: () => void
  exclusive?: boolean
}) {
  const [error, setError] = useState('')
  return (
    <form
      className="g5-row"
      onSubmit={(event) => {
        event.preventDefault()
        const entries: Filters = {}
        new FormData(event.currentTarget).forEach((v, k) => {
          if (String(v).trim()) entries[k] = String(v).trim()
        })
        if (
          entries.from &&
          entries.to &&
          (entries.from > entries.to || (exclusive && entries.from === entries.to))
        ) {
          setError('Khoảng ngày không hợp lệ.')
          return
        }
        setError('')
        apply(entries)
      }}
    >
      {children}
      <button type="submit" className="primary">
        Áp dụng
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.form?.reset()
          setError('')
          reset()
        }}
      >
        Đặt lại
      </button>
      {error && <span role="alert">{error}</span>}
    </form>
  )
}

export function Amount({
  name,
  label,
  value,
  optional = false,
  min = 0,
  disabled = false,
}: {
  name: string
  label: string
  value?: number | null
  optional?: boolean
  min?: number
  disabled?: boolean
}) {
  return (
    <label>
      {label} (₫)
      <input
        name={name}
        defaultValue={value ?? ''}
        type="text"
        autoComplete="off"
        placeholder={optional ? 'Chưa xác định' : 'Số nguyên VND'}
        inputMode="numeric"
        required={!optional}
        disabled={disabled}
        onChange={(e) => {
          const field = e.currentTarget
          field.setCustomValidity('')
          if (field.value)
            try {
              numberValue(field.value, min)
            } catch {
              field.setCustomValidity('Nhập số nguyên VND hợp lệ, không dùng dấu phân cách.')
            }
        }}
      />
    </label>
  )
}

export function Popup({
  title,
  children,
  close,
  receipt = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  receipt?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => {
      d.close()
    }
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      className={'g5-modal' + (receipt ? ' g5-receipt' : '')}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="g5-row">
        <h2 id={id}>{title}</h2>
        {!receipt && document.getElementById('bug-report-open') && (
          <button type="button" onClick={() => document.getElementById('bug-report-open')?.click()}>
            Báo lỗi
          </button>
        )}
        <button type="button" onClick={close}>
          Đóng
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  )
}

// Lock on first uncertain reply. Even after a failed replay, never construct another identifier.
// Other endpoints have no operation key: only let the user close and fetch a fresh snapshot.
export function Editor({
  title,
  children,
  prepare,
  close,
  done,
  reconcile,
  inlineConfirm = false,
  reviewLabels,
}: {
  title: string
  children: ReactNode
  prepare: (data: FormData) => Command
  reconcile?: (cmd: Command) => ReactNode
  inlineConfirm?: boolean
  reviewLabels?: { start: string; heading: string; apply: string }
} & Actions) {
  const host = useHost()
  const [pending, setPending] = useState(false)
  const [warning, setWarning] = useState('')
  const [unknown, setUnknown] = useState<Command>()
  const [stale, setStale] = useState(false)
  const [review, setReview] = useState<{ cmd: Command; replay: boolean }>()
  const [confirmClose, setConfirmClose] = useState(false)
  const busy = useRef(false)
  const dirty = useRef(false)
  const request = useRef<AbortController | null>(null)
  const warn = useRef<HTMLParagraphElement>(null)
  const changed = () => {
    dirty.current = true
    host.guard('dirty')
  }
  useEffect(
    () => () => {
      request.current?.abort()
      request.current = null
      host.guard('clean')
    },
    [host],
  )
  const closeMessage = unknown
    ? 'Kết quả chưa rõ. Đóng để tải lại và đối chiếu sổ trước khi nhập thêm?'
    : 'Bỏ bản nháp đang sửa?'
  const finishClose = () => {
    host.guard('clean')
    if (unknown || stale) done('Đã yêu cầu tải lại. Hãy đối chiếu số liệu trước khi ghi thêm.')
    else close()
  }
  const cancel = async () => {
    if (busy.current) return
    if (!dirty.current) return finishClose()
    if (inlineConfirm) {
      setReview(undefined)
      setConfirmClose(true)
      return
    }
    if (await confirmDialog(closeMessage)) finishClose()
  }
  async function submit(cmd: Command, replay = false) {
    if (
      busy.current ||
      stale ||
      (!inlineConfirm &&
        !await confirmDialog(
          replay
            ? 'Gửi lại nguyên yêu cầu với cùng mã thao tác để đối chiếu?\n' + cmd.confirmation
            : cmd.confirmation,
        ))
    )
      return
    busy.current = true
    setReview(undefined)
    setConfirmClose(false)
    dirty.current = true
    host.guard('writing')
    setPending(true)
    setWarning('')
    const ctrl = new AbortController()
    request.current = ctrl
    const timer = setTimeout(() => ctrl.abort(), 45000)
    try {
      const message = await write(host, cmd, ctrl.signal)
      if (request.current === ctrl && !ctrl.signal.aborted) {
        host.guard('clean')
        done(message)
      }
    } catch (e) {
      if (request.current !== ctrl) return
      const err = failure(e)
      if (!err.status || err.status >= 500 || err.status === 408 || replay) {
        setUnknown(cmd)
        setWarning(
          'Chưa xác nhận được kết quả. Không nhập lại bằng giao dịch mới. Hãy đối chiếu trước khi tiếp tục.',
        )
      } else {
        setStale([403, 404, 409].includes(err.status))
        setWarning(err.message)
      }
      host.guard('dirty')
      warn.current?.focus()
    } finally {
      clearTimeout(timer)
      busy.current = false
      setPending(false)
    }
  }
  return (
    <Popup title={title} close={cancel}>
      <form
        onChange={changed}
        onClick={(e) => {
          if ((e.target as Element).closest('[data-draft]')) changed()
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (unknown || stale || busy.current || review || confirmClose) return
          try {
            const cmd = prepare(new FormData(e.currentTarget))
            if (inlineConfirm) {
              setWarning('')
              setReview({ cmd, replay: false })
            } else void submit(cmd)
          } catch (err) {
            setWarning(err instanceof Error ? err.message : 'Vui lòng kiểm tra dữ liệu.')
            warn.current?.focus()
          }
        }}
      >
        <fieldset className="g5-fields" disabled={pending || stale || !!unknown || !!review || confirmClose}>
          {children}
        </fieldset>
        <p ref={warn} tabIndex={-1} role="alert">
          {warning}
        </p>
        {unknown && !pending && reconcile?.(unknown)}
        {confirmClose ? (
          <section className="g5-warn" aria-label="Xác nhận đóng giao dịch">
            <p>{closeMessage}</p>
            <div className="g5-row">
              <button type="button" onClick={() => setConfirmClose(false)}>Tiếp tục nhập</button>
              <button type="button" onClick={finishClose}>{unknown || stale ? 'Đóng và tải lại' : 'Bỏ bản nháp'}</button>
            </div>
          </section>
        ) : review ? (
          <section className="g5-warn" aria-label={reviewLabels?.heading ?? "Đối chiếu giao dịch"}>
            <h3>{review.replay ? 'Đối chiếu trước khi gửi lại' : (reviewLabels?.heading ?? 'Kiểm tra trước khi ghi sổ')}</h3>
            {review.cmd.confirmation.split('\n').map((line, i) => <p key={i}>{line}</p>)}
            <div className="g5-row">
              <button type="button" onClick={() => setReview(undefined)}>Quay lại</button>
              <button type="button" disabled={pending} className="primary" onClick={() => void submit(review.cmd, review.replay)}>
                {review.replay ? 'Gửi lại đúng giao dịch' : (reviewLabels?.apply ?? 'Ghi vào sổ')}
              </button>
            </div>
          </section>
        ) : (
        <div className="g5-row">
          <button type="button" onClick={cancel} disabled={pending}>
            {unknown || stale ? 'Đóng và tải lại' : 'Hủy'}
          </button>
          {unknown ? (
            reconcile &&
            unknown.path === 'finance/payments' && (
              <button type="button" disabled={pending} onClick={() => {
                if (inlineConfirm) setReview({ cmd: unknown, replay: true })
                else void submit(unknown, true)
              }}>
                Gửi lại cùng mã
              </button>
            )
          ) : (
            <button type="submit" disabled={pending || stale} className="primary">
              {pending ? 'Đang xác nhận…' : inlineConfirm ? (reviewLabels?.start ?? 'Kiểm tra giao dịch') : 'Xác nhận'}
            </button>
          )}
        </div>
        )}
      </form>
    </Popup>
  )
}
