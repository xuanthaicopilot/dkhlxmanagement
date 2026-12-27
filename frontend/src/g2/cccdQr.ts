// Decode on-device; display candidate fields only in the active form.
export type QrIdentity = { cccd:string; name:string; oldId:string; birthDate:string; gender:string; address:string; issueDate:string }
const digits=(s:string)=>/^[0-9]{12}$/.test(s)
const oldId=(s:string)=>s===''||/^[0-9]{9}$/.test(s)||digits(s)
const nameText=(s:string)=>s.length>=2&&s.length<=100&&/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(s)&&/\p{L}/u.test(s)
function dateText(s:string):string{
  let parts:string[]|null=null
  if(/^[0-9]{8}$/.test(s))parts=[s.slice(0,2),s.slice(2,4),s.slice(4)]
  else if(/^[0-9]{1,2}[\/-][0-9]{1,2}[\/-][0-9]{4}$/.test(s))parts=s.split(/[\/-]/)
  else if(/^[0-9]{4}[\/-][0-9]{1,2}[\/-][0-9]{1,2}$/.test(s))parts=s.split(/[\/-]/).reverse()
  if(!parts)return ''
  const [d,m,y]=parts.map(Number) as [number,number,number]
  const dt=new Date(Date.UTC(y,m-1,d))
  if(y<1900||y>2200||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return ''
  return String(d).padStart(2,'0')+'/'+String(m).padStart(2,'0')+'/'+String(y)
}
function genderText(s:string):string{
  const v=s.normalize('NFC').toLocaleLowerCase('vi-VN')
  return v==='nam'?'Nam':v==='nữ'?'Nữ':''
}
export function parseCccdQr(raw:string):QrIdentity|null{
  if(!raw||raw.length>1000||/[\x00-\x1f\x7f]/.test(raw))return null
  const fields=raw.split('|').map(x=>x.trim().normalize('NFC')),cccd=fields[0]??''
  if(!digits(cccd)||fields.length<4)return null
  const index=oldId(fields[1]??'')?2:1
  const name=fields[index]??'',birthDate=dateText(fields[index+1]??'')
  if(!nameText(name)||!birthDate)return null
  const gender=genderText(fields[index+2]??'')
  const possibleAddress=fields[index+3]??''
  const address=gender&&possibleAddress.length<=500&&!/[<>]/.test(possibleAddress)?possibleAddress:''
  const issueDate=gender?dateText(fields[index+4]??''):''
  return {cccd,name,oldId:index===2?fields[1]??'':'',birthDate,gender,address,issueDate}
}
const optionalFields=['name','oldId','birthDate','gender','address','issueDate'] as const
export function combineQrResults(entries:QrIdentity[]):{rows:QrIdentity[];conflict:boolean}{
  const rows=new Map<string,QrIdentity>()
  let conflict=false
  for(const entry of entries){
    const prev=rows.get(entry.cccd)
    if(!prev){rows.set(entry.cccd,{...entry});continue}
    for(const k of optionalFields){
      if(prev[k]&&entry[k]&&prev[k].toLocaleLowerCase('vi-VN')!==entry[k].toLocaleLowerCase('vi-VN'))conflict=true
      else if(!prev[k])prev[k]=entry[k]
    }
  }
  return {rows:[...rows.values()],conflict}
}

export async function scanCccdQr(file:File):Promise<QrIdentity[]>{
  if(file.size>20*1024*1024||!file.type.startsWith('image/'))return []
  // Dynamic import keeps the decoder out of the regular Khách landing flow.
  const {default:decode}=await import('jsqr')
  const bitmap=await createImageBitmap(file)
  try{
    const scale=Math.min(1,2600/Math.max(bitmap.width,bitmap.height),Math.sqrt(4500000/(bitmap.width*bitmap.height)))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.floor(bitmap.width*scale));canvas.height=Math.max(1,Math.floor(bitmap.height*scale))
    const context=canvas.getContext('2d',{willReadFrequently:true})
    if(!context)return []
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
    const matches=new Map<string,QrIdentity>()
    const read=(x:number,y:number,w:number,h:number)=>{
      if(w<24||h<24)return
      const pixels=context.getImageData(x,y,w,h)
      const result=decode(pixels.data,pixels.width,pixels.height,{inversionAttempts:'attemptBoth'})
      if(result){const identity=parseCccdQr(result.data);if(identity)matches.set(JSON.stringify(identity),identity)}
    }
    const w=canvas.width,h=canvas.height
    read(0,0,w,h)
    if(matches.size)return [...matches.values()]
    // Retry overlapping crops when the code occupies only a small corner of the card photo.
    const cw=Math.ceil(w*.68),ch=Math.ceil(h*.68)
    for(const [x,y] of [[0,0],[w-cw,0],[0,h-ch],[w-cw,h-ch]])read(x!,y!,cw,ch)
    return [...matches.values()].slice(0,5)
  }finally{bitmap.close()}
}
