'use strict';

const tableCollator=new Intl.Collator('vi',{numeric:true,sensitivity:'base'});
const foldRecords=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d');

function businessTable(columns,rows) {
    const actions=new Set(['Chọn','Thao tác','Xử lý']);
    if(!rows.length)return el('div','empty','Chưa có dữ liệu phù hợp.');
    const headers=columns.map(([title])=>el('th','',title));
    const body=el('tbody','');
    const entries=rows.map(row=>columns.map(([title,render,sort])=>{
        const value=render(row);
        const cell=el('td','',value instanceof Node?value:text(value));
        cell.dataset.column=title;
        const rendered=cell.textContent.trim();
        return {cell,rendered,sort:sort?sort(row):typeof value==='number'?value:tableSortValue(rendered)};
    })).map(cells=>({cells,node:el('tr','',cells.map(x=>x.cell)),
        terms:foldRecords(cells.filter(x=>!actions.has(x.cell.dataset.column)).map(x=>x.rendered).join(' '))}));
    const grid=el('table','business-table',el('thead','',el('tr','',headers)),body);
    const filter=el('input','');filter.type='search';filter.placeholder='Lọc trong bảng';
    filter.setAttribute('aria-label','Lọc trong bảng');
    const sort=el('select','');sort.setAttribute('aria-label','Sắp xếp bảng');
    const settings=[['','Thứ tự hiện tại']];
    columns.forEach(([title],index)=>{
        if(actions.has(title))return;
        settings.push([index+'+','Tăng dần · '+title],[index+'-','Giảm dần · '+title]);
        headers[index].replaceChildren(btn(title,()=>{
            sort.value=sort.value===index+'+'?index+'-':index+'+';apply();
        },'sort-header'));
    });
    for(const [value,title] of settings){
        const option=el('option','',title);option.value=value;sort.append(option);
    }
    const count=el('span','muted small');
    const empty=el('div','empty','Không có dòng khớp bộ lọc.');empty.hidden=true;
    function apply() {
        const words=foldRecords(filter.value).trim().split(/\s+/).filter(Boolean);
        const visible=entries.filter(row=>words.every(word=>row.terms.includes(word)));
        const index=sort.value?Number(sort.value.slice(0,-1)):-1;
        const direction=sort.value.endsWith('-')?-1:1;
        if(index>=0)visible.sort((a,b)=>{
            const x=a.cells[index].sort,y=b.cells[index].sort;
            if(x==null || y==null)return (x==null?1:0)-(y==null?1:0);
            return direction*(typeof x==='number'&&typeof y==='number'?x-y:tableCollator.compare(String(x),String(y)));
        });
        headers.forEach((h,n)=>h.setAttribute('aria-sort',n===index?(direction===1?'ascending':'descending'):'none'));
        const displayed=new Set(visible);
        entries.forEach(row=>{if(!displayed.has(row))row.node.remove();});
        visible.forEach(row=>body.append(row.node));
        empty.hidden=visible.length>0;
        count.textContent=words.length?visible.length+'/'+entries.length+' dòng':'';
    }
    filter.addEventListener('input',apply);sort.addEventListener('change',apply);apply();
    return el('div','business-grid',el('div','row grid-tools',filter,sort,count),el('div','table-wrap',grid),empty);
}

function tableSortValue(value) {
    if(!value||value==='—')return null;
    if(/^-?[\d.,\s]+\s*(?:[đ₫%]|ngày)$/.test(value))return Number(value.replace(/[^\d-]/g,''));
    const dateParts=value.match(/^(?:(\d{1,2}):(\d{2}) )?(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if(dateParts){
        const [,h,m,d,month,y]=dateParts;
        return Date.UTC(y.length===2?2000+Number(y):Number(y),Number(month)-1,Number(d),Number(h??0),Number(m??0));
    }
    return value;
}

function pushRoute(key,id=null) {
    const hash='#/'+key+(id==null?'':'/'+id);
    if(location.hash!==hash)history.pushState(null,'',hash);
}

async function openRoute(fallback) {
    const checkIn=location.hash.match(/^#\/check-in\/([A-Za-z0-9_-]{30,512})$/);
    if(checkIn&&me.role==='Student'){
        if(leadPilot?.enabled('check-in'))return leadPilot.render(++loadId,'check-in',checkIn[1]);
        return checkInPage(checkIn[1]);
    }
    const [,key,id]=location.hash.match(/^#\/([a-z-]+)(?:\/(\d+))?$/)??[];
    if(!menu.some(([name,,,roles])=>key===name&&roles.includes(me.role)))return navigate(fallback, !!key);
    const details={leads:leadDetail,contacts:contactOverview,students:studentDetail,finance:financeDetail,portal:portalDetail,
        live:sessionDetail,exams:examRoundView,'bug-reports':typeof bugReportDetail==='function'?bugReportDetail:null,'hoc-vien':typeof v3StudentDetail==='function'?v3StudentDetail:null};
    const handle=id?details[key]:null;
    if(!handle)return navigate(key);
    clearNotice();
    if(leadPilot?.enabled(key))return leadPilot.render(++loadId,key,Number(id));
    try{await handle(Number(id));}catch(e){show(panel('Không thể tải',el('p','error',e.message),btn('Về danh sách',()=>navigate(key))));}
}

async function globalSearchScreen() {
    const results=el('div','stack');
    const lookup=async query=>{
        if(query.trim().length<2){results.replaceChildren();return;}
        const data=await api('/search?'+new URLSearchParams({q:query}));
        const showResult=(title,items,open)=>items.length? panel(title,table([
            ['Mã',r=>r.id],['Tên',r=>btn(r.name,()=>open(r),'ghost')],['Hạng bằng',r=>r.service],
            ['Trạng thái',r=>r.status?status(r.status):'—']
        ],items)):null;
        const sections=[
            showResult('Lead',data.leads,r=>leadDetail(r.id)),
            showResult('Học viên',data.learners,r=>studentDetail(r.id)),
            showResult('Lớp',data.classes,async r=>{courseLookup=r.name;await navigate('courses');})
        ].filter(Boolean);
        results.replaceChildren(...(sections.length?sections:[el('p','empty','Không tìm thấy hồ sơ phù hợp.')]));
    };
    show(panel('Tìm kiếm toàn hệ thống',searchBox('',lookup,'Nhập tên, số điện thoại hoặc mã hồ sơ'),results));
}

let courseLookup='';

async function contactOverview(id) {
    const token=++loadId;
    const data=await api('/contacts/'+id+'/overview');
    if(token!==loadId)return;
    pushRoute('contacts',id);setActiveNavigation('contacts');
    show(panel('Chi tiết hồ sơ cá nhân',titleRow(data.contact.name,'Hồ sơ #'+id,
        btn('Danh sách',()=>navigate('contacts')),btn('Ghi danh',()=>directEnrollment(data.contact),'primary'),admin()?btn('Sửa',()=>contactEdit(data.contact)):null),
        kv([['Điện thoại',data.contact.phone],['Khu vực',data.contact.area]])),
        panel('Nhu cầu',table([['Mã Lead',r=>btn('#'+r.id,()=>leadDetail(r.id),'ghost')],
            ['Hạng bằng',r=>r.service],['Nguồn',r=>r.source],['Trạng thái',r=>status(r.status)]],data.leads)),
        panel('Ghi danh',table([['Mã hồ sơ',r=>btn('#'+r.id,()=>studentDetail(r.id),'ghost')],
            ['Hạng bằng',r=>r.service],['Trạng thái',r=>status(r.status)],['Ngày ghi danh',r=>date(r.createdAt),r=>r.createdAt]],data.enrollments)));
}

function dashboardLink(open,...metricArgs) {
    const view=metric(...metricArgs);
    const button=btn('',open,view.className+' metric-link');
    button.replaceChildren(...view.childNodes);
    return button;
}
