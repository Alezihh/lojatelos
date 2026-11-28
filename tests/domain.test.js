import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshState, migrate, cartSummary, canAdd, applySale, adjustStock, addCustomItem,
  mergeSales, buildReport, toCSV, toCents, StoreError, available,
} from '../js/domain.js';

const stockOf = (s, id) => s.products.find((p) => p.id === id).stock;
const withStock = (s, pairs) => pairs.reduce((st, [id, n]) => adjustStock(st, id, 'set', n), s);
const opts = (id = 'v-1', date = '2026-11-28T15:00:00Z') => ({ payment: 'Pix', device: 'A', id, now: new Date(date) });

test('estado novo tem as camisas lançadas', () => {
  const s = freshState();
  assert.equal(stockOf(s, 'luzeiros_M'), 3);
  assert.equal(stockOf(s, 'umcomele_G'), 1);
  assert.equal(stockOf(s, 'eco'), 20);
  assert.equal(stockOf(s, 'cartela'), 9);
  assert.equal(stockOf(s, 'adesivo'), 47);
  assert.equal(stockOf(s, 'bottom'), 30);
  assert.equal(s.products.some((p) => p.id === 'eco_gift'), false);
});

test('estoque antigo de ecobags de brinde é somado às ecobags', () => {
  const s = migrate({ products: [{ id: 'eco', price: 25, stock: 4 }, { id: 'eco_gift', price: 0, stock: 6 }], sales: [] });
  assert.equal(stockOf(s, 'eco'), 10);
  assert.equal(stockOf(migrate(s), 'eco'), 10, 'não soma duas vezes');
});

test('migra dados da página antiga sem perder estoque nem vendas', () => {
  const v1 = {
    products: [
      { id: 'luzeiros_M', name: 'Camisa Luzeiros', variant: 'M', price: 87, stock: 2 },
      { id: 'custom_1', name: 'Chaveiro', variant: '', price: 7.5, stock: 4, custom: true },
    ],
    sales: [{ date: '2026-11-26T12:00:00.000Z', payment: 'Pix', total: 94.5, items: [
      { id: 'luzeiros_M', name: 'Camisa Luzeiros', variant: 'M', qty: 1, price: 87, gift: false },
      { id: 'custom_1', name: 'Chaveiro', variant: '', qty: 1, price: 7.5, gift: false },
    ] }],
  };
  const s = migrate(v1);
  assert.equal(stockOf(s, 'luzeiros_M'), 2);
  assert.equal(stockOf(s, 'cristo_M'), 0, 'produto que não estava salvo começa em 0, não no padrão');
  const custom = s.products.find((p) => p.id === 'custom_1');
  assert.equal(custom.priceCents, 750);
  assert.equal(custom.stock, 4);
  assert.equal(s.sales[0].totalCents, 9450);
  assert.ok(s.sales[0].id);
  assert.deepEqual(migrate(s), s, 'migrar de novo não muda nada');
});

test('rejeita arquivo que não é cópia de segurança', () => {
  assert.throws(() => migrate({ foo: 1 }), StoreError);
  assert.throws(() => migrate(null), StoreError);
});

test('venda baixa estoque e dá 1 ecobag a cada 3 camisas', () => {
  let s = withStock(freshState(), [['luzeiros_M', 5], ['eco', 2]]);
  const cart = { luzeiros_M: 3, cristo_G: 1 };
  assert.equal(cartSummary(s, cart).gifts, 1);
  const { state, sale } = applySale(s, cart, opts());
  assert.equal(stockOf(state, 'luzeiros_M'), 2);
  assert.equal(stockOf(state, 'cristo_G'), 0);
  assert.equal(stockOf(state, 'eco'), 1);
  assert.equal(sale.totalCents, 4 * 8700);
  assert.equal(sale.items.find((i) => i.gift).qty, 1);
  assert.equal(stockOf(s, 'luzeiros_M'), 5, 'estado antigo não é alterado');
});

test('venda falha inteira se faltar estoque ou brinde', () => {
  const s = withStock(freshState(), [['luzeiros_M', 3], ['eco', 0]]);
  assert.throws(() => applySale(s, { luzeiros_M: 3 }, opts()), /Ecobags insuficientes/);
  assert.throws(() => applySale(s, { luzeiros_M: 4 }, opts()), /insuficiente/);
  assert.throws(() => applySale(s, {}, opts()), /Adicione/);
});

test('não deixa pôr no carrinho mais do que o estoque, nem o brinde', () => {
  const s = freshState();
  assert.equal(canAdd(s, { umcomele_G: 0 }, 'umcomele_G'), true);
  assert.equal(canAdd(s, { umcomele_G: 1 }, 'umcomele_G'), false);
  const e = adjustStock(s, 'eco', 'set', 2);
  assert.equal(canAdd(e, { luzeiros_M: 3, eco: 0 }, 'eco'), true, '1 vai de brinde, sobra 1');
  assert.equal(canAdd(e, { luzeiros_M: 3, eco: 1 }, 'eco'), false, 'a outra está reservada para o brinde');
});

test('ajuste de estoque valida quantidade', () => {
  const s = freshState();
  assert.equal(stockOf(adjustStock(s, 'eco', 'add', 10), 'eco'), 30);
  assert.equal(stockOf(adjustStock(s, 'luzeiros_M', 'set', 0), 'luzeiros_M'), 0);
  assert.throws(() => adjustStock(s, 'luzeiros_M', 'subtract', 4), StoreError);
  assert.throws(() => adjustStock(s, 'eco', 'add', 1.5), StoreError);
  assert.throws(() => adjustStock(s, 'eco', 'add', 0), StoreError);
});

test('preço aceita vírgula e rejeita lixo', () => {
  assert.equal(toCents('12,50'), 1250);
  assert.equal(toCents('0.1'), 10);
  assert.ok(Number.isNaN(toCents('abc')));
  assert.ok(Number.isNaN(toCents('')));
  assert.ok(Number.isNaN(toCents('-1')));
  const s = addCustomItem(freshState(), ' Caneca ', 3000, 'custom_x');
  assert.equal(s.products.at(-1).name, 'Caneca');
  assert.throws(() => addCustomItem(s, 'caneca', 100, 'custom_y'), /Já existe/);
});

test('juntar vendas de outro aparelho não duplica e não mexe no estoque', () => {
  let a = withStock(freshState(), [['eco', 5]]);
  a = applySale(a, { eco: 1 }, opts('a1')).state;
  let b = withStock(freshState(), [['eco', 5]]);
  b = applySale(b, { eco: 2 }, { ...opts('b1'), device: 'B' }).state;
  const once = mergeSales(a, b);
  assert.equal(once.added, 1);
  assert.equal(once.state.sales.length, 2);
  assert.equal(stockOf(once.state, 'eco'), 4);
  assert.equal(mergeSales(once.state, b).added, 0, 'juntar de novo não duplica');
  // Juntar de volta no B não traz a venda dele mesmo duplicada
  assert.equal(mergeSales(b, once.state).added, 1);
});

test('relatório soma por pagamento, dia, produto e aparelho', () => {
  let s = withStock(freshState(), [['eco', 15], ['luzeiros_M', 3]]);
  s = applySale(s, { eco: 2 }, opts('1', '2026-11-28T15:00:00Z')).state;
  s = applySale(s, { luzeiros_M: 3 }, { ...opts('2', '2026-11-29T15:00:00Z'), payment: 'Dinheiro' }).state;
  const r = buildReport(s.sales);
  assert.equal(r.totalCents, 5000 + 26100);
  assert.equal(r.units, 5);
  assert.equal(r.gifts, 1);
  assert.deepEqual(r.byPayment.map(([k]) => k), ['Dinheiro', 'Pix']);
  assert.equal(r.byDay.length, 2);
  assert.deepEqual(r.byProduct[0], ['Camisa Luzeiros M', { qty: 3, totalCents: 26100 }]);
  const csv = toCSV(s.sales);
  assert.match(csv, /"TOTAL FATURADO".*"311,00"/);
});

test('adesivo: R$ 5 cada, a cada 3 sai R$ 12', () => {
  const s = withStock(freshState(), [['adesivo', 10]]);
  const total = (n) => cartSummary(s, { adesivo: n }).totalCents;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(total), [500, 1000, 1200, 1700, 2200, 2400, 2900]);
  assert.equal(cartSummary(s, { adesivo: 4 }).discountCents, 300);
  const { state, sale } = applySale(s, { adesivo: 4, eco: 1 }, opts());
  assert.equal(sale.totalCents, 1700 + 2500);
  assert.equal(stockOf(state, 'adesivo'), 6);
  const r = buildReport(state.sales);
  assert.equal(r.byProduct.find(([k]) => k === 'Adesivo Unidade')[1].totalCents, 1700, 'relatório usa o valor com desconto');
  assert.equal(r.totalCents, r.byProduct.reduce((n, [, v]) => n + v.totalCents, 0));
  assert.match(toCSV(state.sales), /"Adesivo Unidade";"";"4";"Não";"5,00";"17,00"/);
  assert.equal(s.products.some((p) => p.id === 'combo'), false);
});

test('combos que tinham estoque próprio viram adesivos soltos', () => {
  const s = migrate({ version: 2, products: [{ id: 'adesivo', priceCents: 500, stock: 10 }, { id: 'combo', priceCents: 1200, stock: 2 }], sales: [] });
  assert.equal(stockOf(s, 'adesivo'), 16);
  assert.equal(s.products.some((p) => p.id === 'combo'), false);
  assert.equal(stockOf(migrate(s), 'adesivo'), 16, 'não converte duas vezes');
});

test('3ª camisa só entra se houver ecobag para o brinde', () => {
  const s = withStock(freshState(), [['luzeiros_M', 3], ['eco', 0]]);
  assert.equal(available(s, { luzeiros_M: 2 }, 'luzeiros_M'), 0);
});

test('bottom de brinde: sai do estoque de bottons, valor zero, conta como brinde', () => {
  const s = withStock(freshState(), [['bottom', 3], ['eco', 5]]);
  const cart = { eco: 1, 'brinde:bottom': 1, bottom: 1 };
  const sum = cartSummary(s, cart);
  assert.equal(sum.totalCents, 2500 + 500);
  assert.equal(available(s, cart, 'bottom'), 1, 'o brinde ocupa um bottom');
  assert.equal(available(s, cart, 'brinde:bottom'), 1);
  assert.equal(available(s, {}, 'brinde:adesivo'), 0, 'só os brindes previstos');
  const { state, sale } = applySale(s, cart, opts());
  assert.equal(stockOf(state, 'bottom'), 1);
  const g = sale.items.find((i) => i.gift);
  assert.deepEqual([g.id, g.name, g.priceCents, g.subtotalCents], ['bottom', 'Bottom de brinde', 0, 0]);
  const r = buildReport(state.sales);
  assert.equal(r.units, 2, 'brinde não conta como item vendido');
  assert.equal(r.gifts, 1);
  assert.deepEqual(r.byGift, [['Bottom de brinde', { qty: 1 }]]);
  assert.equal(r.byProduct.find(([k]) => k === 'Bottom')[1].qty, 1);
});
