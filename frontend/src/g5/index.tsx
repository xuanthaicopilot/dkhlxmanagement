import { useState } from 'react'
import type { Host } from '../contract.ts'
import { FinanceDetail, FinanceList } from './Finance.tsx'
import { Contracts, Pricing } from './Pricing.tsx'
import { Attribution, Cohort, Funnel, LiveFinance, Reconciliation } from './Reports.tsx'
import { RevenueProfit } from './RevenueProfit.tsx'
import { isFinance, Session } from './ui.tsx'
import './finance.css'

const labels: Record<string, string> = {
  finance: 'Tài chính',
  'gia-doi-soat': 'Giá và đối soát',
  pricing: 'Bảng giá dịch vụ',
  reconciliation: 'Đối soát quỹ',
  attribution: 'Đối soát CTV',
  'bao-cao': 'Báo cáo theo kỳ',
  funnel: 'Báo cáo ghi danh',
  'live-finance': 'Chi phí và doanh thu LIVE',
}
export default function G5({ host, route, id }: { host: Host; route: string; id: string }) {
  const [message, set] = useState('')
  const notify = (text = '') => {
    set(text)
    window.scrollTo(0, 0)
  }
  const staff = isFinance(host) || host.role === 'Advisor' || host.role === 'Coordinator'
  if (
    !staff ||
    !host.menu.includes(route) ||
    !Object.hasOwn(labels, route) ||
    (!isFinance(host) && !['pricing', 'bao-cao'].includes(route)) ||
    (route === 'gia-doi-soat' && !host.modules.includes('Finance')) ||
    (route === 'bao-cao' && !host.modules.includes('Reporting')) ||
    (id && (route !== 'finance' || !/^\d+$/.test(id) || Number(id) < 1 || Number(id) > 2147483647))
  )
    return <p role="alert">Không tìm thấy màn hình hoặc không có quyền truy cập.</p>

  return (
    <Session.Provider value={host}>
      <div className="g5">
        <header className="g5-row">
          <h2>{route === 'finance' && id ? 'Hồ sơ tài chính' : labels[route]}</h2>
        </header>
        {message && (
          <div className="g5-message" role="status">
            {message}{' '}
            <button type="button" onClick={() => set('')}>
              Đóng
            </button>
          </div>
        )}
        {route === 'finance' &&
          (id ? <FinanceDetail id={id} notify={notify} /> : <FinanceList notify={notify} />)}
        {route === 'pricing' && <Pricing notify={notify} />}
        {route === 'gia-doi-soat' && <Contracts notify={notify} />}
        {route === 'reconciliation' && <Reconciliation />}
        {route === 'attribution' && <Attribution />}
        {route === 'bao-cao' && <Cohort notify={notify} />}
        {route === 'funnel' && <Funnel />}
        {isFinance(host) && (route === 'bao-cao' || route === 'funnel') && <RevenueProfit key={route} notify={notify} />}
        {route === 'live-finance' && <LiveFinance notify={notify} />}
      </div>
    </Session.Provider>
  )
}
