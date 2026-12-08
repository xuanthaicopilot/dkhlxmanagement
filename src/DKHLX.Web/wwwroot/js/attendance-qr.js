'use strict';

// QR Model 2, version 10-L, byte mode, mask 0. Render locally so the signed link
// does not leave DKHLX when staff display or print a code.
function attendanceQr(value) {
    const payload=new TextEncoder().encode(value);
    if(payload.length>271)throw new Error('Liên kết quá dài để tạo QR.');
    const dataBits=[];
    const append=(list,n,bits)=>{for(let i=bits-1;i>=0;i--)list.push((n>>>i)&1);};
    append(dataBits,4,4);append(dataBits,payload.length,16);
    for(const byte of payload)append(dataBits,byte,8);
    append(dataBits,0,Math.min(4,274*8-dataBits.length));
    while(dataBits.length%8)dataBits.push(0);
    const bytes=[];
    for(let i=0;i<dataBits.length;i+=8)bytes.push(dataBits.slice(i,i+8).reduce((a,b)=>2*a+b,0));
    for(let pad=0;bytes.length<274;pad++)bytes.push(pad%2?0x11:0xEC);

    const multiply=(x,y)=>{
        let out=0;
        for(let i=7;i>=0;i--){out=(out<<1)^((out>>>7)*0x11D);out^=((y>>>i)&1)*x;}
        return out;
    };
    const sizeEcc=18, divisor=Array(sizeEcc).fill(0);
    divisor[sizeEcc-1]=1;
    for(let root=1,n=0;n<sizeEcc;n++,root=multiply(root,2)){
        for(let j=0;j<sizeEcc;j++)divisor[j]=multiply(divisor[j],root)^(divisor[j+1]??0);
    }
    const blocks=[], checks=[];
    let offset=0;
    for(const amount of [68,68,69,69]){
        const block=bytes.slice(offset,offset+=amount);
        const check=Array(sizeEcc).fill(0);
        for(const byte of block){
            const factor=byte^check.shift();check.push(0);
            for(let i=0;i<sizeEcc;i++)check[i]^=multiply(divisor[i],factor);
        }
        blocks.push(block);checks.push(check);
    }
    const bits=[];
    for(const group of [blocks,checks]){
        for(let j=0;j<Math.max(...group.map(x=>x.length));j++){
            for(const block of group)if(j<block.length)append(bits,block[j],8);
        }
    }

    const size=57, modules=Array.from({length:size},()=>Array(size).fill(null));
    const mark=(x,y,dark)=>{if(x>=0&&x<size&&y>=0&&y<size)modules[y][x]=dark;};
    for(let i=0;i<size;i++){mark(6,i,i%2===0);mark(i,6,i%2===0);}
    for(const [x,y] of [[3,3],[size-4,3],[3,size-4]]){
        for(let dx=-4;dx<=4;dx++)for(let dy=-4;dy<=4;dy++){
            const distance=Math.max(Math.abs(dx),Math.abs(dy));mark(x+dx,y+dy,distance!==2&&distance!==4);
        }
    }
    for(const x of [6,28,50])for(const y of [6,28,50]){
        if(x===6&&y!==28||x===50&&y===6)continue;
        for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++){
            mark(x+dx,y+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
        }
    }
    const bit=(value,n)=>((value>>>n)&1)!==0;
    const format=0x77C4;
    for(let i=0;i<6;i++)mark(8,i,bit(format,i));
    mark(8,7,bit(format,6));mark(8,8,bit(format,7));mark(7,8,bit(format,8));
    for(let i=9;i<15;i++)mark(14-i,8,bit(format,i));
    for(let i=0;i<8;i++)mark(size-1-i,8,bit(format,i));
    for(let i=8;i<15;i++)mark(8,size-15+i,bit(format,i));
    mark(8,size-8,true);
    // BCH version information for version 10.
    const version=0x0A4D3;
    for(let i=0;i<18;i++){
        const x=size-11+i%3,y=Math.floor(i/3);
        mark(x,y,bit(version,i));mark(y,x,bit(version,i));
    }
    let i=0;
    for(let edge=size-1;edge>=1;edge-=2){
        if(edge===6)edge=5;
        for(let n=0;n<size;n++){
            const y=(edge+1&2)===0?size-1-n:n;
            for(let x=edge;x>edge-2;x--)if(modules[y][x]===null)mark(x,y,Boolean(bits[i++])!==((x+y)%2===0));
        }
    }
    const canvas=el('canvas','qr-attendance');
    const scale=6, margin=4;
    canvas.width=canvas.height=(size+2*margin)*scale;
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Mã QR điểm danh');
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='black';
    modules.forEach((row,y)=>row.forEach((dark,x)=>{
        if(dark)ctx.fillRect((x+margin)*scale,(y+margin)*scale,scale,scale);
    }));
    return canvas;
}
