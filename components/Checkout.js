'use client';
import { useEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { customerSession, quoteCart, submitOrder } from '@/lib/orders';
import { amounts, cities, money, shippingFor } from '@/lib/sales.mjs';
import { downloadInvoice } from '@/lib/invoice';

const empty = {nombre:'',telefono:'',ciudad:'Manizales',barrio:'',direccion:'',notas:''};
const fieldStyle = {width:'100%',padding:12,border:'1px solid var(--line)',borderRadius:8,background:'var(--surface)',color:'var(--ink)'};
const wa = msg => 'https://wa.me/573174721539?text='+encodeURIComponent(msg);
export function CustomerFields({value,onChange,manual=false}) {
  const field=(key,label,type='text',maxLength=120,required=true)=> <label style={{display:'grid',gap:5,fontSize:13}}>{label}
    <input style={fieldStyle} type={type} maxLength={maxLength} required={required} value={value[key]} onChange={e=>onChange({...value,[key]:e.target.value})}/>
  </label>;
  return <div style={{display:'grid',gap:12}}>
    {field('nombre','Nombre y apellidos')}
    {field('telefono','Celular / WhatsApp','tel',30,!manual)}
    <label style={{display:'grid',gap:5,fontSize:13}}>Ciudad
      <select style={fieldStyle} value={value.ciudad} onChange={e=>onChange({...value,ciudad:e.target.value})}>{cities.map(c=><option key={c}>{c}</option>)}{manual&&<option>Venta directa</option>}<option>Otra ciudad</option></select>
    </label>
    {value.ciudad!=='Otra ciudad' && value.ciudad!=='Venta directa' && <>{field('barrio','Barrio','text',100)}{field('direccion','Dirección completa','text',200)}</>}
    {field('notas','Indicaciones adicionales (opcional)','text',300,false)}
  </div>;
}
export default function Checkout({cart,clearCart}) {
  const [customer,setCustomer]=useState(empty);
  const [payment,setPayment]=useState('contraentrega');
  const [reference,setReference]=useState('');
  const [transferKey,setTransferKey]=useState('');
  const [accepted,setAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [quotation,setQuotation]=useState(null);
  const quote=quotation?.cart===cart?quotation.lines:null;
  const orderRef=useRef(null);
  const [orderId,setOrderId]=useState('');
  const local=cities.includes(customer.ciudad);
  useEffect(()=>{getDoc(doc(db,'config','ventas')).then(s=>setTransferKey(s.data()?.transferKey || '')).catch(()=>{});},[]);
  useEffect(()=>{
    let active=true;
    quoteCart(cart).then(lines=>{if(active){setQuotation({cart,lines});setError('');}}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[cart]);
  const totals=amounts(quote||cart,payment,local?shippingFor(customer.ciudad):0);
  const priceChanged=quote&&cart.some((l,i)=>l.precio!==quote[i].precio);
  async function submit(e){
    e.preventDefault(); if(busy||!local||!accepted||!quote)return;
    if(payment==='transferencia'&&!transferKey)return;
    if(customer.nombre.trim().length<2 || customer.telefono.trim().length<7 || customer.barrio.trim().length<1 || customer.direccion.trim().length<4){setError('Revisa nombre, teléfono, barrio y dirección.');return;}
    setBusy(true);setError('');
    try{
      if(!orderRef.current)orderRef.current=doc(collection(db,'pedidos')).id;
      const id=await submitOrder({cart:quote,customer:Object.fromEntries(Object.entries(customer).map(([k,v])=>[k,v.trim()])),payment,reference,orderId:orderRef.current});
      try {localStorage.setItem('lucasports-last-order',id);} catch {}
      setOrderId(id);clearCart();window.location.assign('/pedido/'+id);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  if(orderId)return <a href={'/pedido/'+orderId}>Consultar pedido registrado</a>;
  const whatsapp=wa('Hola Lucasports, quiero coordinar este pedido:\n'+cart.map(l=>l.nombre+' · '+l.size+' × '+l.quantity).join('\n')+'\nCiudad: '+customer.ciudad);
  return <form onSubmit={submit} style={{display:'grid',gap:16,background:'var(--surface)',border:'1px solid var(--line)',padding:20,borderRadius:14}}>
    <h2 style={{fontWeight:800,fontSize:'1.2rem'}}>Datos de entrega</h2>
    <CustomerFields value={customer} onChange={setCustomer}/>
    {!local ? <p>Para otras ciudades, coordina el envío por WhatsApp.</p> : <>
      <h3 style={{fontWeight:700}}>Método de pago</h3>
      <label><input type="radio" name="payment" checked={payment==='contraentrega'} onChange={()=>setPayment('contraentrega')}/> Pago contra entrega</label>
      {transferKey && <label><input type="radio" name="payment" checked={payment==='transferencia'} onChange={()=>setPayment('transferencia')}/> Transferencia Nu · 15% de descuento en productos</label>}
      {payment==='transferencia' && <div style={{padding:14,background:'#f3e8ff',color:'#581c87',borderRadius:8}}>
        <strong>Llave Nu: {transferKey}</strong>
        <button type="button" style={{marginLeft:8,textDecoration:'underline'}} onClick={()=>navigator.clipboard.writeText(transferKey).catch(()=>setError('Copia la llave manualmente.'))}>Copiar</button>
        <p>Total a transferir: {money(totals.total)}. Registra primero el pedido y contacta a la tienda para confirmar disponibilidad antes de transferir. Luego envía tu comprobante por WhatsApp; verificaremos el abono.</p>
        <label>Referencia de transferencia (opcional)<input style={fieldStyle} maxLength={120} value={reference} onChange={e=>setReference(e.target.value)}/></label>
      </div>}
      <div style={{display:'grid',gap:6,fontSize:14}}>
        <span>Productos: {money(totals.subtotal)}</span><span>Descuento: {money(totals.descuento)}</span><span>Domicilio: {money(totals.domicilio)}</span>
        <strong style={{fontSize:20}}>Total: {money(totals.total)}</strong>
      </div>
      {priceChanged&&<p role="alert">Se actualizaron uno o más precios según el catálogo actual. Revisa el total antes de confirmar.</p>}
      <label style={{fontSize:13}}><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} required/> Autorizo el uso de mis datos para gestionar el pedido, contacto y entrega.</label>
      <button type="submit" className="btn-primary" disabled={busy||!quote||!accepted}>{busy?'Registrando...':'Registrar pedido'}</button>
      <p style={{fontSize:12,color:'var(--muted)'}}>Disponibilidad sujeta a confirmación. El comprobante se habilita cuando la tienda confirme tu venta.</p>
    </>}
    {error&&local&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
    <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn-whatsapp">Pedir por WhatsApp</a>
  </form>;
}
export function OrderTracking({id}) {
  const [order,setOrder]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let stop,active=true;
    customerSession().then(()=>{
      if(!active)return;
      stop=onSnapshot(doc(db,'pedidos',id),s=>{if(s.exists())setOrder(s.data());else setError('Pedido no encontrado.');},()=>setError('Abre este pedido desde el mismo navegador en que lo registraste.'));
    }).catch(()=>setError('No fue posible consultar el pedido.'));
    return()=>{active=false;stop?.();};
  },[id]);
  return <div style={{padding:'120px 20px 60px',maxWidth:680,margin:'auto',minHeight:'65vh'}}>
    <h1 style={{fontSize:30,fontWeight:800}}>Seguimiento del pedido</h1>
    <p style={{overflowWrap:'anywhere',marginBottom:20}}>Referencia: {id}</p>
    {error&&<p role="alert">{error}</p>}
    {!order&&!error&&<p>Consultando...</p>}
    {order&&<div style={{display:'grid',gap:16}}>
      <strong style={{fontSize:22}}>{order.status==='confirmado'?'Pedido confirmado':order.status==='cancelado'?'Pedido cancelado':'Pendiente de confirmación'}</strong>
      {order.lines.map((l,i)=><p key={i}>{l.nombre} · {l.size} × {l.quantity} — {money(l.precio*l.quantity)}</p>)}
      <strong>Total: {money(order.total)}</strong>
      {order.invoice&&<button className="btn-primary" onClick={()=>downloadInvoice(order.invoice).catch(e=>setError(e.message))}>Descargar comprobante PDF</button>}
      {order.status==='pendiente'&&<a className="btn-whatsapp" target="_blank" rel="noopener noreferrer" href={wa('Hola Lucasports, registré el pedido '+id+(order.payment==='transferencia'?', quiero confirmar disponibilidad o enviar el comprobante de transferencia.':', quedo atento a la confirmación.'))}>Contactar / enviar comprobante por WhatsApp</a>}
      <p>Conserva esta página en el mismo navegador para consultar tu pedido.</p>
    </div>}
  </div>;
}
