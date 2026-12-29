'use client';

import { useEffect, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { costForSale, costUnits, dateKey, displayMoney, monthlyTotals, orderDate, prepareSale, quantity } from '@/lib/finance.mjs';
import styles from './PrivateCommerce.module.css';

const INVENTORY = 'inventario_espana';
const SALE = 'venta_finanzas';
const currencies = ['COP', 'EUR'];
const stockForm = { name: '', size: '', stock: '0', cost: '', currency: 'EUR' };
const dateFor = source => dateKey(new Date(), source === 'wallapop' ? 'Europe/Madrid' : 'America/Bogota');
const saleForm = source => ({
  date: dateFor(source), label: '', itemId: '', orderId: '', count: '1', revenue: '', cost: '',
  currency: source === 'wallapop' ? 'EUR' : 'COP', costCurrency: 'COP', fee: '', exchangeRate: '',
});

function useRecords(kind) {
  const [state, setState] = useState({ records: [], loading: true, error: '' });
  useEffect(() => onSnapshot(
    query(collection(db, 'control'), where('kind', '==', kind)),
    snapshot => setState({ records: snapshot.docs.map(item => ({ ...item.data(), id: item.id })), loading: false, error: '' }),
    () => setState({ records: [], loading: false, error: 'No se pudieron leer los datos privados. Verifica la sesión de administrador.' }),
  ), [kind]);
  return state;
}

function useConfirmedOrders() {
  const [state, setState] = useState({ records: [], error: '' });
  useEffect(() => onSnapshot(
    query(collection(db, 'pedidos'), where('status', '==', 'confirmado')),
    snapshot => setState({ records: snapshot.docs.map(item => ({ ...item.data(), id: item.id })), error: '' }),
    () => setState({ records: [], error: 'No se pudieron consultar los pedidos confirmados.' }),
  ), []);
  return state;
}

function Field({ label, children }) {
  return <label className={styles.field}>{label}{children}</label>;
}

function CurrencySelect({ value, onChange }) {
  return <select value={value} onChange={event => onChange(event.target.value)}>
    {currencies.map(currency => <option key={currency} value={currency}>{currency}</option>)}
  </select>;
}

function MoneyInput({ value, onChange, currency, optional = false }) {
  return <input type="number" min="0" step={currency === 'COP' ? '1' : '0.01'}
    inputMode="decimal" required={!optional} value={value} onChange={event => onChange(event.target.value)} />;
}

function Feedback({ message, error }) {
  return error ? <p role="alert" className={styles.error}>{error}</p> : message ? <p role="status">{message}</p> : null;
}

export function PrivateInventory({ children }) {
  const [country, setCountry] = useState('colombia');
  return <>
    <div className={styles.switch} aria-label="País del inventario" role="group">
      <button type="button" aria-pressed={country === 'colombia'} onClick={() => setCountry('colombia')}>Colombia</button>
      <button type="button" aria-pressed={country === 'espana'} onClick={() => setCountry('espana')}>España · Wallapop</button>
    </div>
    {country === 'colombia' ? children : <SpainInventory />}
  </>;
}

function SpainInventory() {
  const inventory = useRecords(INVENTORY);
  const [form, setForm] = useState(stockForm);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const request = useRef(null);
  const change = (key, value) => setForm(previous => ({ ...previous, [key]: value }));

  function edit(item) {
    request.current = null;
    setError('');
    setMessage('');
    setEditing(item);
    setForm(item ? {
      name: item.name, size: item.size, stock: String(item.stock), currency: item.currency,
      cost: costForSale(item.unitCost, 1, item.currency),
    } : stockForm);
  }

  async function save(event) {
    event.preventDefault();
    if (busy || request.current?.busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const name = form.name.trim();
      const size = form.size.trim();
      if (!name || !size) throw Error('Escribe el nombre y la talla de la prenda.');
      const record = {
        kind: INVENTORY, name, size, stock: quantity(form.stock), currency: form.currency,
        unitCost: costUnits(form.cost, form.currency),
      };
      const ref = editing ? doc(db, 'control', editing.id) : request.current?.ref ?? doc(collection(db, 'control'));
      request.current = { ref, busy: true };
      await runTransaction(db, async transaction => {
        const previous = await transaction.get(ref);
        if (editing && (!previous.exists() || previous.data().revision !== editing.revision)) {
          throw Error('Las existencias cambiaron. Vuelve a seleccionar la prenda antes de editarla.');
        }
        if (!editing && previous.exists()) return;
        transaction.set(ref, { ...record, revision: (editing?.revision ?? 0) + 1, updatedAt: serverTimestamp() });
      });
      edit(null);
      setMessage('Inventario actualizado.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      if (request.current) request.current.busy = false;
      setBusy(false);
    }
  }

  return <section className={styles.stack}>
    <div>
      <h2 className={styles.heading}>Inventario privado de España</h2>
      <p className={styles.hint}>Crea una referencia por prenda y talla. Las existencias de Wallapop se gestionan aquí.</p>
    </div>
    <form className={styles.card + ' ' + styles.stack} onSubmit={save}>
      <h3>{editing ? 'Editar prenda' : 'Agregar prenda'}</h3>
      <fieldset disabled={busy} className={styles.fields}>
        <Field label="Nombre"><input value={form.name} onChange={event => change('name', event.target.value)} required maxLength={120} /></Field>
        <Field label="Talla"><input value={form.size} onChange={event => change('size', event.target.value)} required maxLength={24} /></Field>
        <Field label="Unidades"><input type="number" min="0" step="1" required value={form.stock} onChange={event => change('stock', event.target.value)} /></Field>
        <Field label="Moneda del costo"><CurrencySelect value={form.currency} onChange={value => change('currency', value)} /></Field>
        <Field label="Costo por unidad"><MoneyInput value={form.cost} onChange={value => change('cost', value)} currency={form.currency} /></Field>
      </fieldset>
      <div className={styles.actions}>
        <button type="submit" disabled={busy || inventory.loading || Boolean(inventory.error)}>Guardar prenda</button>
        {editing && <button type="button" disabled={busy} onClick={() => edit(null)}>Cancelar edición</button>}
      </div>
      <Feedback message={message} error={error || inventory.error} />
    </form>
    <div className={styles.card + ' ' + styles.history}>
      <strong>{inventory.records.length} referencias · {inventory.records.reduce((sum, item) => sum + item.stock, 0)} unidades</strong>
      {inventory.loading && <p>Cargando existencias…</p>}
      {inventory.records.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).map(item => (
        <div key={item.id} className={styles.line}>
          <div>
            <strong>{item.name} · {item.size}</strong>
            <p className={styles.hint}>{item.stock} unidades · Costo unitario {displayMoney(item.unitCost, item.currency)}</p>
          </div>
          <div className={styles.actions}>
            <button type="button" disabled={busy} onClick={() => edit(item)}>Editar</button>
          </div>
        </div>
      ))}
    </div>
  </section>;
}

async function saveSale(ref, draft, source, item, order) {
  return runTransaction(db, async transaction => {
    if ((await transaction.get(ref)).exists()) return;
    let entry;
    if (source === 'wallapop') {
      const stockRef = doc(db, 'control', item.id);
      const stock = await transaction.get(stockRef);
      const current = stock.data();
      const count = quantity(draft.count, 1);
      if (current?.kind !== INVENTORY || !Number.isSafeInteger(current.stock) || current.stock < count) {
        throw Error('No hay suficientes unidades para registrar la venta.');
      }
      if (current.unitCost !== item.unitCost || current.currency !== item.currency) {
        throw Error('El costo de la prenda cambió. Revisa el valor actualizado antes de guardar.');
      }
      entry = {
        ...prepareSale({ ...draft, count, label: current.name + ' · ' + current.size, channel: 'Wallapop',
          cost: costForSale(current.unitCost, count, current.currency), costCurrency: current.currency }),
        itemId: item.id,
      };
      transaction.update(stockRef, { stock: current.stock - count, revision: current.revision + 1, updatedAt: serverTimestamp() });
    } else if (source === 'order') {
      const snapshot = await transaction.get(doc(db, 'pedidos', order.id));
      const confirmed = snapshot.data();
      if (confirmed?.status !== 'confirmado' || !confirmed.invoice) throw Error('El pedido debe estar confirmado.');
      const invoice = confirmed.invoice;
      entry = {
        ...prepareSale({ ...draft, channel: 'Pedido Colombia', label: invoice.number,
          date: orderDate(confirmed), count: invoice.lines.reduce((sum, line) => sum + line.quantity, 0),
          revenue: invoice.subtotal - invoice.descuento, currency: 'COP' }),
        orderId: order.id,
      };
    } else {
      entry = prepareSale({ ...draft, channel: 'Venta directa Colombia' });
    }
    transaction.set(ref, { ...entry, kind: SALE, createdAt: serverTimestamp() });
  });
}

export function FinancePanel() {
  const inventory = useRecords(INVENTORY);
  const sales = useRecords(SALE);
  const orders = useConfirmedOrders();
  const [source, setSource] = useState('wallapop');
  const [form, setForm] = useState(() => saleForm('wallapop'));
  const [month, setMonth] = useState(() => dateFor('manual').slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const request = useRef(null);
  const change = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const { totals, entries } = monthlyTotals(sales.records, month);
  const registered = new Set(sales.records.map(sale => sale.orderId).filter(Boolean));
  const availableOrders = orders.records.filter(order => order.invoice && !registered.has(order.id))
    .sort((a, b) => orderDate(b).localeCompare(orderDate(a)));
  const pendingInMonth = availableOrders.filter(record => orderDate(record).slice(0, 7) === month).length;
  const item = inventory.records.find(record => record.id === form.itemId);
  const order = availableOrders.find(record => record.id === form.orderId);
  const offerStock = inventory.records.filter(record => record.stock > 0);
  const currency = source === 'order' ? 'COP' : form.currency;
  const costCurrency = source === 'wallapop' ? item?.currency : form.costCurrency;
  const needsRate = Boolean(costCurrency && costCurrency !== currency &&
    (source === 'wallapop' ? item.unitCost > 0 : Number(form.cost) > 0));

  function selectSource(value) {
    setSource(value);
    setForm(saleForm(value));
    request.current = null;
    setMessage('');
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || request.current?.busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (source === 'wallapop' && !item) throw Error('Selecciona una prenda de España.');
      if (source === 'order' && !order) throw Error('Selecciona un pedido confirmado.');
      if (source === 'manual' && !form.label.trim()) throw Error('Escribe qué prendas vendiste.');
      const ref = order ? doc(db, 'control', 'fin_pedido_' + order.id)
        : request.current?.ref ?? doc(collection(db, 'control'));
      request.current = { ref, busy: true };
      await saveSale(ref, form, source, item, order);
      setMonth((order ? orderDate(order) : form.date).slice(0, 7));
      selectSource(source);
      setMessage('Venta registrada en Finanzas.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      if (request.current) request.current.busy = false;
      setBusy(false);
    }
  }

  return <section className={styles.stack}>
    <div>
      <h2 className={styles.heading}>Finanzas de ventas</h2>
      <p className={styles.hint}>Utilidad por prendas vendidas: ingresos menos costo de las prendas y gastos de la venta.</p>
    </div>

    <div className={styles.card + ' ' + styles.stack}>
      <div className={styles.line}>
        <h3>Resumen mensual</h3>
        <Field label="Mes"><input type="month" value={month} required onChange={event => { if (event.target.value) setMonth(event.target.value); }} /></Field>
      </div>
      {sales.loading ? <p>Cargando ventas…</p> : sales.error ? <Feedback error={sales.error} /> : <>
        <div className={styles.fields}>
          {currencies.map(code => {
            const total = totals[code];
            return <div className={styles.card} key={code}>
              <strong>{code} · {total.count} prendas</strong>
              <dl className={styles.summary}>
                <div><dt>Ingresos</dt><dd>{displayMoney(total.gross, code)}</dd></div>
                <div><dt>Costo de prendas</dt><dd>{displayMoney(total.cogs, code)}</dd></div>
                <div><dt>Gastos de venta</dt><dd>{displayMoney(total.fees, code)}</dd></div>
                <div><dt>Utilidad</dt><dd className={total.profit < 0 ? styles.negative : styles.total}>{displayMoney(total.profit, code)}</dd></div>
              </dl>
            </div>;
          })}
        </div>
        {pendingInMonth > 0 && (
          <p className={styles.hint}>{pendingInMonth} pedidos colombianos de este mes aún sin costo registrado.</p>
        )}
      </>}
    </div>

    <form className={styles.card + ' ' + styles.stack} onSubmit={submit}>
      <h3>Registrar una venta</h3>
      <fieldset className={styles.fields} disabled={busy}>
        <Field label="Origen">
          <select value={source} onChange={event => selectSource(event.target.value)}>
            <option value="wallapop">Wallapop · España</option>
            <option value="order">Pedido confirmado · Colombia</option>
            <option value="manual">Venta directa · Colombia</option>
          </select>
        </Field>
        {source === 'wallapop' && <Field label="Prenda de España">
          <select required value={form.itemId} onChange={event => change('itemId', event.target.value)}>
            <option value="">Selecciona una referencia</option>
            {offerStock.map(record => <option value={record.id} key={record.id}>{record.name} · {record.size} ({record.stock})</option>)}
          </select>
        </Field>}
        {source === 'order' && <Field label="Pedido confirmado">
          <select required value={form.orderId} onChange={event => setForm(previous => ({ ...previous, orderId: event.target.value, cost: '', fee: '', exchangeRate: '' }))}>
            <option value="">Selecciona un pedido</option>
            {availableOrders.map(record => <option value={record.id} key={record.id}>{record.invoice.number} · {orderDate(record)}</option>)}
          </select>
        </Field>}
        {source === 'manual' && <Field label="Prendas o referencia">
          <input required maxLength={180} value={form.label} onChange={event => change('label', event.target.value)} />
        </Field>}
        {source !== 'order' && <>
          <Field label="Fecha de venta"><input type="date" required value={form.date} onChange={event => change('date', event.target.value)} /></Field>
          <Field label="Cantidad"><input type="number" required min="1" max={source === 'wallapop' ? item?.stock : undefined}
            step="1" value={form.count} onChange={event => change('count', event.target.value)} /></Field>
          <Field label="Moneda de la venta"><CurrencySelect value={currency} onChange={value => change('currency', value)} /></Field>
          <Field label={'Ingreso total por prendas (' + currency + ')'}><MoneyInput currency={currency} value={form.revenue} onChange={value => change('revenue', value)} /></Field>
        </>}
        {source !== 'wallapop' && <>
          <Field label="Moneda del costo"><CurrencySelect value={form.costCurrency} onChange={value => change('costCurrency', value)} /></Field>
          <Field label={'Costo total de las prendas (' + form.costCurrency + ')'}><MoneyInput currency={form.costCurrency} value={form.cost} onChange={value => change('cost', value)} /></Field>
        </>}
        <Field label={'Comisiones u otros gastos (' + currency + ')'}><MoneyInput optional currency={currency} value={form.fee} onChange={value => change('fee', value)} /></Field>
        {needsRate && <Field label="Tasa aplicada (COP por 1 EUR)"><input type="number" min="0.0001" step="any"
          inputMode="decimal" required value={form.exchangeRate} onChange={event => change('exchangeRate', event.target.value)} /></Field>}
      </fieldset>
      {source === 'wallapop' && inventory.error && <Feedback error={inventory.error} />}
      {source === 'wallapop' && !inventory.loading && !inventory.error && offerStock.length === 0 && <p className={styles.hint}>Agrega existencias en Inventario → España para registrar una venta.</p>}
      {source === 'wallapop' && item && <p className={styles.hint}>Costo por unidad: {displayMoney(item.unitCost, item.currency)}. El registro descuenta las unidades de España.</p>}
      {source === 'order' && orders.error && <Feedback error={orders.error} />}
      {source === 'order' && order && <p className={styles.hint}>Ingreso por productos: {displayMoney(order.invoice.subtotal - order.invoice.descuento, 'COP')}. El domicilio se excluye del ingreso de prendas.</p>}
      {source === 'manual' && <p className={styles.hint}>Este registro es financiero. Para descontar inventario de Colombia, registra y confirma la venta desde Pedidos.</p>}
      <div className={styles.actions}><button type="submit" disabled={busy || sales.loading || Boolean(sales.error) ||
        (source === 'wallapop' && !item) || (source === 'order' && !order)}>Guardar venta</button></div>
      <Feedback message={message} error={error} />
    </form>

    <div className={styles.card + ' ' + styles.history}>
      <h3>Ventas registradas en el mes</h3>
      {!sales.loading && !sales.error && entries.length === 0 && <p className={styles.hint}>Todavía no hay registros para este mes.</p>}
      {entries.map(sale => <div className={styles.line} key={sale.id}>
        <div>
          <strong>{sale.label}</strong>
          <p className={styles.hint}>{sale.date} · {sale.channel} · {sale.count} prendas</p>
        </div>
        <div>
          <strong className={sale.profit < 0 ? styles.negative : undefined}>Utilidad {displayMoney(sale.profit, sale.currency)}</strong>
          <p className={styles.hint}>Ingreso {displayMoney(sale.gross, sale.currency)} · Costo {displayMoney(sale.cogs, sale.currency)} · Gastos {displayMoney(sale.fees, sale.currency)}</p>
        </div>
      </div>)}
    </div>
  </section>;
}
