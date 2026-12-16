import { useState } from 'react'
import { call, encoded } from './api.ts'
import { Form, Read, Rows, choice, note, field, useWork } from './Ui.tsx'
const prefix = '/admin/legal-kb'
const reason = note('reason', 'Lý do / căn cứ cho thao tác', true, '', 2000)
type Item = {
  title: string
  slug: string
  version: number
  state: string
  verdict: string
  priorStatus: string
}
type Log = { version: number; action: string; phase: string; reason: string; actor: string; atUtc: string }
type Claim = {
  text: string
  question: string
  sourceId: string
  provision: string
  quote: string
  service: string
  region: string
}
type Detail = Item & {
  verificationStatus: string
  publicationStatus: string
  body: string
  claims: Claim[]
  raw: unknown
  versions: Item[]
  attestations: Log[]
  history: Log[]
}
type Source = {
  id: string
  documentNumber: string
  title: string
  status: string
  url: string
  effectiveFrom: string
  effectiveTo?: string
  body: string
}
function Evidence({ data }: { data: unknown }) {
  return <pre className="g2-pre">{JSON.stringify(data, null, 2)}</pre>
}
function Registry() {
  const keys: Record<string, string> = {
    manifest: 'Thống kê và dấu vết nhập',
    watchlist: 'Dự thảo / lộ trình',
    corrections: 'Đính chính',
    sourceUpdates: 'Nguồn cần cập nhật',
  }
  return (
    <Read<Record<string, unknown>> path={prefix + '/registry-notes'}>
      {(d) => (
        <>
          <h3>Sổ theo dõi và đính chính</h3>
          <p>Dự thảo và các lưu ý chỉ dùng để rà soát, không phải nguồn trả lời khách.</p>
          {Object.entries(keys).map(([k, t]) => (
            <details key={k}>
              <summary>{t}</summary>
              <Evidence data={d[k]} />
            </details>
          ))}
        </>
      )}
    </Read>
  )
}
function Sources() {
  const { host, saved, open } = useWork()
  const path = prefix + '/sources'
  function edit(x?: Source) {
    open(
      <Form
        title="Ghi nhận nguồn pháp lý"
        fields={[
          field('id', 'Mã nguồn', { required: true, value: x?.id }),
          field('documentNumber', 'Số văn bản', { required: true, value: x?.documentNumber }),
          field('title', 'Tên nguồn', { required: true, value: x?.title }),
          field('url', 'URL chính thức', { required: true, type: 'url', value: x?.url }),
          choice(
            'status',
            'Trạng thái nguồn',
            [
              ['Unverified', 'Chưa xác minh'],
              ['VerifiedEffective', 'Đã xác minh, còn hiệu lực'],
              ['Expired', 'Hết hiệu lực'],
              ['Withdrawn', 'Thu hồi'],
              ['PartiallyEffective', 'Hiệu lực một phần'],
              ['Draft', 'Dự thảo'],
            ],
            x?.status || 'Unverified',
          ),
          field('effectiveFrom', 'Hiệu lực từ', { required: true, type: 'date', value: x?.effectiveFrom }),
          field('effectiveTo', 'Hết hiệu lực', { type: 'date', value: x?.effectiveTo }),
          note('body', 'Nội dung nguồn / bằng chứng', true, x?.body, 100000),
          reason,
        ]}
        submit={async (v, s) => {
          await call(host, s, path, 'POST', { ...v, effectiveTo: v.effectiveTo || null })
          saved('Đã ghi nhận nguồn.')
        }}
        confirmText="Cập nhật nguồn có thể tạm dừng bài liên quan. Xác nhận?"
      />,
    )
  }
  return (
    <Read<{ sources: Source[] }> path={path}>
      {(d) => (
        <>
          <h3>Đăng ký nguồn pháp lý</h3>
          <div>
            <button onClick={() => edit()}>Thêm nguồn</button>
          </div>
          <Rows
            rows={d.sources}
            open={edit}
            cols={{
              Mã: (r) => r.id,
              'Văn bản': (r) => r.documentNumber,
              Tên: (r) => r.title,
              'Hiệu lực': (r) => r.status,
              URL: (r) => r.url,
              'Cập nhật': (r) => <button onClick={() => edit(r)}>Mở nguồn</button>,
            }}
          />
        </>
      )}
    </Read>
  )
}
function ItemDetail({ slug }: { slug: string }) {
  const { host, saved, open } = useWork()
  const path = prefix + '/items/' + encoded(slug)
  const next: Record<string, string> = {
    Review: 'verify',
    Verified: 'approve',
    Approved: 'publish',
    Published: 'unpublish',
  }
  const titles: Record<string, string> = {
    verify: 'Xác minh khẳng định',
    approve: 'Phê duyệt',
    publish: 'Xuất bản cho trợ lý',
    unpublish: 'Ngừng xuất bản',
  }
  function change(version: number, action: string) {
    const title = titles[action]!
    open(
      <Form
        title={title}
        label={title}
        fields={[reason]}
        submit={async (v, s) => {
          await call(host, s, path + '/' + action, 'POST', { ...v, version })
          saved('Đã xử lý ' + slug + ' v' + version + '.')
        }}
      >
        <p>
          {slug} · v{version} · Có ghi nhật ký nội bộ.
        </p>
      </Form>,
    )
  }
  return (
    <Read<Detail> path={path}>
      {(d) => (
        <>
          <h3>
            {d.title || slug} · v{d.version}
          </h3>
          <p>
            {d.state} · {d.verificationStatus} · {d.publicationStatus} · {d.verdict} · {d.priorStatus}
          </p>
          <p className="dk-notes">{d.body}</p>
          <Rows
            rows={d.claims || []}
            cols={{
              'Khẳng định': (r) => r.text,
              'Câu hỏi': (r) => r.question,
              'Mã nguồn': (r) => r.sourceId,
              'Điều khoản': (r) => r.provision,
              'Trích dẫn': (r) => r.quote,
              'Dịch vụ': (r) => r.service,
              'Khu vực': (r) => r.region,
            }}
          />
          <div className="g2-row">
            <button
              onClick={() =>
                open(
                  <Form
                    title="Tạo phiên bản rà soát"
                    fields={[
                      field('title', 'Tiêu đề', { value: d.title, required: true, wide: true }),
                      note('body', 'Nội dung nội bộ', true, d.body, 50000),
                      note(
                        'claims',
                        'Các khẳng định và bằng chứng (JSON)',
                        true,
                        JSON.stringify(d.claims || [], null, 2),
                        65000,
                      ),
                      reason,
                    ]}
                    submit={async (v, s) => {
                      let claims: unknown
                      try {
                        claims = JSON.parse(v.claims!)
                      } catch {
                        throw Error('Kiểm tra cú pháp JSON.')
                      }
                      if (!Array.isArray(claims)) throw Error('Cần danh sách khẳng định JSON.')
                      await call(host, s, path + '/review', 'POST', { ...v, claims, version: d.version })
                      saved('Đã tạo phiên bản rà soát.')
                    }}
                  >
                    <p>
                      Mỗi khẳng định cần id, text, question, sourceId, provision, quote, service, region,
                      effectiveFrom (YYYY-MM-DD). effectiveTo là ngày kết thúc không bao gồm. Giữ nguyên điều
                      kiện và ngoại lệ. Hai quản trị viên khác nhau phải xác minh và phê duyệt.
                    </p>
                  </Form>,
                )
              }
            >
              Sửa thành phiên bản mới
            </button>
            {next[d.state] && (
              <button onClick={() => change(d.version, next[d.state]!)}>{titles[next[d.state]!]}</button>
            )}
          </div>
          <details>
            <summary>Dữ liệu nhập ban đầu (chỉ đọc)</summary>
            <Evidence data={d.raw} />
          </details>
          <Rows
            rows={d.versions}
            cols={{
              'Phiên bản': (r) => r.version,
              'Trạng thái': (r) => r.state,
              'Xử lý': (r) =>
                r.state === 'Published' && r.version !== d.version ? (
                  <button onClick={() => change(r.version, 'unpublish')}>Ngừng xuất bản v{r.version}</button>
                ) : null,
            }}
          />
          <h3>Xác nhận độc lập</h3>
          <Rows
            rows={d.attestations}
            cols={{
              'Phiên bản': (r) => r.version,
              Bước: (r) => r.phase,
              'Người xác nhận': (r) => r.actor,
              'Thời điểm': (r) => host.date(r.atUtc),
            }}
          />
          <h3>Nhật ký thao tác</h3>
          <Rows
            rows={d.history}
            cols={{
              'Phiên bản': (r) => r.version,
              'Thao tác': (r) => r.action,
              'Người thực hiện': (r) => r.actor,
              'Lý do': (r) => r.reason,
              'Thời điểm': (r) => host.date(r.atUtc),
            }}
          />
        </>
      )}
    </Read>
  )
}
function Import() {
  const { host, open, saved } = useWork()
  const [file, choose] = useState<File>()
  function inspect() {
    if (!file) return
    open(
      <Form
        title="Kiểm tra trước khi nhập"
        fields={[]}
        label="Kiểm tra JSON"
        readOnly
        submit={async (_, s) => {
          if (file.size > 20 * 1024 * 1024) throw Error('Gói JSON tối đa 20 MiB.')
          let batch: unknown
          try {
            batch = JSON.parse(await file.text())
          } catch {
            throw Error('Không đọc được JSON.')
          }
          const report = await call(host, s, prefix + '/import?dryRun=true', 'POST', batch)
          open(
            <Form
              key="apply"
              title="Báo cáo kiểm tra trước khi nhập"
              label="Xác nhận nhập nội bộ"
              fields={[]}
              confirmText="Nhập gói đã kiểm tra vào kho nội bộ?"
              submit={async (_, signal) => {
                const result = await call(host, signal, prefix + '/import?dryRun=false', 'POST', batch)
                open(
                  <>
                    <h2 id="g2-title">Kết quả nhập nội bộ</h2>
                    <Evidence data={result} />
                    <button onClick={() => saved('Đã xử lý gói nội bộ.')}>Về kho</button>
                  </>,
                )
              }}
            >
              <Evidence data={report} />
            </Form>,
          )
        }}
      >
        <p>{file.name}</p>
      </Form>,
    )
  }
  return (
    <div className="g2-row">
      <label>
        Gói JSON nội bộ
        <input type="file" accept=".json,application/json" onChange={(e) => choose(e.target.files?.[0])} />
      </label>
      <button disabled={!file} onClick={inspect}>
        Kiểm tra trước khi nhập
      </button>
    </div>
  )
}
export default function Knowledge({ onBack }: { onBack: () => void }) {
  const { host } = useWork()
  const [key, set] = useState('list')
  const [slug, pick] = useState('')
  const [filter, select] = useState('')
  if (host.role !== 'Admin' || host.me.legalKbEnabled !== true) return null
  const detail = (x: Item) => {
    pick(x.slug)
    set('article')
  }
  return (
    <>
      <header className="dk-head">
        <h2>Kho tri thức GPLX</h2>
        <button onClick={onBack}>Về danh sách Lead</button>
      </header>
      <div className="g2-row">
        <button onClick={() => set('list')}>Về kho</button>
        <button onClick={() => set('sources')}>Đăng ký nguồn</button>
        <button onClick={() => set('registry')}>Sổ theo dõi và đính chính</button>
      </div>
      {key === 'sources' ? (
        <Sources />
      ) : key === 'registry' ? (
        <Registry />
      ) : key === 'article' ? (
        <ItemDetail slug={slug} />
      ) : (
        <Read<{ items: Item[] }>
          path={prefix + '/items'}
          onError={(err) =>
            err.status === 503 ? (
              <p>
                Kho chưa sẵn sàng. Cần quản trị viên kiểm tra hạ tầng trước khi khởi tạo, không tự thay đổi cơ
                sở dữ liệu.
              </p>
            ) : null
          }
        >
          {(d) => {
            const rows = d.items.filter(
              (r) => !filter || [r.state, r.verdict].some((value) => value?.toLowerCase() === filter),
            )
            return (
              <>
                <p>Nhập vào kho nội bộ không đồng nghĩa với xác minh, duyệt hoặc xuất bản.</p>
                <Import />
                <div className="g2-row">
                  {Object.entries({
                    '': 'Tất cả',
                    review: 'Cần rà soát',
                    quarantine: 'Cách ly',
                    khong_kiem_chung_duoc: 'Chưa kiểm chứng được',
                    published: 'Đã xuất bản',
                  }).map(([k, v]) => (
                    <button key={k} aria-pressed={filter === k} onClick={() => select(k)}>
                      {v}
                    </button>
                  ))}
                </div>
                <p>
                  {rows.length} / {d.items.length} mục
                </p>
                <Rows
                  rows={rows}
                  open={detail}
                  cols={{
                    Mục: (r) => <button onClick={() => detail(r)}>{r.title || r.slug}</button>,
                    'Phiên bản': (r) => r.version,
                    'Trạng thái': (r) => r.state,
                    'Kết quả rà soát': (r) => r.verdict,
                    'Phân loại nhập': (r) => r.priorStatus,
                  }}
                />
              </>
            )
          }}
        </Read>
      )}
    </>
  )
}
