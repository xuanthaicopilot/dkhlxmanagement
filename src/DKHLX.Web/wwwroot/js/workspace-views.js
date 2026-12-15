'use strict';

const leadDisplayPrefs = { hidden: new Set(), compact: false };
function leadDisplayTable(rows) {
    const view = el('div', 'stack');
    const columns = [
        ['phone','Điện thoại',r=>r.phone],
        ['service','Nhu cầu',r=>r.service||'Chưa xác định'],
        ['grade','Phân loại',r=>label(r.grade)],
        ['source','Nguồn',r=>label(r.source)],
        ['status','Trạng thái',r=>status(r.status)],
        ['followUpAt','Hẹn lại',r=>date(r.followUpAt)]
    ];
    const wrap = el('div', 'lead-table-view');
    const repaint = () => {
        wrap.classList.toggle('compact', leadDisplayPrefs.compact);
        wrap.replaceChildren(table([
            ...(typeof leadCheckbox==='function'?[['Chọn',leadCheckbox]]:[]),
            ['Khách hàng',r=>btn(r.name,()=>leadDetail(r.id),'ghost')],
            ...columns.filter(([key])=>!leadDisplayPrefs.hidden.has(key)).map(([,title,render])=>[title,render])
        ],rows));
    };
    const columnSettings = el('details','lead-columns',el('summary','file-link','Cột hiển thị'));
    const toggles = columns.map(([key,title])=>{
        const input = el('input');input.type='checkbox';input.checked=!leadDisplayPrefs.hidden.has(key);
        input.addEventListener('change',()=>{
            if(input.checked)leadDisplayPrefs.hidden.delete(key);else leadDisplayPrefs.hidden.add(key);
            repaint();
        });
        return el('label','check',input,title);
    });
    columnSettings.append(el('div','row',toggles,btn('Khôi phục cột mặc định',()=>{
        leadDisplayPrefs.hidden.clear();
        toggles.forEach(toggle=>{toggle.querySelector('input').checked=true;});repaint();
    })));
    const size=el('input');size.type='checkbox';size.checked=leadDisplayPrefs.compact;
    size.addEventListener('change',()=>{leadDisplayPrefs.compact=size.checked;repaint();});
    view.append(el('div','row lead-display-controls',columnSettings,el('label','check',size,'Hiển thị gọn')),wrap);
    repaint();
    return view;
}

function trainingPeriod(startValue, mode, offset = 0) {
    // UTC here represents a date on a Vietnam wall clock, not a UTC instant.
    const base = new Date(startValue.slice(0,10)+'T00:00:00Z');
    if (mode==='week') {
        base.setUTCDate(base.getUTCDate()-(base.getUTCDay()+6)%7+offset*7);
    } else {
        base.setUTCDate(1);
        base.setUTCMonth(base.getUTCMonth()+offset);
    }
    const end = new Date(base);
    if (mode==='week') end.setUTCDate(end.getUTCDate()+7);
    else end.setUTCMonth(end.getUTCMonth()+1);
    const day = x=>x.toISOString().slice(0,10);
    return [day(base),day(end),day(new Date(end.getTime()-86400000))];
}

function courseSchedule(sessions) {
    const view = el('div','stack');
    const modes = [['all','Tất cả'],['week','Theo tuần'],['month','Theo tháng']];
    const [field,input] = fieldNode(select('schedulePeriod','Khoảng lịch',modes,'all'));
    let offset=0;
    const controls=el('div','row'),results=el('div');
    const displayDay=x=>x.split('-').reverse().join('/');
    const paint = () => {
        const mode=input.value;
        const [start,end,inclusiveEnd] = mode==='all' ? [] : trainingPeriod(vnNow(),mode,offset);
        const displayed = sessions.filter(x => {
            if(mode==='all') return true;
            if(!x.startAt) return false;
            const from=local(x.startAt),to=local(x.endAt||x.startAt);
            return from < end && (from >= start || to > start+'T00:00');
        });
        controls.replaceChildren(field,...(mode==='all'?[]:[
            btn('Trước',()=>{offset--;paint();}),
            el('strong','',`${displayDay(start)} – ${displayDay(inclusiveEnd)}`),
            btn('Sau',()=>{offset++;paint();}),
            btn('Về hiện tại',()=>{offset=0;paint();})
        ]));
        results.replaceChildren(displayed.length ? table([
            ['Lớp',r=>r.course],['Nội dung',r=>r.title],['Bắt đầu',r=>date(r.startAt)],['Kết thúc',r=>date(r.endAt)],
            ['Địa điểm',r=>r.location],['Loại',r=>trainingLabel(r.format)],['Giáo viên',r=>r.instructor],
            ['Thao tác',r=>coord()?el('div','row',btn('Sửa',()=>sessionForm(r)),btn('Điểm danh',()=>attendanceView(r.id))):'—']
        ],displayed) : el('p','empty',mode==='all'?'Chưa có lịch đào tạo trong phạm vi của bạn.':'Không có lịch trong khoảng đã chọn.'));
    };
    input.addEventListener('change',()=>{offset=0;paint();});
    view.append(controls,results);
    paint();
    return view;
}
