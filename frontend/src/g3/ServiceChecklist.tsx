import { useState } from 'react'
import type { Host } from '../contract.ts'
import { Editor, Section, State, memo, required } from './core.tsx'
import { InputError, useData, type Page } from './data.ts'

type Service = { code: string; name: string; legacyCode: string; active: boolean }
type Item = { code: string; title: string; required: boolean }
type Checklist = { id: number; revision: number; effectiveAt: string; appliesForNew: boolean; items: Item[] }

export function ServiceChecklist({ host, back }: { host: Host; back: () => void }) {
  const [service,set] = useState('')
  const [editing,edit] = useState(false)
  const catalog = useData<Service[]>(host, '/v3/services')
  const revisions = useData<Page<Checklist>>(host, service ? '/v3/document-templates?size=5&service=' + encodeURIComponent(service) : null)
  const last = revisions.data?.rows[0]
  const now = Date.now()
  const current = revisions.data?.rows.find(r => r.appliesForNew && Date.parse(r.effectiveAt) <= now)
  const scheduled = !!last && Date.parse(last.effectiveAt) > now
  if (editing && service && revisions.data) return <Editor
    key={service + (last?.revision ?? 0)}
    host={host}
    title="Công bố phiên bản checklist mới"
    hint="Chỉ áp dụng cho lần ghi danh mới; không sửa giấy tờ của hồ sơ đã tạo."
    fields={[
      required('policyRef','Mã quy định nội bộ','DKHLX:CHECKLIST',120),
      memo('items','Mỗi dòng: mã | tên giấy tờ | bắt buộc hoặc tùy chọn',
        last?.items.map(x => x.code + ' | ' + x.title + ' | ' + (x.required ? 'bắt buộc' : 'tùy chọn')).join('\n'),8000,true),
    ]}
    submit={(v) => {
      const items = (v.items ?? '').split(/\r?\n/).filter(x => x.trim()).map((x) => {
        const [code,title,flag,...rest] = x.split('|').map(p => p.trim())
        if (!code || !title || rest.length || (flag !== 'bắt buộc' && flag !== 'tùy chọn'))
          throw new InputError('Mỗi dòng phải có: mã | tên giấy tờ | bắt buộc hoặc tùy chọn.')
        return { code, title, required: flag === 'bắt buộc' }
      })
      return {method:'POST',path:'/v3/document-templates',body:{serviceCode:service,policyRef:v.policyRef,
        effectiveAt:new Date().toISOString(),expectedRevision:last?.revision ?? 0,items},
        confirm:'Công bố checklist cho hồ sơ mới?'}
    }}
    onCancel={() => edit(false)}
    onSaved={() => { edit(false); revisions.reload() }}
  />
  return <Section title="Checklist giấy tờ theo dịch vụ" actions={<button onClick={back}>Mẫu lộ trình</button>}>
    {!catalog.data ? <State error={catalog.error} reload={catalog.reload} /> : <label>
      Dịch vụ <select value={service} onChange={e => set(e.target.value)}>
        <option value="">Chọn dịch vụ</option>
        {catalog.data.filter(s => s.active).map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
      </select>
    </label>}
    {!!service && (!revisions.data ? <State error={revisions.error} reload={revisions.reload} /> : <>
      {current ? <><p>Phiên bản đã tới ngày hiệu lực: {current.revision}</p><ul>
        {current.items.map(x => <li key={x.code}>{x.title} · {x.required ? 'Bắt buộc' : 'Tùy chọn'}</li>)}
      </ul></> : <p>Chưa có phiên bản đã tới ngày hiệu lực; hệ thống tiếp tục dùng quy tắc checklist sẵn có.</p>}
      {scheduled ? <p>Phiên bản {last?.revision} đang chờ đến ngày hiệu lực.</p>
        : <button onClick={() => edit(true)}>Tạo phiên bản checklist</button>}
    </>)}
  </Section>
}
