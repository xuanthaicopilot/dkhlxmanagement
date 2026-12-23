'use strict';

// No lead, implicit consent, or collection is created by this flow.
function directContact(asStudent=false,draft={}) {
    const form=formDialog(asStudent?'1 / 2 · Thêm học viên':'Thêm hồ sơ cá nhân',[
        f('name','Họ tên','text',draft.name,{required:true,max:200}),
        f('phone','Số điện thoại','tel',draft.phone,{required:true,inputMode:'tel'}),
        f('area','Khu vực','text',draft.area,{max:200}), f('email','Email','email',draft.email),
        ...identityFields(),...consentFields(draft)
    ],async v=>{
        const found=await api('/contacts/duplicates?phone='+encodeURIComponent(v.phone));
        if(!form.isConnected||form.elements.phone.value.trim()!==v.phone.trim())return false;
        if(!v.consent)Object.assign(v,{consentAt:null,consentChannel:null,consentEvidence:null});
        if(found.count){
            form.querySelector('.phone-matches')?.remove();
            const matches=el('div','notice-box phone-matches',el('strong','','Đã có hồ sơ cùng số. Đối chiếu trước khi chọn:'),
                el('div','row',found.visible.map(c=>btn('#'+c.id+' · '+c.name+' · '+text(c.area),async()=>{
                    if(form.elements.phone.value.trim()!==v.phone.trim())return;
                    if(asStudent)await directEnrollment(c);
                    else {modal.close();await contactOverview(c.id);}
                }))));
            form.querySelector('.form-grid').after(matches);
            matches.scrollIntoView({block:'nearest'});
            return false;
        }
        if(asStudent){
            await directEnrollment(null,v);
            return false;
        }
        const saved=await api('/contacts','POST',v);
        modal.close();
        await contactOverview(saved.id);
    },asStudent?'Nhập người mới hoặc chọn hồ sơ đã có. Chỉ lưu sau khi xác nhận dịch vụ.':
        'Tạo hồ sơ cá nhân độc lập, không tạo Lead hoặc khoản phải thu.',
        {submitLabel:asStudent?'Tiếp tục':'Lưu hồ sơ',actions:asStudent?[['Chọn hồ sơ đã có',()=>{
            modal.close();return navigate('contacts');
        }]]:[]});
    form.elements.phone.addEventListener('input',()=>form.querySelector('.phone-matches')?.remove());
    bindConsentFields(form);
    modal.scrollTop=0;
}

const dealMoney=n=>n==null?'Chưa xác định':money(n);
const priceBases=[['Unconfirmed','Chưa xác định'],['Service','Trung tâm cung cấp dịch vụ'],['Referral','Thu hộ · chỉ hưởng phí giới thiệu']];
const allowsServiceAddons=service=>['Cấp đổi GPLX','Cấp mất GPLX','Nâng hạng','Gia hạn GPLX'].includes(service);
const serviceAddonFields=(draft={})=>[
    f('requestLookup','Tra cứu GPLX · dịch vụ kèm theo','checkbox',!!draft.requestLookup),
    f('requestCorrection','Cập nhật thông tin GPLX · dịch vụ kèm theo','checkbox',!!draft.requestCorrection)
];
const addonSelection=v=>({lookup:!!(v.requestLookup||v.lookup),correction:!!(v.requestCorrection||v.correction)});
function showAddonSelection(form, enabled) {
    for(const name of ['requestLookup','requestCorrection']){
        const input=form.elements[name];
        if(!input)continue;
        input.closest('label').hidden=!enabled;
        input.disabled=!enabled;
        if(!enabled)input.checked=false;
    }
}
const catalogKey=(service,procedure)=>service==='Cấp đổi GPLX'&&procedure==='Lost'?'Cấp mất GPLX':service;
const findTariff=(prices,service,procedure)=>prices?.find(p=>p.service===catalogKey(service,procedure));
function dealFields(x={},newEnrollment=false) {
    const d=x.deal??{};
    const cost=(name,title,value)=>f(name,title+' (₫)','number',value??'',{inputMode:'numeric',placeholder:'Chưa xác định'});
    return [
        select('procedure','Loại thủ tục',[['Exchange','Cấp đổi GPLX'],['Lost','Cấp mất GPLX']],d.procedure),
        select('fromClass','Hạng hiện tại',meta.licenseClasses,d.fromClass),
        select('licenseClass','Hạng bằng cần cấp',meta.licenseClasses,d.licenseClass),
        ...(!finance()?[]:[
            ...(newEnrollment?[f('manualQuote','Nhập giá thỏa thuận khác','checkbox',false)]:[]),
            f('quotedPrice','Giá chốt chưa cộng phí (₫)','number',d.medical==='Pending'?'':d.quotedPrice??x.tuitionAgreed??'',{required:true,inputMode:'numeric'}),
            select('medical','Khám sức khỏe',[['Unspecified','Chưa chọn nơi khám · chưa thu'],['Self','Tự khám · không thu'],['Center','Tại trung tâm · +'+money(meta.extraFee)]],d.medical),
            f('lookup','Tra cứu · +'+money(meta.extraFee),'checkbox',!!d.lookupFee),
            f('correction','Cập nhật thông tin sai · +'+money(meta.extraFee),'checkbox',!!d.correctionFee),
            f('tuitionDueOn','Hạn chung nếu chưa chia đợt','date',x.tuitionDueOn??''),
            f('referralAgreed','Phí giới thiệu nhận từ đối tác (₫)','number',x.referralAgreed??0,{required:true,disabled:!!x.locked}),
            select('revenueBasis','Cách tính lãi gộp dự kiến',priceBases,d.revenueBasis??'Unconfirmed'),
            cost('serviceCost','Giá gốc dịch vụ',d.serviceCost??(x.deal?null:x.baseCostAgreed)),
            cost('medicalCost','Giá vốn khám',d.medicalFee?d.medicalCost:null),
            cost('lookupCost','Giá vốn tra cứu',d.lookupFee?d.lookupCost:null),
            cost('correctionCost','Giá vốn cập nhật',d.correctionFee?d.correctionCost:null)
        ])
    ];
}

function readDeal(v,service,prices=null,existing=null) {
    const procedure=service==='Cấp mất GPLX'?(prices||existing?.procedure==='Lost'?'Lost':'Standard'):
        service==='Cấp đổi GPLX'?(prices?'Exchange':v.procedure):service==='Nâng hạng'?'Upgrade':'Standard';
    const identity={procedure,licenseClass:procedure==='Standard'?null:v.licenseClass,fromClass:procedure==='Upgrade'?v.fromClass:null};
    const tariff=findTariff(prices,service,procedure);
    const useDefault=!!tariff&&!v.manualQuote;
    if(!finance())return {...identity,medical:useDefault?'Unspecified':'Pending',revenueBasis:'Unconfirmed',
        useGeneralPrice:useDefault,expectedGeneralQuote:tariff?.defaultQuote??null};
    const paper=['Cấp đổi GPLX','Cấp mất GPLX'].includes(service);
    const lookup=paper&&v.lookup,correction=paper&&v.correction;
    return {...identity,medical:service==='Tra cứu GPLX'&&prices?'Unspecified':v.medical,lookup,correction,quotedPrice:useDefault?null:v.quotedPrice,serviceCost:tariff?null:v.serviceCost,
        useGeneralPrice:useDefault,expectedGeneralQuote:useDefault?tariff.defaultQuote:null,useCatalogCost:!!tariff,
        lookupCost:lookup?v.lookupCost:null,correctionCost:correction?v.correctionCost:null,
        medicalCost:v.medical==='Center'&&!(service==='Tra cứu GPLX'&&prices)?v.medicalCost:null,revenueBasis:v.revenueBasis};
}

function bindDeal(form,getService,x={},prices=null) {
    const fields=form.elements;
    const grid=form.querySelector('.form-grid');
    const heading=(name,title)=>fields[name].closest('label').before(el('strong','wide deal-section',title));
    function visible(name,on){
        const n=fields[name];
        n.closest('label').hidden=!on;
        n.disabled=!on;
    }
    const preview=el('div','deal-preview wide');preview.setAttribute('aria-live','polite');
    if(finance()){
        heading('quotedPrice','Thỏa thuận với học viên');
        heading('revenueBasis','Nội bộ · giá vốn và lợi nhuận');
        fields.revenueBasis.closest('label').before(el('p','wide muted small',
            'Chỉ nhập chi phí trung tâm chịu. Chưa biết thì để trống, không thay bằng 0. Phí thu hộ không phải doanh thu.'));
    }
    grid.append(preview);
    function sync(){
        const service=getService(),lost=service==='Cấp mất GPLX',exchange=service==='Cấp đổi GPLX',paper=lost||exchange,upgrade=service==='Nâng hạng';
        showAddonSelection(form,!!prices&&allowsServiceAddons(service)&&!(finance()&&paper));
        visible('procedure',exchange&&!prices);visible('fromClass',upgrade);
        visible('licenseClass',exchange||lost&&(prices||x.deal?.procedure==='Lost')||upgrade);
        const tariff=findTariff(prices,service,prices?null:fields.procedure.value);
        if(!finance()){
            preview.textContent=tariff?'Giá chung: '+money(tariff.defaultQuote)+' · Chưa cộng phụ phí.':
                'Chưa có giá chung cho lựa chọn này. Tài chính sẽ xác nhận.';
            return;
        }
        if(prices){
            visible('manualQuote',!!tariff);
            fields.quotedPrice.readOnly=!!tariff&&!fields.manualQuote.checked;
            fields.serviceCost.readOnly=!!tariff;
            if(fields.quotedPrice.readOnly)fields.quotedPrice.value=tariff.defaultQuote;
            if(tariff)fields.serviceCost.value=tariff.baseCost;
        }
        const lookup=paper&&fields.lookup.checked,correction=paper&&fields.correction.checked;
        const lookupOnly=!!prices&&service==='Tra cứu GPLX';
        visible('medical',!lookupOnly);
        const center=!lookupOnly&&fields.medical.value==='Center';
        visible('lookup',paper);visible('correction',paper);
        visible('lookupCost',lookup);visible('correctionCost',correction);visible('medicalCost',center);
        const fee=meta.extraFee*(Number(lookup)+Number(correction)+Number(center));
        const adjusted=x.adjustedTotal==null?0:x.adjustedTotal-(x.deal?.total??x.tuitionAgreed);
        const quote=fields.quotedPrice.valueAsNumber;
        const next=quote+fee+adjusted;
        const costFields=['serviceCost','medicalCost','lookupCost','correctionCost'].map(k=>fields[k]).filter(n=>!n.disabled);
        const cost=costFields.reduce((sum,n)=>sum+n.valueAsNumber,0);
        const margin=(fields.revenueBasis.value==='Service'?next:fields.revenueBasis.value==='Referral'?fields.referralAgreed.valueAsNumber:NaN)-cost;
        preview.replaceChildren(el('div','row between',el('span','','Tổng học viên phải trả'),
            el('strong','',!fields.medical.value||!Number.isSafeInteger(next)?'Chưa đủ thông tin':money(next))),
            prices?el('div','small',tariff?(fields.manualQuote.checked?'Đang dùng giá thỏa thuận khác.':'Đang dùng giá chung · '+money(tariff.defaultQuote)):
                'Chưa cấu hình giá chung cho lựa chọn này.'):null,
            el('div','small','Phí cộng thêm: '+money(fee)+(adjusted?' · Điều chỉnh khác: '+money(adjusted):'')),
            el('div','small','Lãi gộp dự kiến: '+(Number.isSafeInteger(margin)&&fields.medical.value?money(margin):'Chưa đủ dữ liệu')),
            x.installments?.length&&Number.isFinite(next)&&next!==x.adjustedTotal?
                el('strong','','Cần kiểm tra lại lịch đóng sau khi đổi tổng tiền.'):null);
    }
    if(fields.templateId)fields.templateId.addEventListener('change',()=>{
        if(finance()){
            fields.lookup.checked=fields.correction.checked=false;
            for(const key of ['medicalCost','lookupCost','correctionCost','quotedPrice','medical','revenueBasis'])
                fields[key].value=key==='revenueBasis'?'Unconfirmed':'';
            fields.serviceCost.value='';
            fields.manualQuote.checked=false;
            fields.medical.value='Unspecified';
        }
        fields.procedure.value=fields.fromClass.value=fields.licenseClass.value='';
        sync();
    });
    fields.procedure.addEventListener('change',()=>{
        if(prices&&finance()){
            fields.manualQuote.checked=false;
            fields.quotedPrice.value=fields.serviceCost.value='';
        }
        sync();
    });
    form.addEventListener('input',sync);form.addEventListener('change',sync);
    sync();modal.scrollTop=0;
}

async function directEnrollment(contact=null,newContact=null) {
    if(!meta.studentFinance){
        if(contact)return enrollForm(null,contact);
        throw new Error('Cần cài phần chi phí học viên trước khi ghi danh trực tiếp. Dữ liệu cũ vẫn được giữ.');
    }
    await refs();
    const templates=templateCache.filter(t=>t.active);
    if(!templates.length)throw new Error('Cần ít nhất một mẫu lộ trình đang hoạt động.');
    const prices=finance()?(await api('/pricing')).services:await api('/pricing/quotes');
    const operationId=crypto.randomUUID();
    const findService=id=>templates.find(t=>t.id===Number(id))?.service;
    const form=formDialog((newContact?'2 / 2 · ':'')+'Ghi danh trực tiếp',[
        {...select('templateId','Dịch vụ / hạng bằng',templates.map(t=>[t.id,
            t.service+' · '+t.name+' v'+t.version]),'',false,true),wide:true},
        ...ownerField(me.id),partnerField(),
        {...courseField('', '', 0),title:'Lớp dự kiến',disabled:true},...serviceAddonFields(),...dealFields({},true)
    ],async v=>{
        const service=findService(v.templateId);
        const result=await api('/enrollments','POST',{
            newContact,contactId:contact?.id??null,operationId,templateId:v.templateId,
            partnerId:v.partnerId,courseId:v.courseId,ownerId:v.ownerId,referralAgreed:v.referralAgreed??0,tuitionDueOn:v.tuitionDueOn||null,addons:addonSelection(v),deal:readDeal(v,service,prices)
        });
        modal.close();await studentDetail(result.id);
    },(contact?'Hồ sơ #'+contact.id+' · ':'Người mới · ')+(contact??newContact).name+
        (finance()?' · Chưa ghi nhận thu tiền.':' · Dùng giá chung nếu đã có; tài chính xác nhận phụ phí.'),
        {submitLabel:'Ghi danh',warnUnsaved:true,actions:newContact?[['Quay lại',async(_,form)=>{if(await formDismissers.get(form)?.())return directContact(true,newContact);}]]:[]});
    const syncCourse=()=>{
        const {templateId,partnerId,courseId}=form.elements;
        const service=findService(templateId.value);
        const show=!!(service&&partnerId.value);
        const [,choices]=fieldNode(courseField('',service,show?Number(partnerId.value):0));
        courseId.replaceChildren(...choices.options);
        courseId.disabled=!show;
    };
    form.elements.templateId.addEventListener('change',syncCourse);
    form.elements.partnerId.addEventListener('change',syncCourse);
    if(finance())form.elements.medical.value='Unspecified';
    bindDeal(form,()=>findService(form.elements.templateId.value),{},prices);
}

function editDeal(x) {
    const form=formDialog('Thỏa thuận phí',dealFields(x),async v=>{
        await api('/finance/'+x.id+'/deal','PUT',{deal:readDeal(v,x.service,null,x.deal),referralAgreed:v.referralAgreed,
            tuitionDueOn:v.tuitionDueOn||null,version:x.version});
        await financeDetail(x.id);
    },x.name+' · '+x.serviceLabel+' · Tổng trước khi sửa: '+money(x.adjustedTotal)+
        (!x.deal?' · Hồ sơ cũ chưa tách phí. Nếu giá đã bao gồm phí, hãy trừ phần đó khỏi giá chốt để không cộng hai lần.':'')+
        (x.locked?' · Đổi tổng sẽ tự sinh mã điều chỉnh V3, không sửa giá ban đầu.':''));
    bindDeal(form,()=>x.service,x);
}

function dealBreakdown(x) {
    const d=x.deal;
    if(!d||d.medical==='Pending')return el('p','notice-box',d?'Đang chờ xác nhận giá và nơi khám.':
        'Chưa tách chi phí. Không tự động cộng phí vào hồ sơ cũ.');
    const parts=[['Giá chốt dịch vụ',d.quotedPrice,d.serviceCost],
        [d.medical==='Self'?'Tự khám':d.medical==='Center'?'Khám tại trung tâm':'Chưa chọn nơi khám',d.medicalFee,d.medicalCost],
        ...(d.lookupFee?[['Tra cứu',d.lookupFee,d.lookupCost]]:[]),
        ...(d.correctionFee?[['Cập nhật thông tin',d.correctionFee,d.correctionCost]]:[])];
    return panel('Chi tiết giá và chi phí',el('div','deal-lines',
        el('strong','','Hạng mục'),el('strong','','Phải thu'),el('strong','','Giá vốn'),
        parts.map(([title,price,cost])=>[el('span','',title),el('span','',money(price)),el('span','',dealMoney(cost))]),
        el('strong','','Tổng thỏa thuận'),el('strong','',money(d.total)),el('strong','',dealMoney(d.cost))),
        el('p','muted small','Căn cứ: '+priceBases.find(b=>b[0]===d.revenueBasis)?.[1]+
            (x.adjustedTotal!==d.total?' · Điều chỉnh ngoài giá chốt: '+money(x.adjustedTotal-d.total):'')),
        x.status==='Cancelled'?null:el('div','deal-preview row between','Lãi gộp dự kiến',el('strong','',dealMoney(x.margin))));
}

function profitSummary(data) {
    const t=data.totals;
    if(!data.byEmployee)return null;
    return panel('Lãi gộp dự kiến',titleRow(dealMoney(t.margin),
        'Toàn trung tâm theo bộ lọc · '+t.priced+' hồ sơ đủ dữ liệu · '+t.unpriced+' hồ sơ chưa tính'),
        el('p','muted small','Theo người phụ trách lúc ghi danh, không tính hồ sơ đã hủy. Giá chốt sau điều chỉnh hoặc phí giới thiệu trừ giá vốn đã xác nhận. Không phải tiền thực thu hay lãi ròng.'),
        table([['Nhân viên',r=>r.employee],['Đủ dữ liệu',r=>r.priced+'/'+r.count],
            ['Lãi gộp dự kiến',r=>dealMoney(r.margin),r=>r.margin],['Còn phải thu',r=>money(r.outstanding)]],data.byEmployee));
}
