import { createContext, useContext, lazy, Suspense } from 'react'
import type { Host } from '../contract.ts'
import { useWork } from './Ui.tsx'
import { NewTask } from './Work.tsx'
type Desk = 'intelligence' | 'queue' | 'bind' | 'messages'
type View = { view: Desk | 'kb' | 'enroll'; leadId?: number; threadId?: number; contactId?: number }
export type Pane = View | null
export const PaneContext = createContext<(x: Pane) => void>(() => {})
export const usePane = () => useContext(PaneContext)
const Enroll = lazy(async () => {
  const m = await import('../g3/EnrollmentForm.tsx')
  return { default: m.EnrollmentForm }
})
const KB = lazy(() => import('./Knowledge.tsx'))
const G4 = lazy(async () => ({ default: (await import('../g4/index.tsx')).G4Desk }))
export function Panel({ host, pane }: { host: Host; pane: View }) {
  const show = usePane()
  const { open } = useWork()
  const back = () => {
    host.guard('clean')
    show(null)
  }
  return (
    <Suspense fallback={<p role="status">Đang mở…</p>}>
      {pane.view === 'enroll' ? (
        <Enroll host={host} leadId={pane.leadId} contactId={pane.contactId} onCancel={back} />
      ) : pane.view === 'kb' ? (
        <KB onBack={back} />
      ) : (
        <G4
          host={host}
          view={pane.view}
          leadId={pane.leadId}
          threadId={pane.threadId}
          onBack={back}
          onTask={(id: number) => open(<NewTask link={{ scope: 'Lead', id }} />)}
        />
      )}
    </Suspense>
  )
}
