import { useCallback, useEffect, useState } from 'react'
import { Board, Tools, LeadButtons } from './g2/LeadTools.tsx'
import {
  client,
  failure,
  sortOptions,
  type Host,
  type Page,
  type Query,
  type RequestError,
} from './contract.ts'
import { Grid } from './Grid.tsx'

const boardPreference = new WeakMap<Host, boolean>()
export function List({ host }: { host: Host }) {
  const [board, toggle] = useState(boardPreference.get(host) ?? false)
  const [selected, select] = useState<number[]>([])
  const mark = useCallback(
    (id: number, checked: boolean) =>
      select((old) => (checked ? [...new Set([...old, id])] : old.filter((n) => n !== id))),
    [],
  )
  const [query, setQuery] = useState(host.query)
  const [draft, setDraft] = useState(query.q)
  const [result, setResult] = useState<Page | RequestError | null>(null)
  const apply = useCallback(
    (next: Query) => {
      setResult(null)
      select([])
      setQuery(next)
      host.query = next
      host.remember(next)
    },
    [host],
  )
  const filter = useCallback(
    (key: string, value: string) => {
      const filters = { ...query.filters }
      if (value) filters[key] = value
      else delete filters[key]
      apply({ ...query, filters, page: 1 })
    },
    [query, apply],
  )
  const onSort = useCallback((sort: string) => filter('sort', sort), [filter])
  useEffect(() => {
    const controller = new AbortController()
    client(host, controller.signal)
      .page(query)
      .then((page) => {
        if (controller.signal.aborted) return
        if (!page.rows.length && page.page > 1) {
          apply({ ...query, page: Math.max(1, Math.ceil(page.total / page.size)) })
        } else setResult(page)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setResult(failure(err))
      })
    return () => controller.abort()
  }, [query, host, apply])
  const current = result && !(result instanceof Error) ? result : null
  const sort = query.filters.sort ?? ''
  const more = Object.entries(query.filters).filter(
    ([k, v]) => v && !['sort', 'service', 'phone'].includes(k),
  ).length
  return (
    <>
      <header className="dk-head">
        <div>
          <h2>{host.unified === false ? 'Khách hàng tiềm năng' : 'Bảng chăm sóc'} {current && <small>{current.total.toLocaleString('vi-VN')} {host.unified !== false && 'nhu cầu'}</small>}</h2>
          <p>Chọn tên để xem hồ sơ và ghi chú.</p>
        </div>
        <LeadButtons />
      </header>
      <form
        className="dk-filters"
        onSubmit={(e) => {
          e.preventDefault()
          apply({ ...query, q: draft.trim(), page: 1 })
        }}
      >
        <div className="dk-search">
          <label htmlFor="dk-search-lead">Tìm Lead</label>
          <span>
            <input
              id="dk-search-lead"
              type="search"
              placeholder="Tên, SĐT hoặc dịch vụ"
              maxLength={200}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="primary">
              Tìm
            </button>
          </span>
        </div>
        <label>
          Trạng thái
          <select value={query.status} onChange={(e) => apply({ ...query, status: e.target.value, page: 1 })}>
            <option value="">Tất cả</option>
            {host.unified !== false && <option value="Caring">Đang chăm</option>}
            {host.states.map((s) => (
              <option key={s} value={s}>
                {host.label(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nhu cầu
          <select value={query.filters.service ?? ''} onChange={(e) => filter('service', e.target.value)}>
            <option value="">Tất cả</option>
            {host.services.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Điện thoại
          <select value={query.filters.phone ?? ''} onChange={(e) => filter('phone', e.target.value)}>
            <option value="">Tất cả</option>
            <option value="yes">Có số</option>
            <option value="no">Chưa có số</option>
            <option value="review">Cần xác minh</option>
          </select>
        </label>
        <label>
          Sắp xếp toàn bộ
          <select value={sort} onChange={(e) => onSort(e.target.value)}>
            {Object.entries(sortOptions).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </form>
      <Tools
        board={board}
        toggle={() => {
          boardPreference.set(host, !board)
          toggle(!board)
          select([])
        }}
        query={query}
        apply={apply}
        selected={(current?.rows || []).filter((r) => selected.includes(r.id))}
      />
      {(query.q || query.status || Object.keys(query.filters).length > 0 || draft) && (
        <div className="dk-bar">
          <span>
            {query.q ? `Tìm: ${query.q}` : ''}
            {more ? ` · ${more} điều kiện nâng cao từ màn trước` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              setDraft('')
              apply({ q: '', status: '', filters: {}, page: 1 })
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
      )}
      {result === null && <p role="status">Đang tải danh sách…</p>}
      {result instanceof Error && (
        <p role="alert">
          {result.message}{' '}
          <button type="button" onClick={() => apply({ ...query })}>
            Tải lại
          </button>
        </p>
      )}
      {current && !current.rows.length && <p className="dk-empty">Chưa có Lead phù hợp.</p>}
      {current && current.rows.length > 0 && (
        <>
          {board ? (
            <><p className="dk-hint">Kanban: số thẻ trang hiện tại / tổng nhu cầu theo trạng thái trên toàn bộ bộ lọc. Dùng phân trang để xem các thẻ còn lại.</p><Board data={current} status={query.status} /></>
          ) : (
            <Grid
              rows={current.rows}
              host={host}
              sort={sort}
              onSort={onSort}
              mark={mark}
              selected={selected}
            />
          )}
          <nav aria-label="Phân trang Lead" className="dk-pages">
            <button
              type="button"
              disabled={current.page <= 1}
              onClick={() => apply({ ...query, page: current.page - 1 })}
            >
              Trước
            </button>
            <span>
              Trang {current.page} / {Math.ceil(current.total / current.size)}
            </span>
            <button
              type="button"
              disabled={current.page * current.size >= current.total}
              onClick={() => apply({ ...query, page: current.page + 1 })}
            >
              Sau
            </button>
          </nav>
        </>
      )}
    </>
  )
}
