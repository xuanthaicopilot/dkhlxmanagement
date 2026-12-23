import { confirmDialog } from '../confirmation.ts'
import { useRef, useState, type FormEvent } from 'react'
import { Grid, Options, useAction, type Props } from './common.tsx'
type Row = {
  name: string
  phone: string
  source: string
  service: string
  area: string
  email: string
  campaign: string
  notes: string
  consent: false
}
type Preview = {
  dryRun: boolean
  valid: number
  invalid: number
  rows: { row: number; ok: boolean; message: string }[]
}
const exportsList = [
  ['/reports/leads.csv', 'Lead CSV'],
  ['/reports/enrollments.csv', 'Học viên CSV'],
  ['/finance/payments.csv', 'Giao dịch CSV'],
] as const

// Parse locally; never transmit the file or opt people into a consent flow.
export function parseRows(value: string): Row[] {
  const matrix: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  const source = value.replace(/^\uFEFF/, '')
  function push() {
    row.push(cell)
    cell = ''
    closed = false
    if (row.length > 50) throw new Error('Quá nhiều cột. Hãy kiểm tra định dạng CSV.')
  }
  function line() {
    push()
    if (row.some((x) => x.trim())) matrix.push(row)
    row = []
    if (matrix.length > 201) throw new Error('Mỗi lần nhập tối đa 200 dòng dữ liệu.')
  }
  for (let i = 0; i < source.length; ++i) {
    const c = source[i]
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') {
        quoted = false
        closed = true
      } else cell += c
    } else if (c === ',') push()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      line()
    } else if (!closed && c === '"' && !cell) quoted = true
    else if (closed || c === '"') throw new Error('CSV có dấu nháy sai vị trí.')
    else cell += c
  }
  if (quoted) throw new Error('CSV có dấu nháy chưa đóng.')
  line()
  const headers = matrix.shift()?.map((x) => x.trim()) ?? []
  if (!['name', 'phone', 'service', 'source'].every((key) => headers.includes(key)))
    throw new Error('Thiếu cột bắt buộc: name, phone, service, source.')
  if (new Set(headers).size !== headers.length) throw new Error('CSV có tiêu đề trùng nhau.')
  if (!matrix.length) throw new Error('CSV chưa có dữ liệu.')
  return matrix.map((values, n) => {
    if (values.length !== headers.length) throw new Error('Dòng dữ liệu ' + (n + 1) + ' không khớp số cột.')
    const r = (key: string) => values[headers.indexOf(key)] ?? ''
    return {
      name: r('name'),
      phone: r('phone'),
      service: r('service'),
      source: r('source'),
      email: r('email'),
      area: r('area'),
      campaign: r('campaign'),
      notes: r('notes'),
      consent: false,
    }
  })
}

export function ImportData({ host }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [reading, read] = useState(false)
  const [preview, set] = useState<{ result: Preview; rows: Row[]; source: File }>()
  const action = useAction(host)
  const frozen = action.busy || reading
  const endpoint = '/reports/import-leads'
  async function inspect() {
    action.clear()
    set(undefined)
    action.dirty(false)
    const source = file.current?.files?.[0]
    if (!source) {
      action.show('Chọn CSV trước.')
      return
    }
    if (source.size > 700000) {
      action.show('Tệp quá lớn. Chia thành tệp tối đa 700.000 byte.')
      return
    }
    read(true)
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await source.arrayBuffer())
      if (source !== file.current?.files?.[0]) return
      const rows = parseRows(value)
      await action.run<Preview>(
        endpoint,
        'POST',
        { rows, dryRun: true },
        (result) => {
          if (
            result.dryRun === true &&
            result.rows.length === rows.length &&
            result.valid + result.invalid === rows.length
          ) {
            set({ source, result, rows })
            action.dirty(!result.invalid)
          } else action.show('Không xác nhận được kết quả xem trước.')
        },
        true,
      )
    } catch (error) {
      action.show(error instanceof TypeError ? 'Hãy lưu tệp bằng UTF-8.' : (error as Error).message)
    } finally {
      read(false)
    }
  }
  async function apply() {
    if (
      !preview ||
      preview.source !== file.current?.files?.[0] ||
      preview.result.invalid ||
      preview.result.rows.some((r) => !r.ok)
    )
      return
    if (!await confirmDialog('Nhập ' + preview.rows.length + ' Lead đã kiểm tra?')) return
    void action.run<{ imported: number }>(endpoint, 'POST', { rows: preview.rows, dryRun: false }, (r) => {
      set(undefined)
      if (file.current) file.current.value = ''
      action.tell('Đã nhập ' + r.imported + ' Lead.')
    })
  }
  function download(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    const selection = exportsList.find(([key]) => key === values.get('path'))
    const reason = String(values.get('reason') ?? '').trim()
    if (!selection || !reason) {
      action.show('Cần ghi lý do xuất dữ liệu.')
      return
    }
    const form = e.currentTarget
    void action.run<Blob>(selection[0], 'POST', { reason }, (blob) => {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = selection[0].split('/').pop()!
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      action.tell('Đã gửi tệp CSV tới trình duyệt.')
      form.reset()
      action.dirty(!!preview && !preview.result.invalid)
    })
  }
  return (
    <>
      {action.feedback}
      <section>
        <h3>Nhập Lead từ CSV</h3>
        <p>
          CSV UTF-8, tối đa 200 dòng. Cần có name, phone, service, source. Có thể thêm email, area, campaign,
          notes. Không tự ghi nhận đồng ý chia sẻ.
        </p>
        <label>
          Chọn CSV
          <input
            type="file"
            ref={file}
            accept=".csv,text/csv"
            disabled={frozen}
            onChange={() => {
              set(undefined)
              action.clear()
              action.dirty(false)
            }}
          />
        </label>
        <div className="g6-bar">
          <button disabled={action.locked || reading} onClick={inspect}>
            Xem trước (không ghi)
          </button>
          <button
            className="primary"
            disabled={
              action.locked ||
              reading ||
              !preview ||
              preview.result.invalid > 0 ||
              preview.result.rows.some((r) => !r.ok)
            }
            onClick={apply}
          >
            Xác nhận nhập
          </button>
        </div>
        {preview && (
          <>
            <aside>
              {preview.result.valid} hợp lệ · {preview.result.invalid} lỗi. Chưa ghi dữ liệu.
            </aside>
            <Grid
              caption="Kết quả xem trước"
              rows={preview.result.rows}
              columns={[
                ['Dòng', (r) => r.row, (r) => r.row],
                ['Kết quả', (r) => (r.ok ? 'Hợp lệ' : 'Lỗi'), (r) => Number(r.ok)],
                ['Chi tiết', (r) => r.message],
              ]}
            />
          </>
        )}
      </section>
      <section>
        <h3>Xuất dữ liệu</h3>
        <p className="g6-muted">
          Tài khoản và lý do được ghi vào nhật ký. Bảo quản tệp theo quy định nội bộ.
        </p>
        <form onSubmit={download}>
          <fieldset disabled={frozen}>
            <div className="g6-form">
              <label>
                Loại dữ liệu
                <select required name="path">
                  <Options items={exportsList} />
                </select>
              </label>
              <label>
                Lý do xuất dữ liệu *<input name="reason" required maxLength={500} />
              </label>
              <button className="primary" disabled={action.locked}>
                Xuất CSV
              </button>
            </div>
          </fieldset>
        </form>
      </section>
    </>
  )
}
