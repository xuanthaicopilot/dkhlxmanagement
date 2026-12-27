// QR data is untrusted text. Process it locally and retain only two candidate fields.
export type QrIdentity = { cccd:string; name:string }
const digits=(s:string)=>/^[0-9]{12}$/.test(s)
const oldId=(s:string)=>s===''||/^[0-9]{9}$/.test(s)||digits(s)
const nameText=(s:string)=>s.length>=2&&s.length<=100&&/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(s)&&/\p{L}/u.test(s)
const dateText=(s:string)=>/^([0-9]{8}|[0-9]{1,2}[\/-][0-9]{1,2}[\/-][0-9]{4}|[0-9]{4}[\/-][0-9]{1,2}[\/-][0-9]{1,2})$/.test(s)
export function parseCccdQr(raw:string):QrIdentity|null{
  // Accept only local structured card payloads, never URLs, commands or arbitrary QR text.
  if (!raw || raw.length>1000||/[\x00-\x1f\x7f]/.test(raw))return null
  const fields=raw.split('|').map(x=>x.trim()),cccd=fields[0]??''
  if(!digits(cccd)||fields.length<4)return null
  // Legacy QR: current ID | previous ID (or empty) | name | birth date | ...
  // Also accept name immediately after the current ID when the layout provides a date.
  const index=oldId(fields[1]??'')?2:1
  const name=(fields[index]??'').normalize('NFC')
  if(!nameText(name)||!dateText(fields[index+1]??''))return null
  return {cccd,name}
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
      if(result){const identity=parseCccdQr(result.data);if(identity)matches.set(identity.cccd+'|'+identity.name,identity)}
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
