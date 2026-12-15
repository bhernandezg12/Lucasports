// Creates a downloadable multi-page PDF using the existing store logo.
// No third-party service receives the buyer's data.
import { money } from './sales.mjs';
const encoder = new TextEncoder();
const bytes = str => encoder.encode(str);
function jpegBytes(canvas) {
  const data = atob(canvas.toDataURL('image/jpeg',0.92).split(',')[1]);
  return Uint8Array.from(data, c => c.charCodeAt(0));
}
function pdfFromImages(images) {
  const pieces = [], offsets = [0];
  let length = 0;
  const push = part => { const b = typeof part === 'string' ? bytes(part) : part; pieces.push(b); length += b.length; };
  const obj = (id, data) => { offsets[id]=length; push(id+' 0 obj\n'); for (const p of data) push(p); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1,['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2,['<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>']);
  images.forEach((img,i)=>{
    const page = 3+i*3, image=page+1, content=page+2;
    obj(page,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 '+image+' 0 R >> >> /Contents '+content+' 0 R >>']);
    obj(image,['<< /Type /XObject /Subtype /Image /Width 1190 /Height 1684 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+img.length+' >>\nstream\n',img,'\nendstream']);
    const commands='q\n595 0 0 842 0 0 cm\n/Im0 Do\nQ\n';
    obj(content,['<< /Length '+bytes(commands).length+' >>\nstream\n'+commands+'endstream']);
  });
  const xref=length;
  push('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  offsets.slice(1).forEach(o=>push(String(o).padStart(10,'0')+' 00000 n \n'));
  push('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
  return new Blob(pieces,{type:'application/pdf'});
}
function wrap(ctx,text,width) {
  const lines=[]; let line='';
  for (const char of String(text || '')) {
    if (char==='\n' || ctx.measureText(line+char).width>width) { lines.push(line); line=char==='\n'?'':char; }
    else line+=char;
  }
  if(line) lines.push(line);
  return lines;
}
export async function downloadInvoice(invoice) {
  if (!invoice?.number) throw Error('El comprobante aún no está disponible.');
  const logo = new Image();
  logo.src='/logo.png';
  try { await logo.decode(); } catch { /* brand text remains available */ }
  const pages=[];
  // At most 8 entries/page; long descriptions and labels are wrapped.
  const groups=[];
  for(let i=0;i<invoice.lines.length;i+=8) groups.push(invoice.lines.slice(i,i+8));
  const date = invoice.issuedAt?.toDate?.() || new Date();
  for(const [idx,lines] of groups.entries()){
    const canvas=document.createElement('canvas'); canvas.width=1190; canvas.height=1684;
    const c=canvas.getContext('2d');
    c.fillStyle='#ffffff'; c.fillRect(0,0,1190,1684);
    const draw=(value,x,y,size=28,color='#202124',bold=false,align='left')=>{
      c.font=(bold?'bold ':'')+size+'px Arial, sans-serif'; c.fillStyle=color; c.textAlign=align; c.fillText(String(value??''),x,y);
    };
    const rule=(y)=>{c.fillStyle='#e3e5e7';c.fillRect(64,y,1062,2);};
    const block=(value,x,y,width,size=25,max=4)=>{
      c.font=size+'px Arial'; const arr=wrap(c,value,width).slice(0,max); arr.forEach((l,i)=>draw(l,x,y+i*(size+6),size)); return y+arr.length*(size+6);
    };
    c.fillStyle='#111827'; c.fillRect(0,0,1190,16);
    if(logo.complete&&logo.naturalWidth){const scale=Math.min(160/logo.naturalWidth,120/logo.naturalHeight);c.drawImage(logo,64,52,logo.naturalWidth*scale,logo.naturalHeight*scale);}
    draw('LUCASPORTS',245,94,42,'#111827',true);
    draw('Comprobante de venta',1126,89,34,'#111827',true,'right');
    draw(invoice.number,1126,132,29,'#111827',true,'right');
    draw(date.toLocaleDateString('es-CO',{timeZone:'America/Bogota'}),1126,169,23,'#6b7280',false,'right');
    rule(198);
    draw('EMISOR',64,239,23,'#6b7280',true); draw('CLIENTE',610,239,23,'#6b7280',true);
    block([invoice.issuer?.name || 'LUCASPORTS',invoice.issuer?.document,invoice.issuer?.address,invoice.issuer?.phone,invoice.issuer?.email].filter(Boolean).join('\n'),64,278,520,25,6);
    block([invoice.customer.nombre,invoice.customer.telefono,invoice.customer.ciudad+' · '+invoice.customer.barrio,invoice.customer.direccion].join('\n'),610,278,515,25,6);
    const pay=invoice.payment==='transferencia'?'Transferencia Nu':invoice.payment==='efectivo'?'Efectivo':'Contra entrega';
    draw('Método: '+pay+'  |  '+(invoice.paid?'Pago verificado':'Pendiente de pago'),64,492,26,'#111827',true);
    c.fillStyle='#111827';c.fillRect(64,525,1062,58);
    draw('PRODUCTO / TALLA',82,563,24,'#ffffff',true);
    draw('CANT.',740,563,24,'#ffffff',true,'right');
    draw('UNITARIO',925,563,24,'#ffffff',true,'right');
    draw('IMPORTE',1105,563,24,'#ffffff',true,'right');
    let y=625;
    for (const line of lines) {
      block(line.nombre+' · '+line.size,82,y,540,24,3);
      draw(line.quantity,740,y,25,'#111827',false,'right');
      draw(money(line.precio).replace(' COP',''),925,y,25,'#111827',false,'right');
      draw(money(line.precio*line.quantity).replace(' COP',''),1105,y,25,'#111827',true,'right');
      rule(y+66); y+=90;
    }
    if(idx===groups.length-1) {
      y=Math.max(y+22,1360);
      for (const [label,value] of [['Subtotal',invoice.subtotal],['Descuento',-invoice.descuento],['Domicilio',invoice.domicilio],['TOTAL',invoice.total]]) {
        const isTotal=label==='TOTAL';
        draw(label,680,y,25,'#111827',isTotal); draw(money(value),1126,y,26,'#111827',isTotal,'right'); y+=45;
      }
    }
    rule(1560); draw('Gracias por comprar en lucasportsmzl.com',64,1600,23,'#6b7280');
    draw('Página '+(idx+1)+' de '+groups.length,1126,1600,23,'#6b7280',false,'right');
    draw('Documento comercial. No acredita facturación electrónica DIAN.',64,1634,20,'#6b7280');
    pages.push(jpegBytes(canvas));
  }
  const url=URL.createObjectURL(pdfFromImages(pages)); const link=document.createElement('a');
  link.href=url; link.download=invoice.number+'.pdf'; link.click(); setTimeout(()=>URL.revokeObjectURL(url),30000);
}
