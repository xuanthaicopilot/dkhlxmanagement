import { useState } from 'react'
import type { Host } from '../contract.ts'
import 'tabulator-tables/dist/css/tabulator.min.css'
import '../lead.css'
import { List } from '../List.tsx'
import { Detail } from '../Detail.tsx'
import { Workspace } from './Ui.tsx'
import { Tasks } from './Work.tsx'
import { Dashboard, Search, Contacts, resetSearch } from './Daily.tsx'
import { CustomerHome, CustomerDemand, CustomerPerson } from './Customers.tsx'
import { PaneContext, Panel, type Pane } from './panes.tsx'
import './work.css'
export default function G2({ host, route, id }: { host: Host; route: string; id: string }) {
  const [pane, setPane] = useState<Pane>(null)
  if (
    !host.menu.includes(route) ||
    !['dashboard', 'leads', 'tasks', 'search', 'contacts'].includes(route) ||
    (id &&
      (!['leads', 'contacts'].includes(route) || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))))
  ) {
    return (
      <p role="alert">
        Không thể mở màn hình. <button onClick={host.legacy}>Mở chế độ dự phòng</button>
      </p>
    )
  }
  resetSearch(host.userId + ':' + host.role)
  const body = pane ? (
    <Panel host={host} pane={pane} />
  ) : host.unified !== false && route === 'leads' ? (
    id ? <CustomerDemand host={host} id={Number(id)} /> : <CustomerHome route="leads" host={host} />
  ) : host.unified !== false && route === 'contacts' ? (
    id ? <CustomerPerson host={host} contactId={Number(id)} /> : <CustomerHome route="contacts" host={host} />
  ) : route === 'leads' ? (
    id ? (
      <Detail host={host} id={Number(id)} />
    ) : (
      <List host={host} />
    )
  ) : route === 'dashboard' ? (
    <Dashboard />
  ) : route === 'tasks' ? (
    <Tasks />
  ) : route === 'search' ? (
    <Search />
  ) : (
    <Contacts id={Number(id)} />
  )
  return (
    <PaneContext.Provider
      value={(next) => {
        setPane(next)
        window.scrollTo(0, 0)
      }}
    >
      <div className={route === 'leads' ? 'g2-frame' : 'g2-frame dk-leads'}>
        <Workspace host={host}>{body}</Workspace>
      </div>
    </PaneContext.Provider>
  )
}
