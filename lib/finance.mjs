const CURRENCIES = { COP: 1, EUR: 100 };

function units(value, currency, label, minimum = 0) {
  if (!Object.hasOwn(CURRENCIES, currency)) throw Error('Selecciona una moneda válida.');
  const raw = String(value ?? '').trim();
  const pattern = currency === 'COP' ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/;
  if (!pattern.test(raw)) throw Error(label + ': ingresa un valor válido en ' + currency + '.');
  const n = Math.round(Number(raw) * CURRENCIES[currency]);
  if (!Number.isSafeInteger(n) || n < minimum) throw Error(label + ': revisa el importe.');
  return n;
}

export function quantity(value, minimum = 0) {
  const n = Number(value);
  if (String(value ?? '').trim() === '' || !Number.isSafeInteger(n) || n < minimum) {
    throw Error('Ingresa una cantidad entera válida.');
  }
  return n;
}

export function dateKey(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}

export function orderDate(order) {
  const timestamp = order.invoice?.issuedAt ?? order.confirmedAt ?? order.createdAt;
  const date = timestamp?.toDate?.() ?? new Date((timestamp?.seconds ?? NaN) * 1000);
  return Number.isFinite(date.getTime()) ? dateKey(date, 'America/Bogota') : '';
}

export function prepareSale({ label, channel, date, currency, count, revenue, cost, costCurrency, fee, exchangeRate }) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
  if (!day || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    throw Error('Selecciona una fecha válida.');
  }
  const gross = units(revenue, currency, 'Ingreso de la venta', 1);
  const originalCost = units(cost, costCurrency, 'Costo de las prendas');
  const fees = units(fee || '0', currency, 'Gastos de venta');
  const rate = costCurrency === currency || originalCost === 0 ? null : Number(exchangeRate);
  if (rate !== null && (!Number.isFinite(rate) || rate <= 0)) throw Error('Ingresa cuántos COP equivalen a 1 EUR.');
  const factor = rate === null ? 1 : currency === 'COP' ? rate : 1 / rate;
  const cogs = Math.round(originalCost * factor * CURRENCIES[currency] / CURRENCIES[costCurrency]);
  const profit = gross - cogs - fees;
  if (!Number.isSafeInteger(cogs) || !Number.isSafeInteger(profit)) throw Error('Revisa los importes ingresados.');
  return {
    label: label.trim().slice(0, 180), channel, date, currency, count: quantity(count, 1),
    gross, cogs, fees, profit, originalCost, costCurrency, exchangeRate: rate,
  };
}

export function costUnits(value, currency) {
  return units(value, currency, 'Costo unitario');
}

export function costForSale(unitCost, count, currency) {
  const total = unitCost * count;
  if (!Number.isSafeInteger(total)) throw Error('Revisa el costo y la cantidad.');
  return String(total / CURRENCIES[currency]);
}

export function displayMoney(amount, currency) {
  return new Intl.NumberFormat(currency === 'EUR' ? 'es-ES' : 'es-CO', {
    style: 'currency', currency, maximumFractionDigits: currency === 'COP' ? 0 : 2,
  }).format(amount / CURRENCIES[currency]);
}

export const colombianCostId = id => 'costo_co_' + id;

export const orderFinanceId = id => 'fin_pedido_' + id;

export function orderFacts(order) {
  if (order?.status !== 'confirmado' || order.invoice?.paid !== true) return null;
  const invoice = order.invoice;
  const date = orderDate(order);
  if (!date || !Array.isArray(invoice.lines) || !Number.isSafeInteger(invoice.subtotal - invoice.descuento)) return null;
  return {
    label: invoice.number,
    channel: 'Pedido Colombia',
    date,
    currency: 'COP',
    gross: invoice.subtotal - invoice.descuento,
    count: invoice.lines.reduce((sum, line) => sum + line.quantity, 0),
    orderId: order.id,
  };
}

export function reconcileSales(records, orders) {
  const linked = new Map(records.filter(entry => entry.orderId).map(entry => [entry.orderId, entry]));
  const manual = records.filter(entry => !entry.orderId && !entry.voided);
  const invoiced = orders.flatMap(order => {
    const facts = orderFacts(order);
    if (!facts) return [];
    const saved = linked.get(order.id);
    const id = orderFinanceId(order.id);
    const revision = saved?.revision ?? 0;
    const cogs = saved?.cogs ?? null;
    const fees = saved?.fees ?? 0;
    return [{
      ...saved, ...facts, id, revision, cogs, fees,
      profit: cogs === null ? null : facts.gross - cogs - fees,
    }];
  });
  return { active: [...manual, ...invoiced.filter(entry => !entry.voided)], excluded: invoiced.filter(entry => entry.voided) };
}

export function monthlyTotals(sales, month) {
  const initial = () => ({ count: 0, gross: 0, cogs: 0, fees: 0, profit: 0, pendingCost: 0 });
  const totals = { COP: initial(), EUR: initial() };
  const entries = sales.filter(sale => sale.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date));
  for (const sale of entries) {
    const total = totals[sale.currency];
    total.count += sale.count;
    total.gross += sale.gross;
    total.fees += sale.fees;
    if (sale.profit === null) {
      total.pendingCost++;
    } else {
      total.cogs += sale.cogs;
      total.profit += sale.profit;
    }
  }
  return { totals, entries };
}
