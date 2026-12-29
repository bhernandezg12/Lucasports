'use client';
import { useEffect,useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, runTransaction, setDoc, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { amounts, money, cities, shippingFor, availableSizes } from '@/lib/sales.mjs';
import { submitOrder, confirmOrder, cancelOrder, markOrderPaid } from '@/lib/orders';
import { downloadInvoice } from '@/lib/invoice';
import { colombianCostId, costUnits } from '@/lib/finance.mjs';
import { CustomerFields } from './Checkout';

const shell={padding:20,border:'1px solid var(--line)',borderRadius:12,background:'var(--surface)',display:'grid',gap:12};
const inp={padding:10,border:'1px solid var(--line)',borderRadius:8,background:'var(--surface)',color:'var(--ink)',width:'100%'};
const defaultIssuer={name:'',document:'',address:'',phone:'3174721539',email:''};
const defaultBuyer={nombre:'',telefono:'',ciudad:'Venta directa',barrio:'',direccion:'',notas:''};
function inventoryVersion(product) {
  const stock = product.stock ? Object.entries(product.stock).sort(([a], [b]) => a.localeCompare(b)) : null;
  return JSON.stringify([product.tallas ?? null, stock]);
}

function InventoryRow({ product, reload, unitCost, costsReady }) {
  const sizes = [...new Set([
    ...(product.tallas?.length ? product.tallas : availableSizes(product)),
    ...Object.keys(product.stock || {}),
  ])];
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const currentStock = Object.fromEntries(sizes.map(size => [size, product.stock?.[size] ?? 0]));
  const stock = draft?.stock ?? currentStock;
  const cost = draft?.cost ?? String(unitCost ?? '');

  function edit(size, value) {
    setMessage(null);
    setDraft(previous => ({
      ...previous,
      version: previous?.version ?? inventoryVersion(product),
      stock: { ...(previous?.stock ?? currentStock), [size]: value },
    }));
  }

  async function save() {
    if (busy || !costsReady) return;
    const newStock = Object.fromEntries(sizes.map(size => [size, Number(stock[size] ?? 0)]));
    if (Object.values(newStock).some(quantity => !Number.isSafeInteger(quantity) || quantity < 0)) {
      setMessage({ error: true, text: 'Ingresa cantidades enteras iguales o mayores a cero.' });
      return;
    }

    const version = draft?.version ?? inventoryVersion(product);
    setBusy(true);
    setMessage(null);
    try {
      const nextCost = draft?.cost === undefined ? undefined : (cost === '' ? null : costUnits(cost, 'COP'));
      await runTransaction(db, async transaction => {
        const productRef = doc(db, 'productos', product.id);
        const snapshot = await transaction.get(productRef);
        if (!snapshot.exists()) throw Error('El producto ya no existe.');
        if (inventoryVersion(snapshot.data()) !== version) {
          throw Error('El inventario cambió desde que empezaste a editar. Pulsa Restablecer edición para cargar las existencias más recientes.');
        }
        const costRef = doc(db, 'control', colombianCostId(product.id));
        if (nextCost !== undefined) {
          const snapshot = await transaction.get(costRef);
          if ((snapshot.data()?.unitCost ?? null) !== draft.costBaseline) throw Error('El costo cambió. Restablece la edición.');
          transaction.set(costRef, { kind: 'costo_inventario_colombia', unitCost: nextCost });
        }
        transaction.update(productRef, { stock: newStock });
      });
      await reload();
      setDraft(null);
      setMessage({ error: false, text: 'Existencias guardadas.' });
    } catch (error) {
      const text = error.code === 'permission-denied'
        ? 'Firebase rechazó el guardado. Verifica que tu sesión de administrador siga activa.'
        : error.message;
      setMessage({ error: true, text: 'No se guardaron las existencias. ' + text });
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    setMessage(null);
    try {
      await reload();
      setDraft(null);
    } finally {
      setBusy(false);
    }
  }

  return <div style={shell}>
    <div style={{display:'flex',gap:12,alignItems:'center'}}>
      {product.imageUrl&&<img src={product.imageUrl} alt="" style={{width:48,height:60,objectFit:'cover',borderRadius:6}}/>}
      <div><strong>{product.nombre}</strong><p>{product.stock?'Unidades actuales: '+Object.values(product.stock).reduce((a,b)=>a+Number(b),0):'Pendiente de cargar existencias'}</p></div>
    </div>
    <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
      {sizes.map(size => <label key={size} style={{width:75,fontSize:13}}>Talla {size}
        <input type="number" min="0" step="1" aria-label={'Existencias ' + size} style={inp}
          value={stock[size] === '-' ? '' : stock[size] ?? 0} disabled={busy} onChange={event => {
            const { value, validity } = event.target;
            edit(size, validity.badInput ? '-' : value);
          }}/>
      </label>)}
    </div>
    <label style={{display:'grid',gap:4,maxWidth:240}}>
      Costo unitario (COP)
      <input type="number" min="0" step="1" style={inp} value={cost} disabled={busy || !costsReady}
        placeholder="Costo de la prenda" onChange={event => {
          const { value, validity } = event.target;
          setMessage(null);
          setDraft(previous => ({
            ...previous,
            version: previous?.version ?? inventoryVersion(product),
            costBaseline: previous?.cost === undefined ? unitCost ?? null : previous.costBaseline,
            cost: validity.badInput ? 'inválido' : value,
          }));
        }} />
    </label>
    <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
      <button type="button" className="btn-primary" disabled={busy || !costsReady} onClick={save}>Guardar existencias</button>
      <button type="button" className="btn-outline" disabled={busy} onClick={reset}>Restablecer edición</button>
    </div>
    {message && <p role={message.error ? 'alert' : 'status'} style={{color:message.error ? '#b91c1c' : undefined}}>{message.text}</p>}
  </div>;
}
function ManualSale({products}) {
  const [customer,setCustomer]=useState(defaultBuyer),[payment,setPayment]=useState('efectivo'),[lines,setLines]=useState([]);
  const [pid,setPid]=useState(''),[size,setSize]=useState(''),[quantity,setQuantity]=useState('1'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const p=products.find(p=>p.id===pid);
  function add(){
    if(!p||!size||!Number.isSafeInteger(Number(quantity))||Number(quantity)<1)return;
    const existing=lines.find(l=>l.id===pid&&l.size===size);
    setLines(existing?lines.map(l=>l===existing?{...l,quantity:l.quantity+Number(quantity)}:l):[...lines,{id:pid,nombre:p.nombre,size,quantity:Number(quantity),precio:p.precio}]);
  }
  async function save(e){
    e.preventDefault();if(busy||!lines.length)return;setBusy(true);setMessage('');
    try{const id=await submitOrder({cart:lines,customer,payment,manual:true});setMessage('Venta registrada como pendiente: '+id+'. Confírmala en la lista de pedidos.');setLines([]);setCustomer(defaultBuyer);}catch(e){setMessage(e.message);}finally{setBusy(false);}
  }
  return <details style={shell}><summary style={{cursor:'pointer',fontWeight:700}}>+ Registrar venta presencial o por WhatsApp</summary>
    <form onSubmit={save} style={{display:'grid',gap:12,marginTop:12}}>
      <CustomerFields manual value={customer} onChange={setCustomer}/>
      <label>Método de pago<select style={inp} value={payment} onChange={e=>setPayment(e.target.value)}><option value="efectivo">Efectivo</option><option value="contraentrega">Contra entrega</option><option value="transferencia">Transferencia Nu</option></select></label>
      <label>Producto<select style={inp} value={pid} onChange={e=>{setPid(e.target.value);setSize('');}}><option value="">Selecciona</option>{products.filter(p=>p.stock&&p.precio>0).map(p=><option key={p.id} value={p.id}>{p.nombre} — {money(p.precio)}</option>)}</select></label>
      <label>Talla<select style={inp} value={size} onChange={e=>setSize(e.target.value)}><option value="">Selecciona</option>{p&&availableSizes(p).map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Cantidad<input style={inp} min="1" step="1" type="number" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
      <button type="button" className="btn-outline" onClick={add}>Añadir referencia</button>
      {lines.map((l,i)=><div key={i}>{l.nombre} · {l.size} × {l.quantity} — {money(l.precio*l.quantity)} <button type="button" onClick={()=>setLines(lines.filter((_,n)=>n!==i))}>Quitar</button></div>)}
      <strong>Productos: {money(amounts(lines,payment).total)}</strong>
      <button type="submit" className="btn-primary" disabled={busy||!lines.length}>Registrar venta</button>
      {message&&<p role="status">{message}</p>}
    </form></details>;
}
function OrderCard({order,issuer,reload}){
  const [shipping,setShipping]=useState(String(shippingFor(order.customer.ciudad)||order.domicilio||0)),[paid,setPaid]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [extraFees, setExtraFees] = useState('');
  const pending=order.status==='pendiente';
  async function action(confirming){
    if(busy)return;
    if(confirming&&(!issuer.name||!issuer.document||!issuer.address)){setError('Completa los datos del emisor en Facturas antes de confirmar.');return;}
    if(!confirm(confirming?'¿Confirmar venta y descontar el inventario?':'¿Cancelar esta solicitud?'))return;
    setBusy(true);setError('');
    try{if(confirming){await confirmOrder(order.id,Number(shipping),paid,issuer,Number(extraFees || 0));reload();}else await cancelOrder(order.id);}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function receivePayment() {
    setBusy(true);
    setError('');
    try { await markOrderPaid(order.id); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const lines=Array.isArray(order.lines)?order.lines:[];
  return <div style={shell}>
    <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>
      <strong>{order.invoice?.number || order.id}</strong><strong>{order.status.toUpperCase()}</strong>
    </div>
    <p>{order.customer?.nombre} · {order.customer?.telefono} · {order.customer?.ciudad}</p>
    <p>{order.customer?.barrio} {order.customer?.direccion} · {order.customer?.notas}</p>
    {lines.map((l,i)=><p key={i}>{l.nombre} · {l.size} × {l.quantity} — {money(l.precio*l.quantity)}</p>)}
    <p>Pago: {order.payment} {order.reference&&'· Ref. '+order.reference}</p>
    <p>Subtotal {money(order.subtotal)} · Descuento {money(order.descuento)} · Domicilio {money(order.domicilio)}</p>
    <strong>Total: {money(order.total)}</strong>
    {pending&&<div style={{display:'grid',gap:10}}>
      <label>Domicilio confirmado (COP)<input style={inp} type="number" min="0" step="1" disabled={!!shippingFor(order.customer.ciudad)} value={shipping} onChange={e=>setShipping(e.target.value)}/></label>
      <label><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> {order.payment==='transferencia'?'Verifiqué el ingreso de la transferencia en Nu':'Pago recibido (si aplica)'}</label>
      <label>Gastos adicionales opcionales (COP)<input type="number" style={inp} min="0" step="1" value={extraFees}
        onChange={event => setExtraFees(event.target.value)} /></label>
      <button disabled={busy||(order.payment==='transferencia'&&!paid)||shipping===''} className="btn-primary" onClick={()=>action(true)}>Confirmar venta y emitir comprobante</button>
      <button disabled={busy} className="btn-outline" onClick={()=>action(false)}>Cancelar pedido</button>
    </div>}
    {order.status === 'confirmado' && order.invoice && (
      <p>{order.invoice.paid ? 'Pago confirmado' : 'Pago pendiente de confirmar'}</p>
    )}
    {order.status === 'confirmado' && order.invoice && !order.invoice.paid && (
      <button className="btn-outline" disabled={busy} onClick={receivePayment}>Confirmar pago recibido</button>
    )}
    {order.invoice&&<button className="btn-primary" onClick={()=>downloadInvoice(order.invoice).catch(e=>setError(e.message))}>Descargar PDF</button>}
    {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
  </div>;
}
export default function OperationsPanel({tab,productos,reload}){
  const [localCosts, setLocalCosts] = useState(null);
  useEffect(() => {
    if (tab !== 'inventario') return;
    return onSnapshot(query(collection(db, 'control'), where('kind', '==', 'costo_inventario_colombia')),
      snapshot => setLocalCosts(Object.fromEntries(snapshot.docs.map(d => [d.id, d.data().unitCost]))),
      failure => setError(failure.message));
  }, [tab]);
  const [orders,setOrders]=useState([]),[error,setError]=useState(''),[search,setSearch]=useState('');
  const [issuer,setIssuer]=useState(defaultIssuer),[transferKey,setTransferKey]=useState(''),[settingsMsg,setSettingsMsg]=useState('');
  useEffect(()=>{
    getDoc(doc(db,'control','emisor')).then(s=>{if(s.exists())setIssuer({...defaultIssuer,...s.data()});}).catch(e=>setError(e.message));
    getDoc(doc(db,'config','ventas')).then(s=>setTransferKey(s.data()?.transferKey||'')).catch(e=>setError(e.message));
    return onSnapshot(collection(db,'pedidos'),s=>setOrders(s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0))),e=>setError(e.message));
  },[]);
  const match=s=>String(s||'').toLowerCase().includes(search.toLowerCase());
  const pending=orders.filter(o=>o.status==='pendiente'),invoices=orders.filter(o=>o.invoice);
  async function saveSettings(e){e.preventDefault();setSettingsMsg('');try{await setDoc(doc(db,'control','emisor'),issuer);await setDoc(doc(db,'config','ventas'),{transferKey:transferKey.trim()},{merge:true});setSettingsMsg('Configuración guardada.');}catch(e){setSettingsMsg(e.message);}}
  return <div style={{display:'grid',gap:14}}>
    <h2 style={{fontWeight:800,fontSize:24}}>{tab==='inventario'?'Inventario por talla':tab==='pedidos'?'Gestión de pedidos':'Comprobantes y configuración'}</h2>
    {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
    {tab==='inventario'&&<><p>Configura las cantidades reales de cada talla. Una cantidad vacía se guarda como 0. Las ventas confirmadas descuentan las existencias automáticamente.</p><p><strong>{productos.length}</strong> productos · <strong>{productos.filter(p=>!p.stock).length}</strong> sin configurar · <strong>{productos.reduce((a,p)=>a+Object.values(p.stock||{}).reduce((n,v)=>n+Number(v),0),0)}</strong> unidades registradas</p></>}
    {tab==='pedidos'&&<><p>{pending.length} pendientes · {invoices.length} confirmados</p><ManualSale products={productos}/></>}
    {tab==='facturas'&&<details style={shell}><summary style={{cursor:'pointer',fontWeight:700}}>Configurar emisor y llave de pago</summary>
      <form onSubmit={saveSettings} style={{display:'grid',gap:10}}>
        {Object.entries({name:'Nombre del emisor',document:'Identificación',address:'Dirección',phone:'Celular LUCASPORTS',email:'Correo LUCASPORTS'}).map(([k,label])=><label key={k}>{label}<input required style={inp} value={issuer[k]||''} maxLength={150} onChange={e=>setIssuer({...issuer,[k]:e.target.value})}/></label>)}
        <label>Llave Nu (visible en el checkout; déjala vacía para desactivar transferencia)<input style={inp} maxLength={60} value={transferKey} onChange={e=>setTransferKey(e.target.value)}/></label>
        <button className="btn-primary" type="submit">Guardar configuración</button>{settingsMsg&&<p role="status">{settingsMsg}</p>}
      </form><p>Los PDFs son comprobantes comerciales; no constituyen facturas electrónicas DIAN.</p>
    </details>}
    <input style={inp} placeholder={tab==='inventario'?'Buscar producto...':'Buscar por cliente o referencia...'} value={search} onChange={e=>setSearch(e.target.value)}/>
    {tab==='inventario'?productos.filter(p=>match(p.nombre)).map(p=><InventoryRow key={p.id} product={p} reload={reload} costsReady={localCosts !== null} unitCost={localCosts?.[colombianCostId(p.id)]}/>):(tab==='facturas'?invoices:orders).filter(o=>match(o.customer?.nombre)||match(o.id)||match(o.invoice?.number)).map(o=><OrderCard key={o.id} order={o} issuer={issuer} reload={reload}/>)}
  </div>;
}
