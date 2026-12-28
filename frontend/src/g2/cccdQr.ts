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

// Explicit separable bicubic interpolation avoids browser/GPU-specific
// smoothing differences on densely printed, compressed QR modules.
function cubicWeight(x:number){
  x=Math.abs(x)
  return x<1?1.5*x*x*x-2.5*x*x+1:x<2?-.5*x*x*x+2.5*x*x-4*x+2:0
}
export function enlargeQr2x(src:Uint8ClampedArray,sw:number,sh:number):ImageData{
  const dw=sw*2,dh=sh*2,tmp=new Uint8ClampedArray(dw*sh*4),out=new Uint8ClampedArray(dw*dh*4)
  for(let x=0;x<dw;x++){
    const px=(x+.5)/2-.5,start=Math.floor(px)-1
    const taps=[] as {index:number;weight:number}[]
    for(let i=start;i<start+4;i++)if(i>=0&&i<sw)taps.push({index:i,weight:cubicWeight(px-i)})
    const z=taps.reduce((a,t)=>a+t.weight,0)
    for(let y=0;y<sh;y++)for(let c=0;c<4;c++){
      let a=0;for(const t of taps)a+=src[(y*sw+t.index)*4+c]!*t.weight
      tmp[(y*dw+x)*4+c]=a/z
    }
  }
  for(let y=0;y<dh;y++){
    const py=(y+.5)/2-.5,start=Math.floor(py)-1
    const taps=[] as {index:number;weight:number}[]
    for(let i=start;i<start+4;i++)if(i>=0&&i<sh)taps.push({index:i,weight:cubicWeight(py-i)})
    const z=taps.reduce((a,t)=>a+t.weight,0)
    for(let x=0;x<dw;x++)for(let c=0;c<4;c++){
      let a=0;for(const t of taps)a+=tmp[(t.index*dw+x)*4+c]!*t.weight
      out[(y*dw+x)*4+c]=a/z
    }
  }
  return new ImageData(out,dw,dh)
}

export async function scanCccdQr(file:File):Promise<QrIdentity[]>{
  if(file.size>20*1024*1024||!file.type.startsWith('image/'))return []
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
    // Android's native detector is an optional on-device accelerator, not a dependency.
    const Native=(globalThis as typeof globalThis & {BarcodeDetector?:{new(options:{formats:string[]}):{detect(source:HTMLCanvasElement):Promise<{rawValue:string}[]>};getSupportedFormats():Promise<string[]>}}).BarcodeDetector
    if(Native){try{
      if((await Native.getSupportedFormats()).includes('qr_code')){
        const detected=await new Native({formats:['qr_code']}).detect(canvas)
        for(const row of detected){const identity=parseCccdQr(row.rawValue);if(identity)matches.set(JSON.stringify(identity),identity)}
        if(matches.size)return [...matches.values()].slice(0,5)
      }
    }catch{/* Fall back on device; no upload. */}}
    // Dynamic import keeps the JS decoder out of the regular landing flow.
    const {default:decode}=await import('jsqr')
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
    if(matches.size)return [...matches.values()].slice(0,5)
    // Real photographed cards can have small, noisy QR modules even at 2K.
    // Crop directly from the original image, then enlarge only that region.
    // The 22% x 32% corner search is bounded; no full-image upscaling.
    const bw=bitmap.width,bh=bitmap.height
    const tight=[[.77,.01,.99,.33],[.01,.01,.23,.33],[.77,.67,.99,.99],[.01,.67,.23,.99]]
    const broad=[[.75,0,1,.35],[0,0,.25,.35],[.75,.65,1,1],[0,.65,.25,1]]
    // Sampling at different resolutions can rescue modules damaged by
    // camera resampling or compression. Try the tight native pass first,
    // then downsample slightly wider corner crops before enlarging.
    // A centered, sideways card has its QR inside the photograph, not at its corners.
    // Overlapping 42% tiles cover the interior while bounding each enlarged crop.
    const interior=[[.42,.55,.84,.97],[.16,.55,.58,.97],[.42,.03,.84,.45],[.16,.03,.58,.45],
      ...[0,.29,.58].flatMap(y=>[0,.29,.58].map(x=>[x,y,x+.42,y+.42]))]
    const passes=[{regions:interior,target:1},{regions:tight,target:1},{regions:broad,target:.7},{regions:broad,target:.5}]
    const focused=document.createElement('canvas')
    const fctx=focused.getContext('2d',{willReadFrequently:true})
    if(!fctx)return []
    for(const {regions,target} of passes){
      for(const [left,top,right,bottom] of regions){
        const sx=Math.floor(bw*left!),sy=Math.floor(bh*top!)
        const sw=Math.max(1,Math.floor(bw*right!)-sx),sh=Math.max(1,Math.floor(bh*bottom!)-sy)
        if(sw<24||sh<24)continue
        const scale=Math.min(target,Math.sqrt(450000/(sw*sh)),900/Math.max(sw,sh))
        focused.width=Math.max(1,Math.round(sw*scale));focused.height=Math.max(1,Math.round(sh*scale))
        fctx.imageSmoothingEnabled=true;fctx.imageSmoothingQuality='high'
        fctx.fillStyle='#fff';fctx.fillRect(0,0,focused.width,focused.height)
        fctx.drawImage(bitmap,sx,sy,sw,sh,0,0,focused.width,focused.height)
        const raw=fctx.getImageData(0,0,focused.width,focused.height)
        const direct=decode(raw.data,raw.width,raw.height,{inversionAttempts:'attemptBoth'})
        const directIdentity=direct&&parseCccdQr(direct.data)
        if(directIdentity)matches.set(JSON.stringify(directIdentity),directIdentity)
        else {
          const pixels=enlargeQr2x(raw.data,raw.width,raw.height)
          let result=decode(pixels.data,pixels.width,pixels.height,{inversionAttempts:'attemptBoth'})
          // A small JPEG QR can retain hard module edges better with nearest-neighbour upsampling.
          if(!result&&target===1&&raw.width*raw.height<=220000){
            const enlarged=document.createElement('canvas');enlarged.width=focused.width*2;enlarged.height=focused.height*2
            const ectx=enlarged.getContext('2d',{willReadFrequently:true})
            if(ectx){ectx.imageSmoothingEnabled=false;ectx.drawImage(focused,0,0,enlarged.width,enlarged.height)
              const nearest=ectx.getImageData(0,0,enlarged.width,enlarged.height)
              result=decode(nearest.data,nearest.width,nearest.height,{inversionAttempts:'attemptBoth'})}
          }
          if(result){const identity=parseCccdQr(result.data);if(identity)matches.set(JSON.stringify(identity),identity)}
        }
        // Yield between expensive corner passes to keep UI responsive.
        await new Promise<void>(resolve=>setTimeout(resolve,0))
      }
      if(matches.size)return [...matches.values()].slice(0,5)
    }
    return [...matches.values()].slice(0,5)
  }finally{bitmap.close()}
}

// Sequential, cancellable local scan for a fresh Bridge draft. Never contact a server.
export async function scanSharedCccd(files:File[],scan=scanCccdQr,cancelled=()=>false){
  const byFile:QrIdentity[][]=[];let failed=0
  for(const file of files.slice(0,2)){
    if(cancelled())return null
    try{byFile.push(await scan(file))}catch{byFile.push([]);failed++}
    if(cancelled())return null
  }
  const merged=combineQrResults(byFile.flat()),conflict=merged.conflict||merged.rows.length>1
  const hits=byFile.flatMap((rows,i)=>rows.length?[i]:[])
  return {byFile,failed,conflict,identity:!conflict&&merged.rows.length===1?merged.rows[0]:undefined,frontIndex:!conflict&&hits.length===1?hits[0]:undefined}
}
