import { type Props } from './common.tsx'
import { Portal, CheckIn } from './Portal.tsx'
import { Guide, Reports } from './Support.tsx'
import { Accounts, Integrations } from './Accounts.tsx'
import { ImportData } from './ImportData.tsx'
import { Reminders, Audit, Backups } from './Operations.tsx'
import './g6.css'

const screens = {
  portal: ['Cổng thông tin', Portal],
  'check-in': ['Điểm danh buổi học', CheckIn],
  users: ['Quản lý tài khoản', Accounts],
  import: ['Nhập và xuất dữ liệu', ImportData],
  integrations: ['Ứng dụng tích hợp', Integrations],
  'office-automation': ['Nhắc việc vận hành', Reminders],
  audit: ['Nhật ký thao tác', Audit],
  backups: ['Sao lưu SQLite', Backups],
  guide: ['Hướng dẫn sử dụng', Guide],
  'bug-reports': ['Nhật ký báo lỗi', Reports],
} as const

export default function G6(props: Props) {
  const { host, route, id } = props
  const ok =
    route === 'check-in'
      ? host.role === 'Student' && /^[A-Za-z0-9_-]{30,512}$/.test(id)
      : host.menu.includes(route) &&
        (!id || ((route === 'portal' || route === 'bug-reports') && /^[1-9]\d{0,9}$/.test(id))) &&
        (route === 'portal'
          ? ['Student', 'Partner'].includes(host.role)
          : ['guide', 'bug-reports'].includes(route) || host.role === 'Admin')
  if (!Object.hasOwn(screens, route) || !ok)
    return <p role="alert">Không tìm thấy chức năng hoặc bạn chưa được cấp quyền.</p>
  const [title, Screen] = screens[route as keyof typeof screens]
  return (
    <section className="g6" aria-label={title}>
      <header className="g6-head">
        <h2>{title}</h2>
        <button type="button" onClick={host.legacy}>
          Về giao diện cũ
        </button>
      </header>
      <Screen {...props} />
    </section>
  )
}
