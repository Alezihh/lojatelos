import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, passwordOk } from '../api/_lib/handler.js';
import { memoryStore, redisFromEnv, redisDiagnosis, storeFromEnv } from '../api/_lib/store.js';
import { freshState, applySale, adjustStock, fold, migrate } from '../js/domain.js';

const PASS = 'senha-teste';
const stockOf = (s, id) => s.products.find((p) => p.id === id).stock;
const ev = (id, type, extra = {}) => ({ id, type, at: '2026-11-28T15:00:00.000Z', device: 'A', ...extra });

// ---------- API ----------
test('API exige senha e configuração', async () => {
  const store = memoryStore();
  assert.equal((await handle({ method: 'GET', query: {} }, { store: null, password: PASS }))[0], 503);
  assert.equal((await handle({ method: 'GET', query: {} }, { store, password: '' }))[0], 503);
  assert.equal((await handle({ method: 'GET', auth: 'Bearer errada', query: {} }, { store, password: PASS }))[0], 401);
  assert.equal((await handle({ method: 'GET', query: {} }, { store, password: PASS }))[0], 401);
  assert.equal(passwordOk(PASS, PASS), true);
  assert.equal(passwordOk('', ''), false);
});

test('API grava cada registro uma vez e devolve em ordem', async () => {
  const store = memoryStore();
  const call = (method, extra) => handle({ method, auth: `Bearer ${PASS}`, query: {}, ...extra }, { store, password: PASS });
  const a = ev('stock-aaaa', 'stock', { productId: 'eco', action: 'add', qty: 1 });
  const b = ev('stock-bbbb', 'stock', { productId: 'eco', action: 'add', qty: 2 });
  let [st, body] = await call('POST', { body: { events: [a, b, a] } });
  assert.equal(st, 200);
  assert.deepEqual(body.accepted.map((x) => x.duplicate), [false, false, true]);
  [st, body] = await call('GET', { query: { after: '1' } });
  assert.deepEqual(body.events.map((e) => [e.id, e.seq]), [['stock-bbbb', 2]]);
  assert.equal(body.last, 2);
  assert.equal((await call('POST', { body: { events: [{ id: 'x', type: 'stock' }] } }))[0], 400);
  assert.equal((await call('POST', { body: { events: [ev('hack-1234', 'apagar')] } }))[0], 400);
  assert.equal((await call('DELETE', {}))[0], 405);
});

// ---------- registros ----------
test('reaplicar registros reproduz estoque e vendas', () => {
  const s0 = adjustStock(freshState(), 'luzeiros_M', 'set', 3);
  const { sale } = applySale(s0, { luzeiros_M: 3 }, { payment: 'Pix', device: 'A', id: 'v-1', now: new Date('2026-11-28T15:00:00Z') });
  const s = fold([
    ev('st-1', 'stock', { productId: 'luzeiros_M', action: 'set', qty: 3 }),
    ev('sa-1', 'sale', { sale }),
    ev('sa-1b', 'sale', { sale }), // mesma venda reenviada: não duplica
  ]);
  assert.equal(stockOf(s, 'luzeiros_M'), 0);
  assert.equal(stockOf(s, 'eco'), 19, 'brinde saiu das ecobags');
  assert.equal(s.sales.length, 1);
});

test('restauração substitui tudo e vendas antigas de combo descontam adesivos', () => {
  const backup = { products: [{ id: 'adesivo', price: 5, stock: 30 }], sales: [] };
  const comboSale = { id: 'v-old', date: '2026-11-27T10:00:00Z', payment: 'Pix', totalCents: 1200, items: [{ id: 'combo', name: 'Combo 3 Adesivos', variant: '', qty: 1, priceCents: 1200 }] };
  const s = fold([ev('x-1', 'stock', { productId: 'eco', action: 'set', qty: 0 }), ev('snap-1', 'snapshot', { state: backup }), ev('sa-old', 'sale', { sale: comboSale })]);
  assert.equal(stockOf(s, 'adesivo'), 27);
  assert.equal(stockOf(s, 'eco'), 0, 'snapshot zera o que não estava na cópia');
  assert.equal(s.sales[0].totalCents, 1200);
});

// ---------- dois aparelhos ----------
function fakeBrowser(store) {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  let online = true;
  const fetchImpl = async (url, opts) => {
    if (!online) throw new TypeError('Failed to fetch');
    const u = new URL(url, 'https://caixa.test');
    const [status, body] = await handle({
      method: opts.method, auth: opts.headers.Authorization,
      query: Object.fromEntries(u.searchParams), body: opts.body ? JSON.parse(opts.body) : undefined,
    }, { store, password: PASS });
    return { status, ok: status < 400, json: async () => body };
  };
  return { mem, fetchImpl, setOnline: (v) => { online = v; } };
}

test('venda feita num aparelho aparece no outro, inclusive feita sem internet', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  const { createSync } = await import('../js/sync.js');
  const store = memoryStore();
  const devices = ['pc', 'celular'].map(() => {
    const b = fakeBrowser(store);
    const sync = createSync({ onChange() {}, onStatus() {}, fetchImpl: b.fetchImpl });
    return { b, sync, ls: globalThis.localStorage };
  });
  const use = (d) => { globalThis.localStorage = d.ls; return d.sync; };
  const [pc, cel] = devices;

  use(pc); await assert.rejects(pc.sync.login('errada'));
  use(pc); await pc.sync.login(PASS);
  use(cel); await cel.sync.login(PASS);

  // PC envia os dados antigos (cópia local) para o banco
  use(pc); pc.sync.record(ev('snap-pc', 'snapshot', { state: migrate({ products: [{ id: 'bottom', price: 5, stock: 30 }], sales: [] }) }));
  await pc.sync.syncNow();
  use(cel); await cel.sync.syncNow();
  assert.equal(stockOf(use(cel).state(), 'bottom'), 30);

  // Celular sem internet vende 6 bottons
  cel.b.setOnline(false);
  const s = use(cel).state();
  const { sale } = applySale(s, { bottom: 6 }, { payment: 'Pix', device: 'celular', id: 'v-cel' });
  use(cel); cel.sync.record(ev('sale-cel', 'sale', { sale }));
  await cel.sync.syncNow();
  assert.equal(stockOf(use(cel).state(), 'bottom'), 24, 'vale na hora no celular');
  use(pc); await pc.sync.syncNow();
  assert.equal(stockOf(use(pc).state(), 'bottom'), 30, 'PC ainda não sabe');

  // Internet volta: celular envia, PC recebe
  cel.b.setOnline(true);
  use(cel); await cel.sync.syncNow();
  use(pc); await pc.sync.syncNow();
  assert.equal(stockOf(use(pc).state(), 'bottom'), 24);
  assert.equal(use(pc).state().sales.length, 1);
  assert.equal(JSON.parse(cel.ls.getItem('telos-cloud-pending')).length, 0, 'fila do celular esvaziou');

  // Reenviar não duplica
  use(cel); await cel.sync.syncNow();
  use(pc); await pc.sync.syncNow();
  assert.equal(use(pc).state().sales.length, 1);
});

test('acha o banco com ou sem prefixo nos nomes', () => {
  assert.ok(redisFromEnv({ KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 't' }));
  assert.ok(redisFromEnv({ STORAGE_KV_REST_API_URL: 'https://x', STORAGE_KV_REST_API_TOKEN: 't' }));
  assert.ok(redisFromEnv({ UPSTASH_REDIS_REST_URL: 'https://x', UPSTASH_REDIS_REST_TOKEN: 't' }));
  assert.equal(redisFromEnv({ REDIS_URL: 'redis://x' }), null);
  assert.ok(storeFromEnv({ REDIS_URL: 'redis://x' }), 'Redis comum também serve');
  assert.ok(storeFromEnv({ STORAGE_REDIS_URL: 'redis://x' }));
  assert.equal(redisDiagnosis({ REDIS_URL: 'redis://x' }), 'ok');
  assert.match(redisDiagnosis({}), /Nenhum banco/);
});

test('reaplicar venda com bottom de brinde desconta bottons, não ecobags', async () => {
  const { applySale: sell } = await import('../js/domain.js');
  const s0 = adjustStock(adjustStock(freshState(), 'bottom', 'set', 5), 'eco', 'set', 5);
  const { sale } = sell(s0, { eco: 1, 'brinde:bottom': 1 }, { payment: 'Pix', device: 'A', id: 'v-g' });
  const s = fold([ev('a', 'stock', { productId: 'bottom', action: 'set', qty: 5 }), ev('b', 'stock', { productId: 'eco', action: 'set', qty: 5 }), ev('c', 'sale', { sale })]);
  assert.equal(stockOf(s, 'bottom'), 4);
  assert.equal(stockOf(s, 'eco'), 4);
});
