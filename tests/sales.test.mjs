import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amounts, availableSizes, validateCart, shippingFor } from '../lib/sales.mjs';
const p={nombre:'Real Madrid',precio:90000,tallas:['S','M'],stock:{S:0,M:3}};
const products=new Map([['p',p]]);
test('transferencia descuenta 15% solo de los productos',()=>{
  assert.deepEqual(amounts([{precio:90000,quantity:2}],'transferencia',shippingFor('Manizales')),{subtotal:180000,descuento:27000,domicilio:5000,total:158000});
  assert.equal(amounts([{precio:90000,quantity:1}],'transferencia',shippingFor('Villamaría')).total,84500);
});
test('contraentrega no descuenta y domicilio fijo',()=>{
  assert.equal(amounts([{precio:65000,quantity:1}],'contraentrega',shippingFor('Villamaría')).total,73000);
  assert.equal(shippingFor('Manizales'),5000);assert.equal(shippingFor('Villamaría'),8000);
});
test('precio canónico y cantidad',()=>{
  assert.deepEqual(validateCart([{id:'p',size:'M',quantity:2,precio:1}],products),[{id:'p',nombre:'Real Madrid',size:'M',quantity:2,precio:90000}]);
});
test('agotados, cantidades inválidas y referencias duplicadas',()=>{
  assert.deepEqual(availableSizes(p),['M']);
  for(const lines of [[{id:'p',size:'S',quantity:1}],[{id:'p',size:'M',quantity:4}],[{id:'p',size:'M',quantity:-1}],[{id:'p',size:'M',quantity:2},{id:'p',size:'M',quantity:2}],[{id:'missing',size:'M',quantity:1}]])assert.throws(()=>validateCart(lines,products));
  assert.throws(()=>validateCart([{id:'p',size:'M',quantity:1}],new Map([['p',{...p,stock:undefined}]])));
});
