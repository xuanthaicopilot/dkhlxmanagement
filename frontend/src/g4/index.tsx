import type { Host } from '../contract.ts'
import { Shell } from './ui.tsx'
import { Automation, Bind, Inbox, Queue, ThreadView } from './Inbox.tsx'
import { PerformanceReport, CareReport } from './Reports.tsx'
import { Live } from './Live.tsx'
import { Session } from './Session.tsx'
import { Intelligence } from './Scoring.tsx'
import './style.css'

const titles: Record<string, string> = {
  live: 'TikTok LIVE',
  inbox: 'Hộp thư',
  automation: 'Tự động hóa',
  'live-performance': 'Hiệu quả LIVE',
  conversion: 'LIVE · Báo cáo chăm sóc',
}
const staff = (host: Host) => host.role === 'Admin' || host.role === 'Advisor'
export default function G4({ host, route, id }: { host: Host; route: string; id: string }) {
  if (
    !(host.role === 'Admin' || (route === 'inbox' && staff(host))) ||
    !Object.hasOwn(titles, route) ||
    (id && (route !== 'live' || !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0))
  )
    return <p role="alert">Không thể mở màn hình này.</p>
  return (
    <Shell.Provider value={host}>
      <div className="lc">
        <div className="lc-row lc-head">
          <h2>{titles[route]}</h2>
          <button onClick={host.legacy}>Về giao diện cũ</button>
        </div>
        {route === 'inbox' ? (
          <Inbox />
        ) : route === 'automation' ? (
          <Automation />
        ) : route === 'conversion' ? (
          <CareReport />
        ) : route === 'live-performance' ? (
          <PerformanceReport />
        ) : id ? (
          <Session id={Number(id)} />
        ) : (
          <Live />
        )}
      </div>
    </Shell.Provider>
  )
}
export function G4Desk({
  host,
  view,
  leadId,
  threadId,
  onBack,
  onTask,
}: {
  host: Host
  view: 'intelligence' | 'queue' | 'bind' | 'messages'
  leadId?: number
  threadId?: number
  onTask?: (id: number) => void
  onBack: () => void
}) {
  if (!staff(host)) return <p role="alert">Không có quyền truy cập.</p>
  return (
    <Shell.Provider value={host}>
      <div className="lc">
        <div className="lc-row">
          <button onClick={onBack}>Về Lead</button>
        </div>
        {view === 'intelligence' && host.me.leadScoringEnabled === true ? (
          <Intelligence leadId={leadId} />
        ) : view === 'queue' && host.me.careCopilotEnabled === true ? (
          <Queue leadId={leadId} onTask={onTask} />
        ) : view === 'bind' && host.role === 'Admin' ? (
          <Bind leadId={leadId} done={onBack} />
        ) : view === 'messages' && threadId ? (
          <ThreadView threadId={threadId} leadId={leadId} back={onBack} />
        ) : (
          <p role="alert">Không thể mở màn hình này.</p>
        )}
      </div>
    </Shell.Provider>
  )
}
