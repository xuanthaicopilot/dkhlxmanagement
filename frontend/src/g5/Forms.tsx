import { useState } from 'react'
import { Amount, Editor, useHost, useRead, type Actions } from './ui.tsx'
import {
  asMoney as vnd,
  bases,
  buildPayment,
  funds,
  getString,
  kinds,
  methods,
  quote,
  schedule,
  sumLedger,
  vnTime,
  type Account,
  type Exam,
} from './model.ts'

type AccountEditor = Actions & { x: Account }
type Operation = ReturnType<typeof buildPayment>

function CheckLedger({ cmd }: { cmd: Operation }) {
  const { value, fallback, reload } = useRead<Account>('finance/' + cmd.enrollmentId)
  const found = value?.payments.filter((p) => p.reference === cmd.reference)
  return (
    <div className="g5-warn">
      <p>
        Mã thao tác: {cmd.operationId}. Chứng từ: {cmd.reference} · {vnd(cmd.amount)}.
      </p>
      {!found ? (
        fallback
      ) : found.length ? (
        <ul>
          {found.map((p) => (
            <li key={p.id}>
              Cùng chứng từ: #{p.id} · {kinds[p.kind]} · {vnd(p.amount)}
            </li>
          ))}
        </ul>
      ) : (
        <p>Chưa thấy mã chứng từ trong sổ vừa tải.</p>
      )}
      <p>Mã chứng từ không phải mã thao tác. Không kết luận trùng chỉ dựa vào tham chiếu.</p>
      <button type="button" onClick={reload}>
        Đọc lại sổ
      </button>
    </div>
  )
}

export function Payment({ x, exam, ...events }: AccountEditor & { exam?: Exam }) {
  const host = useHost()
  const [operationId] = useState(() => crypto.randomUUID())
  const allowed = Array.isArray(host.meta.paymentKinds)
    ? host.meta.paymentKinds.filter(
        (v): v is string =>
          typeof v === 'string' &&
          Object.hasOwn(kinds, v) &&
          v.startsWith('Exam') === !!exam &&
          (x.partnerId != null || !v.startsWith('Referral')) &&
          (x.status !== 'Cancelled' || v.endsWith('Refund')),
      )
    : []
  const [kind, setKind] = useState(allowed[0] ?? '')
  const partner = !!x.partnerId && kind.startsWith('Tuition')
  const remaining = Math.max(0, x.adjustedTotal - sumLedger(x.payments, 'Tuition'))
  const fullTuition = kind === 'TuitionReceipt' && !x.allowsInstallments
  const fullMessage = 'Dịch vụ này không chia đợt. Cần ghi nhận toàn bộ học phí còn lại: ' + vnd(remaining) + '.'
  return (
    <Editor
      {...events}
      title={exam ? 'Phí thi lại · Lượt ' + exam.attemptNo : 'Ghi nhận giao dịch'}
      inlineConfirm
      prepare={(data) => {
        const p = buildPayment(data, x.id, exam?.id ?? null, operationId)
        if (!allowed.includes(p.kind) || !['Cash', 'Bank'].includes(p.method))
          throw new Error('Kiểm tra loại và phương thức giao dịch.')
        if (p.kind === 'TuitionReceipt' && !x.allowsInstallments && p.amount !== remaining)
          throw new Error(fullMessage)
        const existing = x.payments.some((row) => row.reference === p.reference)
        const recipient = p.recipient === 'Partner' ? x.partner : 'DKHLX'
        const confirm = [
          existing ? 'CẢNH BÁO: mã chứng từ này đã có trong sổ. Hãy đối chiếu để tránh ghi hai lần.' : '',
          '#' + x.id + ' · ' + x.name,
          kinds[p.kind] + ' ' + vnd(p.amount) + (exam ? ' · Lượt ' + exam.attemptNo : ''),
          recipient + ' · ' + methods[p.method] + ' · ' + host.date(p.paidAt),
          'Chứng từ: ' + p.reference,
          'Xác nhận ghi vào sổ? Không thể sửa hoặc xóa giao dịch đã ghi.',
        ]
          .filter(Boolean)
          .join('\n')
        return { path: 'finance/payments', method: 'POST', payload: p, confirmation: confirm }
      }}
      reconcile={(cmd) => <CheckLedger cmd={cmd.payload as Operation} />}
    >
      <p>
        HV #{x.id} · {x.name}. Chỉ ghi sổ theo chứng từ, không chuyển tiền.
      </p>
      <label>
        Loại
        <select name="kind" required value={kind} onChange={(e) => setKind(e.target.value)}>
          {allowed.map((k) => (
            <option key={k} value={k}>
              {kinds[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Bên nhận
        <select name="recipient" key={String(partner)} required>
          <option value="DKHLX">DKHLX</option>
          {partner && <option value="Partner">Đối tác · {x.partner}</option>}
        </select>
      </label>
      <label>
        Phương thức
        <select name="method" required defaultValue="">
          <option value="">Chọn phương thức</option>
          <option value="Cash">Tiền mặt</option>
          <option value="Bank">Ngân hàng</option>
        </select>
      </label>
      {fullTuition && <p className="g5-warn">{fullMessage}</p>}
      <Amount key={kind} name="amount" label="Số tiền" min={1} value={fullTuition ? remaining : undefined} />
      <label>
        Ngày giao dịch (giờ VN)
        <input name="paidAt" type="datetime-local" required defaultValue={vnTime()} />
      </label>
      <label>
        Mã chứng từ / giao dịch
        <input name="reference" required maxLength={150} autoComplete="off" />
      </label>
      <label className="g5-full">
        Ghi chú
        <textarea name="notes" maxLength={500} />
      </label>
    </Editor>
  )
}

export function Schedule({ x, ...events }: AccountEditor) {
  const due = x.adjustedTotal
  const [rows, setRows] = useState(() =>
    x.installments.length
      ? x.installments.map((r, i) => ({ key: i, dueOn: r.dueOn, amount: String(r.amount) }))
      : [{ key: 0, dueOn: x.tuitionDueOn ?? '', amount: String(due) }],
  )
  const total = rows.reduce((v, line) => v + (/^\d+$/.test(line.amount) ? Number(line.amount) : 0), 0)
  const change = (index: number, fields: { amount?: string; dueOn?: string }) =>
    setRows(rows.map((x, i) => (i === index ? { ...x, ...fields } : x)))
  return (
    <Editor
      title="Đặt kế hoạch đóng học phí"
      {...events}
      prepare={(data) => {
        const lines = schedule(data, due)
        return {
          path: 'finance/' + x.id + '/installments',
          method: 'PUT',
          payload: { lines, version: x.version },
          confirmation:
            '#' +
            x.id +
            ' · ' +
            x.name +
            '\n' +
            (lines.length
              ? 'Lưu lịch ' + lines.length + ' đợt, tổng ' + vnd(due) + '?'
              : 'Bỏ kế hoạch chia đợt? Khoản thu và hoàn đã ghi vẫn được giữ.'),
        }
      }}
    >
      <p>Nhập đủ lịch kể cả phần đã đóng. Ngày tăng dần, tối đa 24 đợt. Thu ròng phân bổ từ đợt đầu tiên.</p>
      {rows.map((line, i) => (
        <div className="g5-schedule" key={line.key}>
          <label>
            Hạn đợt {i + 1}
            <input
              type="date"
              min="2000-01-01"
              max="9998-12-31"
              name="dueOn"
              required
              value={line.dueOn}
              onChange={(e) => change(i, { dueOn: e.target.value })}
            />
          </label>
          <label>
            Tiền đợt {i + 1} (₫)
            <input
              name="amount"
              inputMode="numeric"
              autoComplete="off"
              required
              value={line.amount}
              onChange={(e) => change(i, { amount: e.target.value })}
            />
          </label>
          <button
            type="button"
            data-draft
            aria-label={'Bỏ đợt ' + (i + 1)}
            onClick={() => setRows(rows.filter((_, j) => i !== j))}
          >
            Bỏ
          </button>
        </div>
      ))}
      <button
        type="button"
        data-draft
        disabled={rows.length >= 24}
        onClick={() =>
          setRows([
            ...rows,
            { key: (rows.at(-1)?.key ?? 0) + 1, dueOn: '', amount: total < due ? String(due - total) : '' },
          ])
        }
      >
        + Thêm đợt
      </button>
      <p aria-live="polite">
        {rows.length
          ? 'Đã xếp ' +
            vnd(total) +
            ' / ' +
            vnd(due) +
            ' · ' +
            (due === total
              ? 'Đã khớp'
              : due > total
                ? 'Thiếu ' + vnd(due - total)
                : 'Vượt ' + vnd(total - due))
          : 'Chưa chia đợt. Dùng hạn thanh toán chung nếu có.'}
      </p>
    </Editor>
  )
}

export function Agreement({ x, ...events }: AccountEditor) {
  const host = useHost(),
    d = x.deal
  const [medical, setMedical] = useState(d && d.medical !== 'Pending' ? d.medical : 'Unspecified')
  const [lookup, setLookup] = useState(!!d?.lookupFee),
    [correction, setCorrection] = useState(!!d?.correctionFee)
  const lost = x.service === 'Cấp mất GPLX',
    paper = x.service === 'Cấp đổi GPLX' || lost,
    upgrade = x.service === 'Nâng hạng'
  const fee = typeof host.meta.extraFee === 'number' ? host.meta.extraFee : null
  const licenseList = Array.isArray(host.meta.licenseClasses)
    ? host.meta.licenseClasses.filter((v) => typeof v === 'string')
    : []
  const common = (
    <>
      <label>
        Hạn chung nếu chưa chia đợt
        <input name="tuitionDueOn" type="date" min="2000-01-01" defaultValue={x.tuitionDueOn ?? ''} />
      </label>
      <Amount name="referralAgreed" label="Phí giới thiệu" value={x.referralAgreed} disabled={x.locked} />
    </>
  )
  if (host.meta.studentFinance !== true)
    return (
      <Editor
        title="Thỏa thuận phí"
        {...events}
        prepare={(data) => {
          const tuitionAgreed = funds(data, 'tuitionAgreed'),
            referralAgreed = x.locked ? x.referralAgreed : funds(data, 'referralAgreed')
          return {
            path: 'finance/' + x.id + '/fees',
            method: 'PUT',
            payload: {
              tuitionAgreed,
              referralAgreed,
              tuitionDueOn: getString(data, 'tuitionDueOn') || null,
              updateDueDate: true,
              version: x.version,
            },
            confirmation:
              '#' +
              x.id +
              ' · ' +
              x.name +
              '\nHọc phí: ' +
              vnd(tuitionAgreed) +
              ' · Giới thiệu: ' +
              vnd(referralAgreed) +
              '\nLưu thỏa thuận?',
          }
        }}
      >
        <Amount name="tuitionAgreed" label="Tổng học phí" value={x.tuitionAgreed} />
        {common}
      </Editor>
    )
  const classes = licenseList.map((k) => (
    <option key={k} value={k}>
      {k}
    </option>
  ))
  const flags = [
    medical === 'Center' ? 'Khám tại trung tâm' : '',
    paper && lookup ? 'Tra cứu' : '',
    paper && correction ? 'Cập nhật' : '',
  ].filter(Boolean)
  return (
    <Editor
      title="Thỏa thuận phí"
      {...events}
      inlineConfirm
      reviewLabels={{ start: 'Kiểm tra thỏa thuận', heading: 'Kiểm tra trước khi lưu', apply: 'Lưu thỏa thuận' }}
      prepare={(data) => {
        if (fee == null) throw new Error('Thiếu cấu hình phụ phí. Tải lại để kiểm tra.')
        const payload = quote(data, x)
        const newTotal = payload.deal.quotedPrice + flags.length * fee
        const estimate = x.adjustedTotal + newTotal - (d?.total ?? x.tuitionAgreed)
        return {
          path: 'finance/' + x.id + '/deal',
          method: 'PUT',
          payload,
          confirmation: [
            '#' + x.id + ' · ' + x.name,
            'Giá chốt: ' + vnd(payload.deal.quotedPrice),
            'Phụ phí: ' + (flags.join(', ') || 'không có'),
            'Tổng dự kiến sau điều chỉnh: ' + vnd(estimate),
            'Phí giới thiệu: ' + vnd(payload.referralAgreed),
            'Xác nhận lưu? Sổ lấy số liệu đã được máy chủ kiểm tra.',
          ].join('\n'),
        }
      }}
    >
      <p>
        {x.name} · {x.serviceLabel} · Tổng trước khi sửa:{' '}
        {d?.medical === 'Pending' ? 'Chờ chốt phí' : vnd(x.adjustedTotal)}
      </p>
      {!d && (
        <p className="g5-warn">
          Hồ sơ cũ chưa tách phí. Trừ phụ phí đã bao gồm khỏi giá chốt để không cộng hai lần.
        </p>
      )}
      {x.locked && <p>Khi đổi tổng, hệ thống tự tạo mã điều chỉnh và lưu lịch sử; giá ban đầu không bị ghi đè.</p>}
      {paper && !lost && (
        <label>
          Loại thủ tục
          <select name="procedure" required defaultValue={d?.procedure ?? ''}>
            <option value="">Chọn thủ tục</option>
            <option value="Exchange">Cấp đổi GPLX</option>
            <option value="Lost">Cấp mất GPLX</option>
          </select>
        </label>
      )}
      {upgrade && (
        <label>
          Hạng hiện tại
          <select name="fromClass" required defaultValue={d?.fromClass ?? ''}>
            <option value="">Chọn hạng</option>
            {classes}
          </select>
        </label>
      )}
      {(x.service === 'Cấp đổi GPLX' || lost && d?.procedure === 'Lost' || upgrade) && (
        <label>
          Hạng cần cấp
          <select name="licenseClass" required defaultValue={d?.licenseClass ?? ''}>
            <option value="">Chọn hạng</option>
            {classes}
          </select>
        </label>
      )}
      <Amount
        name="quotedPrice"
        label="Giá chốt chưa cộng phí"
        value={d?.medical === 'Pending' ? null : (d?.quotedPrice ?? x.tuitionAgreed)}
      />
      <label>
        Khám sức khỏe
        <select name="medical" required value={medical} onChange={(e) => setMedical(e.target.value)}>
          <option value="Unspecified">Chưa chọn nơi khám · chưa thu</option>
          <option value="Self">Tự khám · không thu</option>
          <option value="Center">Tại trung tâm · +{vnd(fee)}</option>
        </select>
      </label>
      {paper && (
        <>
          <label>
            <input
              type="checkbox"
              name="lookup"
              checked={lookup}
              onChange={(e) => setLookup(e.target.checked)}
            />{' '}
            Tra cứu · +{vnd(fee)}
          </label>
          <label>
            <input
              type="checkbox"
              name="correction"
              checked={correction}
              onChange={(e) => setCorrection(e.target.checked)}
            />{' '}
            Cập nhật · +{vnd(fee)}
          </label>
        </>
      )}
      {common}
      <p>Giá vốn nội bộ: để trống nếu chưa biết. 0 nghĩa là xác nhận không tốn chi phí.</p>
      <label>
        Căn cứ tính lãi gộp
        <select name="revenueBasis" required defaultValue={d?.revenueBasis ?? 'Unconfirmed'}>
          {Object.entries(bases).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <Amount
        name="serviceCost"
        label="Giá gốc dịch vụ"
        value={d ? d.serviceCost : x.baseCostAgreed}
        optional
      />
      {medical === 'Center' && (
        <Amount
          name="medicalCost"
          label="Giá vốn khám"
          value={d?.medicalFee ? d.medicalCost : null}
          optional
        />
      )}
      {paper && lookup && (
        <Amount
          name="lookupCost"
          label="Giá vốn tra cứu"
          value={d?.lookupFee ? d.lookupCost : null}
          optional
        />
      )}
      {paper && correction && (
        <Amount
          name="correctionCost"
          label="Giá vốn cập nhật"
          value={d?.correctionFee ? d.correctionCost : null}
          optional
        />
      )}
    </Editor>
  )
}
