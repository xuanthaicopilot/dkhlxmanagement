import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Tabulator, FormatModule, ResizeTableModule, type ColumnDefinition } from 'tabulator-tables'
import type { Host, LeadSummary } from './contract.ts'

Tabulator.registerModule([FormatModule, ResizeTableModule])
const mobileQuery = window.matchMedia('(max-width: 760px)')
function listen(resize: () => void) {
  mobileQuery.addEventListener('change', resize)
  return () => mobileQuery.removeEventListener('change', resize)
}

const labels = {
  name: 'Khách hàng',
  status: 'Trạng thái',
  service: 'Nhu cầu',
  phone: 'Điện thoại',
  score: 'Điểm',
  followUpAt: 'Hẹn lại',
  source: 'Nguồn',
  grade: 'Phân loại',
  id: 'Mã Lead',
}
type Field = keyof typeof labels
type Layout = { order: Field[]; hidden: Field[]; compact: boolean }
const defaults: Layout = { order: Object.keys(labels) as Field[], hidden: ['grade', 'id'], compact: false }
const key = 'dkhlx.ui.leads.columns.v1'
function getLayout(): Layout {
  try {
    const parsed: Layout = JSON.parse(localStorage.getItem(key) || 'null')
    const fields = new Set(parsed.order)
    if (
      fields.size !== defaults.order.length ||
      parsed.order.length !== fields.size ||
      !defaults.order.every((field) => fields.has(field)) ||
      parsed.order[0] !== 'name'
    )
      return defaults
    return {
      order: parsed.order,
      hidden: parsed.hidden.filter((f) => f !== 'name' && fields.has(f)),
      compact: parsed.compact === true,
    }
  } catch {
    return defaults
  }
}
function Settings({ layout, set }: { layout: Layout; set: (next: Layout) => void }) {
  function move(i: number, delta: number) {
    const order = [...layout.order]
    order.splice(i + delta, 0, ...order.splice(i, 1))
    set({ ...layout, order })
  }
  return (
    <details
      className="dk-columns"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.currentTarget.open = false
          e.currentTarget.querySelector('summary')?.focus()
        }
      }}
    >
      <summary>Cột hiển thị</summary>
      <div className="dk-options">
        {layout.order.slice(1).map((field, index) => (
          <div key={field}>
            <label>
              <input
                type="checkbox"
                checked={!layout.hidden.includes(field)}
                onChange={(e) =>
                  set({
                    ...layout,
                    hidden: e.target.checked
                      ? layout.hidden.filter((x) => x !== field)
                      : [...layout.hidden, field],
                  })
                }
              />
              {labels[field]}
            </label>
            <button
              type="button"
              aria-label={`Đưa lên: ${labels[field]}`}
              disabled={!index}
              onClick={() => move(index + 1, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Đưa xuống: ${labels[field]}`}
              disabled={index === layout.order.length - 2}
              onClick={() => move(index + 1, 1)}
            >
              ↓
            </button>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => set(defaults)}>
        Khôi phục cột mặc định
      </button>
    </details>
  )
}

type Props = {
  rows: LeadSummary[]
  host: Host
  sort: string
  onSort: (sort: string) => void
  mark: (id: number, checked: boolean) => void
  selected: number[]
}
function display(row: LeadSummary, field: Field, host: Host): string {
  const value = row[field]
  if (value == null || value === '') return '—'
  if (field === 'followUpAt') return host.date(row.followUpAt)
  if (field === 'status' || field === 'grade') return host.label(String(value))
  return String(value)
}

const tones: Record<string, string> = {
  Converted: 'good',
  Consulting: 'blue',
  Quoted: 'blue',
  OnHold: 'warn',
  Lost: 'bad',
  Appointment: 'warn',
}
function statusClass(row: LeadSummary) {
  return `dk-status ${tones[row.status] || 'new'}`
}
function sortKey(field: Field, current: string) {
  if (field === 'id') return current === 'oldest' ? '' : 'oldest'
  if (field === 'followUpAt') return 'followup'
  if (field === 'name' || field === 'score') return field
  return null
}
function Desktop({ rows, host, fields, sort, onSort, mark, selected }: { fields: Field[] } & Props) {
  const ref = useRef<HTMLDivElement>(null)
  const selectedIds = useRef(selected)
  useEffect(() => {
    selectedIds.current = selected
  }, [selected])
  useEffect(() => {
    const container = ref.current
    if (!container) return
    // Tabulator defers construction by a tick. Always give an instance its own DOM node.
    const target = document.createElement('div')
    container.replaceChildren(target)
    const columns: ColumnDefinition[] = fields.map((field) => ({
      title: labels[field],
      field,
      minWidth:
        field === 'name'
          ? 184
          : field === 'followUpAt'
            ? 144
            : field === 'phone'
              ? 116
              : field === 'score'
                ? 78
                : 106,
      widthGrow: field === 'name' ? 3 : field === 'followUpAt' || field === 'status' ? 2 : 1,
      titleFormatter() {
        const value = sortKey(field, sort)
        if (value === null) return labels[field]
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent =
          labels[field] + (field === 'score' || (field === 'id' && value === 'oldest') ? ' ↓' : ' ↑')
        button.onclick = () => onSort(value)
        button.className = 'dk-sort'
        return button
      },
      formatter(cell) {
        const row = cell.getRow().getData() as LeadSummary
        // A raw string from a formatter would be treated as HTML by Tabulator.
        const node = document.createElement(field === 'name' ? 'button' : 'span')
        node.textContent = display(row, field, host)
        node.title = node.textContent
        if (node instanceof HTMLButtonElement) {
          node.type = 'button'
          node.className = 'dk-name'
          node.onclick = () => host.open(row.id)
        } else if (field === 'status') node.className = statusClass(row)
        return node
      },
    }))
    const table = new Tabulator(target, {
      columns: [
        ...columns,
        {
          title: 'Chọn',
          width: 66,
          formatter(cell) {
            const row = cell.getRow().getData() as LeadSummary
            const el = document.createElement('input')
            el.type = 'checkbox'
            el.disabled = ['Lost', 'Converted'].includes(row.status)
            el.checked = selectedIds.current.includes(row.id)
            el.setAttribute('aria-label', 'Chọn ' + row.name)
            el.onchange = () => mark(row.id, el.checked)
            return el
          },
        },
      ],
      data: rows,
      layout: 'fitColumns',
      renderVertical: 'basic',
      rowFormatter(row) {
        const element = row.getElement()
        const id = (row.getData() as LeadSummary).id
        element.dataset.id = String(id)
        element.ondblclick = (event) => {
          if (
            event.target instanceof Element &&
            !event.target.closest('button,a,input,select,textarea,label,[contenteditable]')
          )
            host.open(id)
        }
      },
    })
    let built = false,
      removed = false
    table.on('tableBuilt', () => {
      built = true
      if (removed) {
        table.destroy()
        return
      }
      const field = sort === 'followup' ? 'followUpAt' : !sort || sort === 'oldest' ? 'id' : sort
      if (fields.includes(field as Field))
        table
          .getColumn(field)
          .getElement()
          .setAttribute('aria-sort', !sort || sort === 'score' ? 'descending' : 'ascending')
    })
    return () => {
      removed = true
      if (built) table.destroy()
      target.remove()
    }
  }, [rows, host, fields, sort, onSort, mark])
  return <div className="dk-table" ref={ref} />
}

export function Grid(props: Props) {
  const { rows, host } = props
  const [layout, setLayout] = useState(getLayout)
  const fields = useMemo(() => layout.order.filter((f) => !layout.hidden.includes(f)), [layout])
  const mobile = useSyncExternalStore(listen, () => mobileQuery.matches)
  function save(next: Layout) {
    setLayout(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Per-view settings still work. */
    }
  }
  return (
    <section className={layout.compact ? 'dk-results dk-compact' : 'dk-results'}>
      <div className="dk-tools">
        <Settings layout={layout} set={save} />
        <label>
          <input
            type="checkbox"
            checked={layout.compact}
            onChange={(e) => save({ ...layout, compact: e.target.checked })}
          />
          Hiển thị gọn
        </label>
      </div>
      {mobile ? (
        <div className="dk-cards">
          {rows.map((row) => (
            <article key={row.id} data-id={row.id}>
              {!['Lost', 'Converted'].includes(row.status) && (
                <label className="g2-check">
                  <input
                    type="checkbox"
                    aria-label={'Chọn ' + row.name}
                    checked={props.selected.includes(row.id)}
                    onChange={(e) => props.mark(row.id, e.target.checked)}
                  />
                  Chọn
                </label>
              )}
              <button type="button" className="dk-name" onClick={() => host.open(row.id)}>
                {row.name}
              </button>
              <dl>
                {fields.slice(1).map((field) => (
                  <div key={field}>
                    <dt>{labels[field]}</dt>
                    <dd className={field === 'status' ? statusClass(row) : undefined}>
                      {display(row, field, host)}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      ) : (
        <Desktop {...props} fields={fields} />
      )}
    </section>
  )
}
