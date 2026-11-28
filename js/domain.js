// Regras da loja, sem acesso a tela nem a armazenamento (testáveis em Node).
// Todas as funções devolvem um estado novo e nunca alteram o recebido.
import { CATALOG, GIFT_ID, GIFT_NAME, SHIRTS_PER_GIFT, ECOBAG_ID, LEGACY_BUNDLES, MANUAL_GIFTS, GIFT_PREFIX } from './catalog.js';

export const VERSION = 2;

export class StoreError extends Error {}

// ---------- dinheiro ----------
export function toCents(value) {
  if (value === null || value === undefined || String(value).trim() === '') return NaN;
  const n = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
export function formatMoney(cents) {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// ---------- estado ----------
const isInt = (n) => Number.isInteger(n) && n >= 0;
const label = (p) => (p.variant ? `${p.name} ${p.variant}` : p.name);
export { label as productLabel };

export function freshState() {
  return { version: VERSION, products: CATALOG.map((p) => ({ ...p })), sales: [] };
}

// Junta produtos salvos com o catálogo: nome e preço vêm do catálogo,
// o estoque vem do que foi salvo. Itens criados no aparelho são mantidos.
function withCatalog(savedProducts) {
  const byId = new Map(savedProducts.map((p) => [p.id, p]));
  const stockOf = (id) => { const s = byId.get(id); return s && isInt(s.stock) ? s.stock : 0; };
  const products = CATALOG.map((c) => ({
    ...c,
    // Versões antigas tinham um estoque separado de ecobags de brinde: soma com o das ecobags.
    stock: stockOf(c.id)
      + (c.id === ECOBAG_ID ? stockOf(GIFT_ID) : 0)
      // Combos que tinham estoque próprio viram adesivos soltos (3 por combo), sem perder nenhum.
      + LEGACY_BUNDLES.filter((b) => b.into === c.id).reduce((n, b) => n + stockOf(b.id) * b.qty, 0),
  }));
  const extras = savedProducts
    .filter((p) => p.custom === true && !CATALOG.some((c) => c.id === p.id))
    .map((p) => ({ id: String(p.id), name: String(p.name), variant: String(p.variant || ''), priceCents: p.priceCents, stock: isInt(p.stock) ? p.stock : 0, category: 'outro', custom: true }));
  return [...products, ...extras];
}

// Aceita a versão 1 (página antiga, preços em reais) e a versão 2.
export function migrate(raw) {
  if (!raw || !Array.isArray(raw.products) || !Array.isArray(raw.sales)) {
    throw new StoreError('Formato de dados não reconhecido.');
  }
  const v1 = raw.version === undefined || raw.version === 1;
  const cents = (o) => (v1 ? Math.round(Number(o.price || 0) * 100) : Number(o.priceCents || 0));
  const products = raw.products.map((p) => ({ ...p, priceCents: cents(p) }));
  const sales = raw.sales.map((s) => {
    const items = (s.items || []).map((i) => ({
      id: String(i.id), name: String(i.name), variant: String(i.variant || ''),
      qty: Number(i.qty) || 0, priceCents: cents(i), gift: !!i.gift,
      subtotalCents: Number.isFinite(i.subtotalCents) ? i.subtotalCents : (Number(i.qty) || 0) * cents(i),
    }));
    const totalCents = v1 ? Math.round(Number(s.total || 0) * 100) : Number(s.totalCents || 0);
    return {
      id: String(s.id || `v1-${s.date}-${totalCents}`),
      date: String(s.date), payment: String(s.payment || ''), device: String(s.device || 'Aparelho principal'),
      imported: !!s.imported, totalCents, items,
    };
  });
  return { version: VERSION, products: withCatalog(products), sales };
}

// ---------- carrinho ----------
// Preço de uma linha: produtos com `bundle` saem mais baratos a cada grupo completo.
export function linePrice(product, qty) {
  const full = product.priceCents * qty;
  const b = product.bundle;
  if (!b) return { subtotalCents: full, discountCents: 0 };
  const sub = Math.floor(qty / b.qty) * b.priceCents + (qty % b.qty) * product.priceCents;
  return { subtotalCents: sub, discountCents: full - sub };
}

export function cartSummary(state, cart) {
  const lines = [];
  for (const [key, qty] of Object.entries(cart)) {
    if (!(qty > 0)) continue;
    const gift = key.startsWith(GIFT_PREFIX) ? MANUAL_GIFTS.find((g) => GIFT_PREFIX + g.productId === key) : null;
    const product = state.products.find((p) => p.id === (gift ? gift.productId : key));
    if (!product) continue;
    if (gift) lines.push({ key, product, qty, gift: true, giftName: gift.name, subtotalCents: 0, discountCents: 0 });
    else lines.push({ key, product, qty, gift: false, ...linePrice(product, qty) });
  }
  const shirts = lines.reduce((n, l) => n + (!l.gift && l.product.category === 'camisa' ? l.qty : 0), 0);
  return {
    lines,
    totalCents: lines.reduce((n, l) => n + l.subtotalCents, 0),
    discountCents: lines.reduce((n, l) => n + l.discountCents, 0),
    shirts,
    gifts: Math.floor(shirts / SHIRTS_PER_GIFT),
  };
}

// Quanto de cada estoque o carrinho consome (inclui as ecobags de brinde).
export function demand(state, cart) {
  const s = cartSummary(state, cart);
  const need = new Map();
  for (const l of s.lines) need.set(l.product.id, (need.get(l.product.id) || 0) + l.qty);
  if (s.gifts) need.set(ECOBAG_ID, (need.get(ECOBAG_ID) || 0) + s.gifts);
  return need;
}

// Quantas unidades a mais deste produto ainda cabem no carrinho.
export function available(state, cart, id) {
  const pid = id.startsWith(GIFT_PREFIX) ? id.slice(GIFT_PREFIX.length) : id;
  if (pid !== id && !MANUAL_GIFTS.some((g) => g.productId === pid)) return 0;
  const p = state.products.find((x) => x.id === pid);
  if (!p) return 0;
  let n = p.stock - (demand(state, cart).get(pid) || 0);
  // Cada 3ª camisa puxa uma ecobag de brinde: confere se ela existe.
  while (n > 0 && demandFits(state, { ...cart, [id]: (cart[id] || 0) + n }) === false) n -= 1;
  return Math.max(0, n);
}

function demandFits(state, cart) {
  for (const [id, qty] of demand(state, cart)) {
    const p = state.products.find((x) => x.id === id);
    if (!p || p.stock < qty) return false;
  }
  return true;
}

export function canAdd(state, cart, id) {
  return available(state, cart, id) > 0;
}

// ---------- operações ----------
export function applySale(state, cart, { payment, device, now = new Date(), id }) {
  const summary = cartSummary(state, cart);
  if (!summary.lines.length) throw new StoreError('Adicione produtos antes de concluir.');
  const take = demand(state, cart);
  for (const [sid, qty] of take) {
    const p = state.products.find((x) => x.id === sid);
    if (!p || p.stock < qty) {
      throw new StoreError(sid === ECOBAG_ID && summary.gifts
        ? `Ecobags insuficientes: esta venda precisa de ${qty} (com ${summary.gifts} de brinde) e há ${p ? p.stock : 0}.`
        : `Estoque insuficiente: ${p ? label(p) : sid} (precisa de ${qty}, há ${p ? p.stock : 0}).`);
    }
  }
  const products = state.products.map((p) => (take.has(p.id) ? { ...p, stock: p.stock - take.get(p.id) } : p));
  const items = summary.lines.map((l) => (l.gift
    ? { id: l.product.id, name: l.giftName, variant: l.product.variant, qty: l.qty, priceCents: 0, subtotalCents: 0, gift: true }
    : { id: l.product.id, name: l.product.name, variant: l.product.variant, qty: l.qty, priceCents: l.product.priceCents, subtotalCents: l.subtotalCents, gift: false }));
  if (summary.gifts) items.push({ id: GIFT_ID, name: GIFT_NAME, variant: '', qty: summary.gifts, priceCents: 0, subtotalCents: 0, gift: true });
  const sale = { id, date: now.toISOString(), payment, device, imported: false, totalCents: summary.totalCents, items };
  return { state: { ...state, products, sales: [...state.sales, sale] }, sale };
}

export function adjustStock(state, id, action, qty) {
  const p = state.products.find((x) => x.id === id);
  if (!p) throw new StoreError('Escolha um produto.');
  if (!Number.isInteger(qty) || qty < 0 || (action !== 'set' && qty < 1)) throw new StoreError('Digite uma quantidade válida.');
  let stock;
  if (action === 'add') stock = p.stock + qty;
  else if (action === 'subtract') {
    if (qty > p.stock) throw new StoreError('A quantidade não pode ser maior que o estoque disponível.');
    stock = p.stock - qty;
  } else if (action === 'set') stock = qty;
  else throw new StoreError('Ação inválida.');
  return { ...state, products: state.products.map((x) => (x.id === id ? { ...x, stock } : x)) };
}

export function addCustomItem(state, name, priceCents, id) {
  const clean = String(name || '').trim();
  if (!clean || !Number.isFinite(priceCents) || priceCents < 0) throw new StoreError('Informe o nome e um preço válido.');
  if (state.products.some((p) => p.name.toLowerCase() === clean.toLowerCase() && !p.variant)) throw new StoreError('Já existe um item com esse nome.');
  const product = { id, name: clean, variant: '', priceCents, stock: 0, category: 'outro', custom: true };
  return { ...state, products: [...state.products, product] };
}

// Junta vendas de outro aparelho só para o relatório: não mexe no estoque deste aparelho.
export function mergeSales(state, incoming) {
  const other = migrate(incoming);
  const known = new Set(state.sales.map((s) => s.id));
  const added = other.sales.filter((s) => !known.has(s.id)).map((s) => ({ ...s, imported: true }));
  const sales = [...state.sales, ...added].sort((a, b) => a.date.localeCompare(b.date));
  return { state: { ...state, sales }, added: added.length };
}

// ---------- relatório ----------
const dayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function group(list, keyOf, init, add) {
  const m = new Map();
  for (const x of list) { const k = keyOf(x); if (!m.has(k)) m.set(k, init()); add(m.get(k), x); }
  return m;
}

export function buildReport(sales) {
  const items = sales.flatMap((s) => s.items);
  const sum = (o, s) => { o.count += 1; o.totalCents += s.totalCents; };
  const zero = () => ({ count: 0, totalCents: 0 });
  const byProduct = group(items.filter((i) => !i.gift), (i) => (i.variant ? `${i.name} ${i.variant}` : i.name),
    () => ({ qty: 0, totalCents: 0 }), (o, i) => { o.qty += i.qty; o.totalCents += i.subtotalCents; });
  return {
    totalCents: sales.reduce((n, s) => n + s.totalCents, 0),
    count: sales.length,
    units: items.filter((i) => !i.gift).reduce((n, i) => n + i.qty, 0),
    gifts: items.filter((i) => i.gift).reduce((n, i) => n + i.qty, 0),
    byGift: [...group(items.filter((i) => i.gift), (i) => (i.id === GIFT_ID ? 'Ecobag (3 camisas)' : i.name), () => ({ qty: 0 }), (o, i) => { o.qty += i.qty; })],
    byPayment: [...group(sales, (s) => s.payment, zero, sum)].sort((a, b) => b[1].totalCents - a[1].totalCents),
    byDay: [...group(sales, (s) => dayKey(s.date), zero, sum)].sort((a, b) => a[0].localeCompare(b[0])),
    byDevice: [...group(sales, (s) => s.device, zero, sum)],
    byProduct: [...byProduct].sort((a, b) => b[1].qty - a[1].qty || a[0].localeCompare(b[0])),
  };
}

export function toCSV(sales) {
  const money = (c) => (c / 100).toFixed(2).replace('.', ',');
  const rows = [['Data', 'Aparelho', 'Pagamento', 'Produto', 'Tamanho', 'Quantidade', 'Brinde', 'Valor unitário', 'Subtotal', 'Venda']];
  for (const s of sales) for (const i of s.items) {
    rows.push([new Date(s.date).toLocaleString('pt-BR'), s.device, s.payment, i.name, i.variant, i.qty, i.gift ? 'Sim' : 'Não', money(i.priceCents), money(i.subtotalCents), s.id]);
  }
  rows.push([]);
  rows.push(['TOTAL FATURADO', '', '', '', '', '', '', '', money(sales.reduce((n, s) => n + s.totalCents, 0)), '']);
  return '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
}

// ---------- sincronização: registros (eventos) ----------
// O estado é reconstruído aplicando os registros em ordem. Ao reaplicar, nada é recusado:
// os registros contam o que de fato aconteceu (mesmo que dois aparelhos vendam a última peça).
const LEGACY_STOCK = { combo: { id: 'adesivo', qty: 3 } };

function bump(products, id, delta) {
  const map = LEGACY_STOCK[id];
  const target = map ? map.id : id;
  const mult = map ? map.qty : 1;
  return products.map((p) => (p.id === target ? { ...p, stock: p.stock + delta * mult } : p));
}

export function applyEvent(state, e) {
  switch (e.type) {
    case 'snapshot':
      return migrate(e.state);
    case 'sale': {
      if (state.sales.some((s) => s.id === e.sale.id)) return state;
      const sale = migrate({ version: VERSION, products: [], sales: [e.sale] }).sales[0];
      let products = state.products;
      for (const i of sale.items) products = bump(products, i.gift && i.id === GIFT_ID ? ECOBAG_ID : i.id, -i.qty);
      return { ...state, products, sales: [...state.sales, sale] };
    }
    case 'stock': {
      const p = state.products.find((x) => x.id === e.productId);
      if (!p) return state;
      const qty = Number(e.qty) || 0;
      const stock = e.action === 'set' ? qty : p.stock + (e.action === 'add' ? qty : -qty);
      return { ...state, products: state.products.map((x) => (x.id === p.id ? { ...x, stock } : x)) };
    }
    case 'item': {
      if (state.products.some((p) => p.id === e.product.id)) return state;
      const p = e.product;
      return { ...state, products: [...state.products, { id: String(p.id), name: String(p.name), variant: '', priceCents: Number(p.priceCents) || 0, stock: 0, category: 'outro', custom: true }] };
    }
    default:
      return state;
  }
}

export function fold(events, base = freshState()) {
  return events.reduce(applyEvent, base);
}
