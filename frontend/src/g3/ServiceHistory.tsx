import type { Host } from '../contract.ts'
import { Section, Table } from './core.tsx'
import { finance, label, staff } from './data.ts'

export type StudentService = {
  enrollmentId: number
  instanceKey?: string
  isAddon?: boolean
  serviceLabel: string
  status: string
  createdAt: string
}

export function StudentServices({ host, history = [], viewing, add }: { host: Host; history?: StudentService[]; viewing?: number; add?: () => void }) {
  const open = history.filter((r) => ['Active', 'Pending'].includes(r.status)).length
  const destination = staff(host) ? 'students' : finance(host) ? 'finance' : null
  return (
    <Section title="Dịch vụ của học viên" actions={add && <button type="button" onClick={add}>+ Thêm dịch vụ</button>}>
      <p><strong>Dịch vụ trong hồ sơ đang mở:</strong> {open}</p>
      <h3>Lịch sử dịch vụ ({history.length})</h3>
      <Table
        rows={history}
        empty="Chưa ghi danh dịch vụ."
        columns={[
          ['Dịch vụ', (r) => r.serviceLabel, (r) => r.serviceLabel],
          ['Loại', (r) => r.isAddon ? 'Kèm theo' : 'Chính'],
          ['Hồ sơ', (r) => destination && r.enrollmentId !== viewing
            ? <button type="button" className="tr-link" onClick={() => host.go(destination + '/' + r.enrollmentId)}>Hồ sơ #{r.enrollmentId}</button>
            : <span>Hồ sơ #{r.enrollmentId}{r.enrollmentId === viewing && ' (đang xem)'}</span>, (r) => r.enrollmentId],
          ['Trạng thái hồ sơ', (r) => label(host, r.status), (r) => r.status],
          ['Ngày ghi danh', (r) => host.date(r.createdAt), (r) => r.createdAt],
        ]}
      />
      {history.some((r) => r.isAddon) && <small>Dịch vụ kèm theo dùng trạng thái và thỏa thuận phí của hồ sơ gốc, không tạo khoản thu riêng. Muốn ghi nhận lần sử dụng mới, hãy thêm dịch vụ trên hồ sơ khách này.</small>}
    </Section>
  )
}
