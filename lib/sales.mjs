export const cities = ['Manizales', 'Villamaría'];
export const money = n => '$' + Number(n || 0).toLocaleString('es-CO') + ' COP';
export const shippingFor = city => city === 'Manizales' ? 5000 : city === 'Villamaría' ? 8000 : 0;
export const discountRate = 15;
export const availableSizes = product => product.stock && typeof product.stock === 'object'
  ? (product.tallas || Object.keys(product.stock)).filter(size => Number(product.stock[size]) > 0)
  : (product.tallas?.length ? product.tallas : (product.categoria === 'Infantil' ? ['10','12','14','16','18'] : ['S','M','L','XL','XXL']));
export function amounts(lines, payment, shipping = 0) {
  const subtotal = lines.reduce((sum, l) => sum + l.precio * l.quantity, 0);
  const descuento = payment === 'transferencia' ? Math.round(subtotal * discountRate / 100) : 0;
  return { subtotal, descuento, domicilio: shipping, total: subtotal - descuento + shipping };
}
export function validateCart(lines, products) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 20) throw Error('El pedido debe contener entre 1 y 20 referencias.');
  const remaining = new Map();
  return lines.map(l => {
    const p = products.get(l.id);
    if (!p || typeof l.size !== 'string' || !Number.isSafeInteger(l.quantity) || l.quantity < 1 || l.quantity > 100)
      throw Error('El pedido contiene una referencia inválida.');
    if (!Number.isSafeInteger(p.precio) || p.precio <= 0) throw Error(p.nombre + ': precio a consultar por WhatsApp.');
    if (!p.stock || !availableSizes(p).includes(l.size)) throw Error(p.nombre + ': existencias no disponibles o pendientes de configurar. Consulta por WhatsApp.');
    const key = JSON.stringify([l.id,l.size]);
    const left = remaining.has(key) ? remaining.get(key) : p.stock[l.size];
    if (!Number.isSafeInteger(left) || left < l.quantity) throw Error(p.nombre + ': no hay suficientes unidades en talla ' + l.size);
    remaining.set(key, left - l.quantity);
    return { id:l.id, nombre:p.nombre, size:l.size, quantity:l.quantity, precio:p.precio };
  });
}
