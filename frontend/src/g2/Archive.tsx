import { Form, Read, Rows, note, useWork } from './Ui.tsx'
import { call } from './api.ts'

type Scope = 'Lead' | 'Enrollment' | 'Activity'
type Row = { scope: Scope; id: number; name: string; version: string; archivedAt: string }
const labels: Record<Scope, string> = { Lead: 'Lead', Enrollment: 'Ghi danh', Activity: 'Công việc' }

export function ArchiveAction({ scope, id, version, name, restore = false }: {
  scope: Scope; id: number; version: string; name: string; restore?: boolean
}) {
  const { host, saved } = useWork()
  return (
    <Form
      title={restore ? 'Khôi phục bản ghi' : 'Đưa vào thùng rác'}
      label={restore ? 'Khôi phục' : 'Xóa (có thể khôi phục)'}
      fields={[note('reason', 'Lý do', true, '', 300)]}
      submit={async (v, s) => {
        await call(host, s, '/record-archive/' + scope + '/' + id + (restore ? '/restore' : ''), 'POST', {
          version, reason: v.reason,
        })
        saved(restore ? 'Đã khôi phục bản ghi.' : 'Đã đưa bản ghi vào thùng rác.')
        if (!restore && scope === 'Lead') host.list()
      }}
    >
      <p>{labels[scope]} #{id} · {name}</p>
      <p>{restore ? 'Bản ghi sẽ hiện lại trong phạm vi quyền ban đầu.' : 'Bản ghi bị ẩn khỏi danh sách. Quản trị có thể khôi phục.'}</p>
    </Form>
  )
}

export function ArchiveList() {
  const { open, host } = useWork()
  return (
    <Read<Row[]> path="/record-archive">
      {(rows) => (
        <>
          <h2>Thùng rác</h2>
          <p>100 lần xóa gần nhất chưa khôi phục. Sổ giao dịch không nằm trong thùng rác.</p>
          <Rows rows={rows.map((r) => ({ ...r, id: labels[r.scope] + ' #' + r.id, recordId: r.id }))} cols={{
            'Bản ghi': (r) => r.id,
            'Tên': (r) => r.name,
            'Đã xóa lúc': (r) => host.date(r.archivedAt),
            'Thao tác': (r) => <button onClick={() => open(<ArchiveAction {...r} id={r.recordId} restore />)}>Khôi phục</button>,
          }} />
        </>
      )}
    </Read>
  )
}
