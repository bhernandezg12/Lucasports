'use client';

import { useEffect, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { colombianCostId, costForSale, costUnits, dateKey, displayMoney, monthlyTotals, orderFacts, prepareSale, quantity, reconcileSales } from '@/lib/finance.mjs';
import styles from './PrivateCommerce.module.css';

const INVENTORY = 'inventario_espana';
const SALE = 'venta_finanzas';
const currencies = ['COP', 'EUR'];

const dateFor = source => dateKey(new Date(), source === 'wallapop' ? 'Europe/Madrid' : 'America/Bogota');
const saleForm = source => ({
  date: dateFor(source), label: '', itemId: '', count: '1', revenue: '', cost: '',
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

const normalize = value => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const idPart = value => normalize(value).replace(/[%/|]/g, char => encodeURIComponent(char));
const sizeSorter = new Intl.Collator('es', {numeric: true, sensitivity: 'base'});

function organizeStock(records) {
  const groups = new Map();
  for (const record of records) {
    const key = normalize(record.name);
    if (!groups.has(key)) groups.set(key, { key, name: record.name, items: [] });
    groups.get(key).items.push(record);
  }
  for (const group of groups.values()) {
    group.items.sort((a, b) => {
      const standard = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL'];
      const rank = size => {
        const position = standard.indexOf(size.toUpperCase());
        return position < 0 ? standard.length : position;
      };
      return rank(a.size) - rank(b.size) || sizeSorter.compare(a.size, b.size);
    });
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function draftSize(item) {
  return item ? {
    id: item.id, key: item.id, revision: item.revision ?? 0, size: item.size,
    stock: String(item.stock), currency: item.currency, cost: costForSale(item.unitCost, 1, item.currency),
  } : { key: globalThis.crypto?.randomUUID?.() ?? String(Math.random()), size: '', stock: '0', currency: 'EUR', cost: '' };
}

function StockCard({ name, items, creating = false, onCreated, duplicateName, disabled }) {
  const [title, setTitle] = useState('');
  const [draft, setDraft] = useState(() => creating ? [draftSize()] : null);
  const [newCost, setNewCost] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const current = draft ?? items.map(draftSize);
  const defaultName = creating ? title.trim() : name;
  const defaultCost = newCost ?? (items[0] ? draftSize(items[0]) : { cost: '', currency: 'EUR' });
  const hasNewSizes = current.some(row => !row.id);

  function change(key, field, value) {
    setMessage('');
    setDraft(current.map(row => row.key === key ? { ...row, [field]: value } : row));
  }

  function addSize() {
    setMessage('');
    setDraft([...current, draftSize()]);
  }

  function reset() {
    setTitle('');
    setDraft(creating ? [draftSize()] : null);
    setNewCost(null);
    setError('');
    setMessage('');
  }

  async function save(event) {
    event.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!defaultName || !current.length) throw Error('Agrega el nombre de la prenda y al menos una talla.');
      if (creating && duplicateName(defaultName)) throw Error('Esta prenda ya existe. Agrega las tallas desde su tarjeta.');
      const changes = current.map(row => {
        const size = row.size.trim();
        if (!size) throw Error('Escribe la talla de cada fila nueva.');
        if (!row.id && current.filter(other => normalize(other.size) === normalize(size)).length > 1) {
          throw Error('La talla ' + size + ' ya está en esta prenda.');
        }
        const id = row.id ?? ('esp_item|' + idPart(defaultName) + '|' + idPart(size));
        const cost = row.id ? row : defaultCost;
        return {
          ref: doc(db, 'control', id), revision: row.revision ?? 0, existing: Boolean(row.id),
          values: { kind: INVENTORY, name: defaultName, size, stock: quantity(row.stock || '0'),
            currency: cost.currency, unitCost: costUnits(cost.cost, cost.currency) },
        };
      });
      await runTransaction(db, async transaction => {
        const snapshots = await Promise.all(changes.map(row => transaction.get(row.ref)));
        for (let i = 0; i < changes.length; i++) {
          const row = changes[i];
          const previous = snapshots[i].data();
          if (row.existing ? previous?.kind !== INVENTORY || (previous.revision ?? 0) !== row.revision : Boolean(previous)) {
            throw Error('El inventario cambió. Restablece la edición antes de guardar.');
          }
        }
        for (const row of changes) {
          transaction.set(row.ref, { ...row.values, revision: row.revision + 1, updatedAt: serverTimestamp() });
        }
      });
      reset();
      onCreated?.();
      setMessage('Existencias guardadas.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className={styles.card + ' ' + styles.stack} onSubmit={save}>
    {creating ? <Field label="Nombre de la prenda"><input value={title} onChange={event => setTitle(event.target.value)} disabled={busy} required maxLength={120} /></Field>
      : <div><h3>{name}</h3><p className={styles.hint}>Unidades actuales: {items.reduce((sum, item) => sum + item.stock, 0)}</p></div>}
    {hasNewSizes && <fieldset className={styles.fields} disabled={busy}>
      <Field label="Moneda del costo"><CurrencySelect value={defaultCost.currency}
        onChange={currency => setNewCost({ ...defaultCost, currency })} /></Field>
      <Field label={creating ? 'Costo unitario de la prenda' : 'Costo unitario para las tallas nuevas'}>
        <MoneyInput currency={defaultCost.currency} value={defaultCost.cost} onChange={cost => setNewCost({ ...defaultCost, cost })} />
      </Field>
    </fieldset>}
    <fieldset className={styles.sizes} disabled={busy}>
      {current.map(row => <div key={row.key} className={styles.size}>
        {row.id ? <Field label={'Talla ' + row.size}><input type="number" min="0" step="1" value={row.stock}
          onChange={event => change(row.key, 'stock', event.target.value)} /></Field>
          : <>
            <Field label="Nueva talla"><input required maxLength={24} value={row.size} onChange={event => change(row.key, 'size', event.target.value)} /></Field>
            <Field label="Unidades"><input type="number" min="0" step="1" value={row.stock}
              onChange={event => change(row.key, 'stock', event.target.value)} /></Field>
          </>}
        {row.id && <details className={styles.cost}>
          <summary>Costo unitario</summary>
          <Field label="Moneda"><CurrencySelect value={row.currency} onChange={value => change(row.key, 'currency', value)} /></Field>
          <Field label={'Costo (' + row.currency + ')'}><MoneyInput value={row.cost} onChange={value => change(row.key, 'cost', value)} currency={row.currency} optional /></Field>
        </details>}
        {!row.id && <div className={styles.actions}><button type="button" onClick={() => setDraft(current.filter(item => item.key !== row.key))}>Quitar talla</button></div>}
      </div>)}
    </fieldset>
    <div className={styles.actions}>
      <button type="button" disabled={busy || current.length >= 30} onClick={addSize}>Agregar talla</button>
      <button type="submit" disabled={busy || disabled || !current.length || (!creating && !draft)}>Guardar existencias</button>
      {draft && <button type="button" disabled={busy} onClick={reset}>Restablecer edición</button>}
    </div>
    <Feedback message={message} error={error} />
  </form>;
}

function SpainInventory() {
  const inventory = useRecords(INVENTORY);
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState(false);
  const groups = organizeStock(inventory.records);
  return <section className={styles.stack}>
    <div className={styles.line}>
      <div><h2 className={styles.heading}>Inventario privado de España</h2>
        <p className={styles.hint}>{groups.length} referencias · {inventory.records.reduce((sum, item) => sum + item.stock, 0)} unidades</p></div>
      <div className={styles.actions}><button type="button" onClick={() => { setAdding(!adding); setCreated(false); }}>{adding ? 'Cerrar nueva prenda' : 'Agregar prenda'}</button></div>
    </div>
    {inventory.loading && <p>Cargando existencias…</p>}
    <Feedback error={inventory.error} message={created ? 'Prenda guardada.' : ''} />
    {adding && <StockCard items={[]} creating disabled={inventory.loading || Boolean(inventory.error)}
      duplicateName={title => groups.some(group => group.key === normalize(title))}
      onCreated={() => { setAdding(false); setCreated(true); }} />}
    {groups.map(group => <StockCard key={group.key} name={group.name} items={group.items} disabled={Boolean(inventory.error)} />)}
  </section>;
}

async function writeSale(ref, { draft, source, item, editing, product, action = 'save' }) {
  await runTransaction(db, async tx => {
    const snapshot = await tx.get(ref);
    const saved = snapshot.data();
    if (!editing && saved) return;
    if (editing && ((saved?.revision ?? 0) !== (editing.revision ?? 0) ||
      Boolean(saved?.voided) !== Boolean(editing.voided) || (saved && saved.kind !== SALE) ||
      (!saved && !editing.orderId))) {
      throw Error('El registro cambió. Vuelve a abrirlo antes de guardar.');
    }
    const revision = (saved?.revision ?? 0) + 1;
    const audit = { kind: SALE, revision, updatedAt: serverTimestamp() };
    if (!saved) audit.createdAt = serverTimestamp();

    if (editing?.orderId) {
      const order = await tx.get(doc(db, 'pedidos', editing.orderId));
      const facts = orderFacts({ ...order.data(), id: editing.orderId });
      if (!facts) throw Error('El pedido debe estar confirmado y pagado.');
      if (action !== 'save') {
        tx.set(ref, { ...audit, orderId: editing.orderId, voided: action === 'delete' }, { merge: true });
        return;
      }
      const breakdown = prepareSale({ ...draft, ...facts, revenue: facts.gross, cost: draft.cost || '0' });
      if (draft.cost === '') Object.assign(breakdown, { originalCost: null, cogs: null, profit: null });
      tx.set(ref, { ...audit, ...breakdown, orderId: editing.orderId, voided: false }, { merge: true });
      return;
    }

    if (source === 'wallapop') {
      const movements = new Map();
      if (saved) movements.set(saved.itemId, saved.count);
      if (action === 'save') {
        const count = quantity(draft.count, 1);
        if (!item) throw Error('Selecciona una prenda disponible.');
        movements.set(item.id, (movements.get(item.id) ?? 0) - count);
      }
      const stockRefs = [...movements].map(([id, delta]) => ({ id, delta, ref: doc(db, 'control', id) }));
      const stocks = await Promise.all(stockRefs.map(row => tx.get(row.ref)));
      const changes = stockRefs.map((row, index) => {
        const current = stocks[index].data();
        const stock = (current?.stock ?? NaN) + row.delta;
        if (current?.kind !== INVENTORY || !Number.isSafeInteger(stock) || stock < 0) {
          throw Error('Revisa las unidades disponibles en el inventario de España.');
        }
        return { ...row, stock, current };
      });
      if (action === 'save') {
        const selected = changes.find(row => row.id === item.id).current;
        if (selected.currency !== item.currency || selected.unitCost !== item.unitCost) {
          throw Error('El costo de la prenda cambió. Revisa el valor actualizado y guarda de nuevo.');
        }
        const costCurrency = editing ? draft.costCurrency : selected.currency;
        const cost = editing ? draft.cost : costForSale(selected.unitCost, quantity(draft.count, 1), costCurrency);
        const entry = prepareSale({ ...draft, cost, costCurrency, channel: 'Wallapop', label: selected.name + ' · ' + selected.size });
        tx.set(ref, { ...audit, ...entry, itemId: item.id, voided: false }, { merge: true });
      } else {
        tx.update(ref, { ...audit, voided: true });
      }
      for (const row of changes) {
        if (row.delta === 0) continue;
        tx.update(row.ref, { stock: row.stock, revision: (row.current.revision ?? 0) + 1, updatedAt: serverTimestamp() });
      }
      return;
    }

    if (action === 'delete') {
      tx.update(ref, { ...audit, voided: true });
    } else {
      let input = draft;
      if (product && !editing) {
        const snapshot = await tx.get(doc(db, 'control', colombianCostId(product.id)));
        const unitCost = snapshot.data()?.unitCost;
        if (!Number.isSafeInteger(unitCost) || unitCost < 0) throw Error('Guarda el costo unitario en Inventario → Colombia.');
        input = { ...draft, label: product.nombre, costCurrency: 'COP', cost: costForSale(unitCost, quantity(draft.count, 1), 'COP') };
      }
      const entry = prepareSale({ ...input, channel: 'Venta directa Colombia' });
      tx.set(ref, { ...audit, ...entry, voided: false }, { merge: true });
    }
  });
}

function editForm(entry) {
  return {
    date: entry.date, label: entry.label, itemId: entry.itemId ?? '', count: String(entry.count),
    revenue: costForSale(entry.gross, 1, entry.currency),
    cost: entry.originalCost == null ? '' : costForSale(entry.originalCost, 1, entry.costCurrency),
    currency: entry.currency, costCurrency: entry.costCurrency ?? 'COP',
    fee: costForSale(entry.fees, 1, entry.currency), exchangeRate: String(entry.exchangeRate ?? ''),
  };
}

export function FinancePanel({ products = [] }) {
  const inventory = useRecords(INVENTORY);
  const sales = useRecords(SALE);
  const costs = useRecords('costo_inventario_colombia');
  const orders = useConfirmedOrders();
  const [source, setSource] = useState('wallapop');
  const [form, setForm] = useState(() => saleForm('wallapop'));
  const [editing, setEditing] = useState(null);
  const [month, setMonth] = useState(() => dateFor('manual').slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const request = useRef(null);
  const editor = useRef(null);
  const { active, excluded } = reconcileSales(sales.records, orders.records);
  const { totals, entries } = monthlyTotals(active, month);
  const removed = excluded.filter(entry => entry.date.slice(0, 7) === month);
  const item = inventory.records.find(record => record.id === form.itemId);
  const offerStock = inventory.records.filter(record => record.stock > 0 || record.id === editing?.itemId);
  const product = products.find(record => record.id === form.productId);
  const localCost = costs.records.find(record => record.id === colombianCostId(form.productId));
  const currency = source === 'order' ? 'COP' : form.currency;
  const needsManualCost = Boolean(editing) || (source === 'manual' && !product);
  const costCurrency = needsManualCost ? form.costCurrency : source === 'wallapop' ? item?.currency : 'COP';
  const costValue = needsManualCost ? Number(form.cost) : source === 'wallapop' ? item?.unitCost : localCost?.unitCost;
  const needsRate = Boolean(costCurrency && currency !== costCurrency && costValue > 0);

  const change = (key, value) => setForm(previous => ({ ...previous, [key]: value }));

  function reset(target = 'wallapop') {
    request.current = null;
    setSource(target);
    setEditing(null);
    setForm(saleForm(target));
    setMessage('');
    setError('');
  }

  function startEditing(entry) {
    reset(entry.orderId ? 'order' : entry.itemId ? 'wallapop' : 'manual');
    setEditing(entry);
    setForm(editForm(entry));
    editor.current?.scrollIntoView({ block: 'start' });
  }

  function selectItem(value) {
    const next = inventory.records.find(record => record.id === value);
    setForm(previous => ({
      ...previous, itemId: value,
      ...(editing && next ? {
        costCurrency: editing.itemId === value ? editing.costCurrency : next.currency,
        cost: editing.itemId === value
          ? costForSale(Math.round(editing.originalCost * Number(previous.count || 0) / editing.count), 1, editing.costCurrency)
          : costForSale(next.unitCost, Number(previous.count || 0), next.currency),
      } : {}),
    }));
  }

  function changeCount(value) {
    setForm(previous => {
      const nextCount = Number(value);
      if (!editing || !Number.isSafeInteger(nextCount) || nextCount < 1) return { ...previous, count: value };
      if (source === 'wallapop' && item && item.id !== editing.itemId) {
        return { ...previous, count: value, cost: costForSale(item.unitCost, nextCount, item.currency) };
      }
      if (editing.originalCost != null && editing.costCurrency === previous.costCurrency) {
        return { ...previous, count: value, cost: costForSale(Math.round(editing.originalCost * nextCount / editing.count), 1, previous.costCurrency) };
      }
      return { ...previous, count: value };
    });
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (source === 'wallapop' && !item) throw Error('Selecciona una prenda de España.');
      if (source === 'manual' && !product && !form.label.trim()) throw Error('Escribe qué prendas vendiste.');
      if (source === 'manual' && product && !editing && localCost?.unitCost == null) throw Error('Guarda el costo unitario en Inventario → Colombia.');
      const ref = editing ? doc(db, 'control', editing.id) : request.current ?? doc(collection(db, 'control'));
      request.current = ref;
      await writeSale(ref, { draft: form, source, item, editing, product });
      setMonth((editing?.orderId ? editing.date : form.date).slice(0, 7));
      reset(source === 'order' ? 'wallapop' : source);
      setMessage(editing ? 'Cambios guardados en Finanzas.' : 'Venta registrada en Finanzas.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(entry, restoring = false) {
    if (busy) return;
    if (!restoring && !window.confirm(entry.orderId
      ? '¿Quitar este pedido del informe de Finanzas? La factura seguirá disponible.'
      : entry.itemId ? '¿Eliminar esta venta y devolver las unidades al inventario de España?' : '¿Eliminar esta venta de Finanzas?')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await writeSale(doc(db, 'control', entry.id), {
        editing: entry, source: entry.itemId ? 'wallapop' : 'manual', action: restoring ? 'restore' : 'delete',
      });
      if (editing?.id === entry.id) reset();
      setMessage(restoring ? 'Pedido incluido de nuevo en Finanzas.' : 'Venta eliminada del informe.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className={styles.stack}>
    <div>
      <h2 className={styles.heading}>Finanzas de ventas</h2>
      <p className={styles.hint}>Los pedidos pagados aparecen automáticamente en el mes de su factura.</p>
    </div>
    <div className={styles.card + ' ' + styles.stack}>
      <div className={styles.line}><h3>Resumen mensual</h3>
        <Field label="Mes"><input type="month" value={month} onChange={event => { if (event.target.value) setMonth(event.target.value); }} /></Field>
      </div>
      {sales.loading ? <p>Cargando ventas…</p> : sales.error ? <Feedback error={sales.error} /> : (
        <div className={styles.fields}>
          {currencies.map(code => {
            const total = totals[code];
            return <div className={styles.card} key={code}>
              <strong>{code} · {total.count} prendas</strong>
              <dl className={styles.summary}>
                <div><dt>Ingresos</dt><dd>{displayMoney(total.gross, code)}</dd></div>
                <div><dt>Costos registrados</dt><dd>{displayMoney(total.cogs, code)}</dd></div>
                <div><dt>Gastos de venta</dt><dd>{displayMoney(total.fees, code)}</dd></div>
                <div><dt>{total.pendingCost ? 'Utilidad calculada hasta ahora' : 'Utilidad'}</dt>
                  <dd className={total.profit < 0 ? styles.negative : styles.total}>{displayMoney(total.profit, code)}</dd></div>
              </dl>
              {total.pendingCost > 0 && <p className={styles.hint}>Pedidos pendientes de costo: {total.pendingCost}. Sus ingresos están incluidos, su utilidad se calcula al registrar el costo.</p>}
            </div>;
          })}
        </div>
      )}
      {orders.error && <Feedback error={orders.error} />}
    </div>

    <form ref={editor} className={styles.card + ' ' + styles.stack + ' ' + styles.editor} onSubmit={submit}>
      <h3>{editing ? 'Editar venta · ' + editing.label : 'Registrar una venta'}</h3>
      <fieldset className={styles.fields} disabled={busy}>
        {!editing && <Field label="Origen">
          <select value={source} onChange={event => reset(event.target.value)}>
            <option value="wallapop">Wallapop · España</option>
            <option value="manual">Venta directa · Colombia</option>
          </select>
        </Field>}
        {source === 'wallapop' && <Field label="Prenda y talla">
          <select required value={form.itemId} onChange={event => selectItem(event.target.value)}>
            <option value="">Selecciona una referencia</option>
            {offerStock.map(record => <option value={record.id} key={record.id}>{record.name} · {record.size} ({record.stock})</option>)}
          </select>
        </Field>}
        {source === 'manual' && !editing && products.length > 0 && <Field label="Producto de Colombia">
          <select value={form.productId ?? ''} onChange={event => change('productId', event.target.value)}>
            <option value="">Venta sin producto del catálogo</option>
            {products.map(record => <option value={record.id} key={record.id}>{record.nombre}</option>)}
          </select>
        </Field>}
        {source === 'manual' && !product && <Field label="Prendas o referencia">
          <input required maxLength={180} value={form.label} onChange={event => change('label', event.target.value)} />
        </Field>}
        {source !== 'order' && <>
          <Field label="Fecha de venta"><input type="date" required value={form.date} onChange={event => change('date', event.target.value)} /></Field>
          <Field label="Cantidad"><input type="number" required min="1"
            max={source === 'wallapop' && item ? item.stock + (editing?.itemId === item.id ? editing.count : 0) : undefined}
            step="1" value={form.count} onChange={event => changeCount(event.target.value)} /></Field>
          <Field label="Moneda de la venta"><CurrencySelect value={currency} onChange={value => change('currency', value)} /></Field>
          <Field label={'Ingreso total por prendas (' + currency + ')'}><MoneyInput currency={currency} value={form.revenue} onChange={value => change('revenue', value)} /></Field>
        </>}
        {needsManualCost && <>
          <Field label="Moneda del costo"><CurrencySelect value={form.costCurrency} onChange={value => change('costCurrency', value)} /></Field>
          <Field label={'Costo total de las prendas (' + form.costCurrency + ')'}>
            <MoneyInput currency={form.costCurrency} value={form.cost} onChange={value => change('cost', value)} optional={source === 'order'} />
          </Field>
        </>}
        <Field label={'Gastos adicionales opcionales (' + currency + ')'}><MoneyInput optional currency={currency} value={form.fee} onChange={value => change('fee', value)} /></Field>
        {needsRate && <Field label="Tasa aplicada (COP por 1 EUR)"><input type="number" min="0.0001" step="any"
          inputMode="decimal" required value={form.exchangeRate} onChange={event => change('exchangeRate', event.target.value)} /></Field>}
      </fieldset>
      {source === 'wallapop' && inventory.error && <Feedback error={inventory.error} />}
      {source === 'wallapop' && !inventory.loading && !inventory.error && offerStock.length === 0 && <p className={styles.hint}>Agrega existencias en Inventario → España para registrar una venta.</p>}
      {source === 'wallapop' && item && !editing && <p className={styles.hint}>Costo por unidad: {displayMoney(item.unitCost, item.currency)}.</p>}
      {source === 'order' && editing && <p className={styles.hint}>Factura del {editing.date} · Ingreso por prendas {displayMoney(editing.gross, 'COP')}.</p>}
      {source === 'manual' && product && !editing && <p className={styles.hint}>{localCost?.unitCost != null
        ? 'Costo por unidad: ' + displayMoney(localCost.unitCost, 'COP') : 'Guarda el costo unitario en Inventario → Colombia.'}</p>}
      {source === 'manual' && <p className={styles.hint}>Para descontar stock en Colombia, registra y confirma la venta desde Pedidos.</p>}
      <div className={styles.actions}>
        <button type="submit" disabled={busy || sales.loading || Boolean(sales.error) || (source === 'wallapop' && !item)}>Guardar {editing ? 'cambios' : 'venta'}</button>
        {editing && <button type="button" disabled={busy} onClick={() => reset()}>Cancelar edición</button>}
      </div>
      <Feedback error={error} message={message} />
    </form>

    <div className={styles.card + ' ' + styles.history}>
      <h3>Ventas registradas en el mes</h3>
      {!sales.loading && !sales.error && entries.length === 0 && <p className={styles.hint}>Todavía no hay registros para este mes.</p>}
      {entries.map(sale => <div className={styles.line} key={sale.id}>
        <div>
          <strong>{sale.label}</strong>
          <p className={styles.hint}>{sale.date} · {sale.channel} · {sale.count} prendas</p>
          <p className={styles.hint}>Ingreso {displayMoney(sale.gross, sale.currency)} · {sale.cogs == null ? 'Costo pendiente' : 'Costo ' + displayMoney(sale.cogs, sale.currency)} · Gastos {displayMoney(sale.fees, sale.currency)}</p>
        </div>
        <div>
          {sale.profit != null && <strong className={sale.profit < 0 ? styles.negative : undefined}>Utilidad {displayMoney(sale.profit, sale.currency)}</strong>}
          <div className={styles.actions}>
            <button type="button" disabled={busy} onClick={() => startEditing(sale)}>Editar</button>
            <button type="button" disabled={busy} onClick={() => removeEntry(sale)}>Eliminar</button>
          </div>
        </div>
      </div>)}
      {removed.length > 0 && <details><summary>Pedidos excluidos de Finanzas ({removed.length})</summary>
        {removed.map(entry => <div key={entry.id} className={styles.line}>
          <span>{entry.label} · {entry.date}</span>
          <div className={styles.actions}><button type="button" disabled={busy} onClick={() => removeEntry(entry, true)}>Volver a incluir</button></div>
        </div>)}
      </details>}
    </div>
  </section>;
}
