import { collection, doc, getDocFromServer, runTransaction, serverTimestamp} from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';
import { auth, db } from './firebase';
import { amounts, validateCart, shippingFor } from './sales.mjs';

export async function customerSession() {
  await auth.authStateReady();
  if (!auth.currentUser) return (await signInAnonymously(auth)).user;
  return auth.currentUser;
}
export async function quoteCart(cart) {
  const ids = [...new Set(cart.map(l => l.id))];
  const snaps = await Promise.all(ids.map(id => getDocFromServer(doc(db,'productos',id))));
  const products = new Map(snaps.filter(s => s.exists()).map(s => [s.id,s.data()]));
  return validateCart(cart, products);
}
export async function submitOrder({cart, customer, payment, reference, manual = false, orderId}) {
  const user = manual ? auth.currentUser : await customerSession();
  if (!user) throw Error('Inicia sesión.');
  const lines = await quoteCart(cart);
  if (cart.some((l,i) => l.precio !== lines[i].precio)) throw Error('El precio cambió. Actualiza el carrito antes de continuar.');
  const target = orderId ? doc(db,'pedidos',orderId) : doc(collection(db,'pedidos'));
  const data = { ownerUid: user.uid, customer, payment, reference:reference || '', lines,
    ...amounts(lines,payment, shippingFor(customer.ciudad)), status:'pendiente', createdAt:serverTimestamp() };
  // Idempotency: a retry cannot overwrite an already submitted order.
  await runTransaction(db, async tx => {
    const previous = await tx.get(target);
    if (previous.exists()) return;
    tx.set(target,data);
  });
  return target.id;
}
export async function confirmOrder(id, shipping, paid, issuer) {
  if (!Number.isSafeInteger(shipping) || shipping < 0) throw Error('El domicilio debe ser un valor entero no negativo.');
  const orderRef = doc(db,'pedidos',id);
  return runTransaction(db, async tx => {
    const snap = await tx.get(orderRef);
    if (!snap.exists()) throw Error('Pedido no encontrado.');
    const order = snap.data();
    if (order.status !== 'pendiente') throw Error('Este pedido ya fue procesado.');
    if (!['transferencia','contraentrega','efectivo'].includes(order.payment)) throw Error('Método de pago inválido.');
    if (order.payment === 'transferencia' && !paid) throw Error('Verifica la transferencia antes de confirmar.');
    const refs = [...new Set(order.lines.map(l => l.id))].map(id => doc(db,'productos',id));
    const snaps = await Promise.all(refs.map(r => tx.get(r)));
    const products = new Map(snaps.filter(s => s.exists()).map(s => [s.id,s.data()]));
    const lines = validateCart(order.lines,products);
    if (lines.some((l,i) => l.precio !== order.lines[i].precio)) throw Error('El precio cambió. Cancela el pedido y registra uno nuevo con el precio acordado.');
    if (shippingFor(order.customer.ciudad) && shipping !== shippingFor(order.customer.ciudad)) throw Error('Respeta la tarifa fija del domicilio para esta ciudad.');
    const totals = amounts(lines,order.payment,shipping);
    const deduction = new Map();
    for (const l of lines) {
      if (!deduction.has(l.id)) deduction.set(l.id,{...products.get(l.id).stock});
      deduction.get(l.id)[l.size] -= l.quantity;
    }
    const counter = doc(db,'control','ventas');
    const counterSnap = await tx.get(counter);
    const next = (counterSnap.data()?.last || 0) + 1;
    if (!Number.isSafeInteger(next) || next < 1) throw Error('Consecutivo inválido.');
    const number = 'LS-' + String(next).padStart(6,'0');
    const invoice = { number, issuedAt:serverTimestamp(), issuer, customer:order.customer, lines, payment:order.payment, paid:!!paid, ...totals };
    for (const [pid,stock] of deduction) tx.update(doc(db,'productos',pid),{stock});
    tx.set(counter,{last:next});
    tx.update(orderRef,{status:'confirmado',...totals,lines,invoice,confirmedAt:serverTimestamp()});
    return number;
  });
}
export async function cancelOrder(id) {
  return runTransaction(db, async tx => {
    const target = doc(db,'pedidos',id);
    const s = await tx.get(target);
    if (!s.exists() || s.data().status !== 'pendiente') throw Error('Solo se pueden cancelar pedidos pendientes.');
    tx.update(target,{status:'cancelado',cancelledAt:serverTimestamp()});
  });
}
