import { PAYMENTS } from './catalog.js';
import {
  StoreError, formatMoney as money, toCents, productLabel, migrate,
  cartSummary, canAdd, available, applySale, adjustStock, addCustomItem, mergeSales, buildReport, toCSV,
} from './domain.js';
import { loadState, saveState, readSnapshots, snapshotState, getDevice, setDeviceName, newId, requestPersistence } from './storage.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const loaded = loadState();
let state = loaded.state;
let locked = !!loaded.locked;
let device = getDevice();
let cart = {};
let fileMode = null; // 'merge' | 'restore'

// ---------- salvar ----------
function commit(next) {
  if (locked) throw new StoreError('O app está travado para proteger os dados salvos. Restaure uma cópia de segurança.');
  try {
    saveState(next);
  } catch {
    throw new StoreError('Não foi possível salvar neste navegador (sem espaço ou modo privado). Nada foi alterado.');
  }
  state = next;
}

function say(el, text, ok = true) {
  const node = $(el);
  node.textContent = text;
  node.className = `msg ${ok ? 'ok' : 'err'}`;
  clearTimeout(node._t);
  if (ok && text) node._t = setTimeout(() => { node.textContent = ''; }, 4000);
}

function guard(el, fn) {
  try { fn(); } catch (e) {
    if (e instanceof StoreError) say(el, e.message, false);
    else { console.error(e); say(el, 'Algo deu errado. Nada foi alterado.', false); }
  }
}

function banner(text) {
  $('banner').textContent = text || '';
  $('banner').classList.toggle('hidden', !text);
}

// ---------- tela: vender ----------
// Atalho de combo: para cada produto com preço por grupo (ex.: 3 adesivos por R$ 12),
// um botão que põe o grupo inteiro no carrinho. Não é um produto: o estoque é o do item.
const bundled = () => state.products.filter((p) => p.bundle);
const comboName = (p) => `Combo ${p.bundle.qty} ${p.name.replace(/ Unidade$/, '')}s`;
const combosFree = (p) => Math.floor(available(state, cart, p.id) / p.bundle.qty);

function renderProducts() {
  const combos = bundled().map((p) => `<button class="product combo" data-combo="${esc(p.id)}" ${combosFree(p) ? '' : 'disabled'}>
      <b>${esc(comboName(p))}</b>
      <span>${p.bundle.qty} por ${money(p.bundle.priceCents)} · Disponível: ${combosFree(p)}</span>
    </button>`);
  $('products').innerHTML = state.products.map((p) => {
    const inCart = cart[p.id] || 0;
    return `<button class="product" data-add="${esc(p.id)}" ${canAdd(state, cart, p.id) ? '' : 'disabled'}>
      <b>${esc(productLabel(p))}</b>
      <span>${money(p.priceCents)} · Disponível: ${available(state, cart, p.id)}</span>
      ${inCart ? `<span class="incart"> · ${inCart} no carrinho</span>` : ''}
    </button>`;
  }).concat(combos).join('');
}

// Põe `count` grupos de `step` unidades; só entra grupo completo. Devolve quantos grupos entraram.
function addUnits(id, count, step = 1) {
  let done = 0;
  while (done < count && available(state, cart, id) >= step) { cart[id] = (cart[id] || 0) + step; done += 1; }
  return done;
}

function renderAddSelect() {
  const sel = $('addProduct');
  const keep = sel.value;
  const free = (p) => available(state, cart, p.id);
  sel.innerHTML = '<option value="">Escolha o produto…</option>' + state.products.map((p) =>
    `<option value="${esc(p.id)}" ${free(p) ? '' : 'disabled'}>${esc(productLabel(p))} — ${money(p.priceCents)} (${free(p)} disp.)</option>`).join('')
    + bundled().map((p) => `<option value="combo:${esc(p.id)}" ${combosFree(p) ? '' : 'disabled'}>${esc(comboName(p))} — ${p.bundle.qty} por ${money(p.bundle.priceCents)} (${combosFree(p)} disp.)</option>`).join('');
  if (keep && [...sel.options].some((o) => o.value === keep && !o.disabled)) sel.value = keep;
}

function addToCart() {
  const id = $('addProduct').value;
  const qty = Number($('addQty').value);
  if (!id) return say('addMsg', 'Escolha um produto.', false);
  if (!Number.isInteger(qty) || qty < 1) return say('addMsg', 'Digite uma quantidade válida.', false);
  const isCombo = id.startsWith('combo:');
  const p = state.products.find((x) => x.id === (isCombo ? id.slice(6) : id));
  if (!p) return say('addMsg', 'Escolha um produto.', false);
  const name = isCombo ? comboName(p) : productLabel(p);
  const added = addUnits(p.id, qty, isCombo ? p.bundle.qty : 1);
  if (!added) say('addMsg', `Sem estoque disponível de ${name}.`, false);
  else if (added < qty) say('addMsg', `Só havia ${added} disponível(is) de ${name}: adicionei ${added}.`, false);
  else say('addMsg', '');
  $('addQty').value = '1';
  renderProducts(); renderCart();
}

function renderCart() {
  renderAddSelect();
  const s = cartSummary(state, cart);
  $('cart').innerHTML = s.lines.length ? s.lines.map(({ product: p, qty, subtotalCents, discountCents }) => `
    <div class="line">
      <div><b>${esc(productLabel(p))}</b><div class="muted">${money(p.priceCents)} cada${p.bundle ? ` · ${p.bundle.qty} por ${money(p.bundle.priceCents)}` : ''}${discountCents ? ` · desconto de ${money(discountCents)}` : ''}</div></div>
      <div class="qty"><button class="secondary" data-minus="${esc(p.id)}" aria-label="Tirar um">−</button><b>${qty}</b><button data-plus="${esc(p.id)}" aria-label="Pôr mais um" ${canAdd(state, cart, p.id) ? '' : 'disabled'}>+</button></div>
      <b>${money(subtotalCents)}</b>
    </div>`).join('') : '<div class="empty">Nenhum produto adicionado ainda.</div>';
  $('total').textContent = money(s.totalCents);
  const left = s.shirts % 3;
  $('promo').textContent = s.gifts
    ? `${s.gifts} ecobag(s) grátis nesta venda`
    : s.shirts ? `Faltam ${3 - left} camisa(s) para ganhar a ecobag` : '';
  $('finish').disabled = !s.lines.length;
}

// ---------- tela: estoque ----------
function renderStock() {
  const sel = $('stockProduct');
  const keep = sel.value;
  sel.innerHTML = state.products.map((p) => `<option value="${esc(p.id)}">${esc(productLabel(p))} — ${p.stock} un.</option>`).join('');
  if (keep && state.products.some((p) => p.id === keep)) sel.value = keep;
  $('stockList').innerHTML = state.products.map((p) => {
    const cls = p.stock === 0 ? 'zero' : p.stock <= 3 ? 'low' : 'pill';
    return `<div class="line"><div><b>${esc(productLabel(p))}</b>${p.custom ? '<span class="tag">criado aqui</span>' : ''}<div class="muted">${money(p.priceCents)}</div></div><span class="${cls}">${p.stock} un.</span></div>`;
  }).join('');
}

// ---------- tela: relatório ----------
function rows(list, fmt) {
  return list.length ? list.map(fmt).join('') : '<div class="empty">Nenhuma venda ainda.</div>';
}
const dayLabel = (k) => { const [y, m, d] = k.split('-'); return `${d}/${m}/${y}`; };

function renderReport() {
  const r = buildReport(state.sales);
  $('rev').textContent = money(r.totalCents);
  $('count').textContent = r.count;
  $('units').textContent = r.units;
  $('gifts').textContent = r.gifts;
  const imported = state.sales.filter((s) => s.imported).length;
  $('reportSub').textContent = imported
    ? `Inclui ${imported} venda(s) juntada(s) de outros aparelhos.`
    : 'Resumo das vendas registradas neste aparelho.';
  const two = (name, sub, value) => `<div class="line"><div><b>${esc(name)}</b><div class="muted">${esc(sub)}</div></div><b>${value}</b></div>`;
  $('byPayment').innerHTML = rows(r.byPayment, ([k, v]) => two(k, `${v.count} venda(s)`, money(v.totalCents)));
  $('byDay').innerHTML = rows(r.byDay, ([k, v]) => two(dayLabel(k), `${v.count} venda(s)`, money(v.totalCents)));
  $('byProduct').innerHTML = rows(r.byProduct, ([k, v]) => two(k, `${v.qty} un.`, money(v.totalCents)));
  $('byDevicePanel').classList.toggle('hidden', r.byDevice.length < 2);
  $('byDevice').innerHTML = rows(r.byDevice, ([k, v]) => two(k, `${v.count} venda(s)`, money(v.totalCents)));
  $('salesList').innerHTML = rows([...state.sales].reverse(), (s) => `
    <div class="line"><div><b>${new Date(s.date).toLocaleString('pt-BR')}</b>${s.imported ? `<span class="tag">${esc(s.device)}</span>` : ''}
      <div class="muted">${esc(s.payment)} · ${s.items.map((i) => `${i.qty} ${esc(i.variant ? `${i.name} ${i.variant}` : i.name)}`).join(', ')}</div></div>
      <b>${money(s.totalCents)}</b></div>`);
  if (document.activeElement !== $('deviceName')) $('deviceName').value = device.name;
  renderSnapshots();
}

function renderSnapshots() {
  const snaps = readSnapshots();
  $('snapshots').innerHTML = snaps.length ? snaps.map((s, i) => {
    let info = '';
    try { const d = JSON.parse(s.data); info = `${d.sales.length} venda(s)`; } catch { info = 'ilegível'; }
    return `<div class="line"><div><b>${new Date(s.at).toLocaleString('pt-BR')}</b><div class="muted">Antes da alteração · ${info}</div></div><button class="ghost small" data-snap="${i}">Voltar para esta</button></div>`;
  }).join('') : '<div class="empty">Ainda não há versões anteriores.</div>';
}

function render() {
  renderProducts();
  renderCart();
  renderStock();
  renderReport();
  $('deviceLabel').textContent = device.name === 'Aparelho principal' ? 'Caixa do evento' : `Caixa · ${device.name}`;
}

// ---------- ações ----------
function showTab(name) {
  document.querySelectorAll('[data-tab]').forEach((b) => {
    const on = b.dataset.tab === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on);
  });
  ['caixa', 'estoque', 'relatorio'].forEach((id) => $(id).classList.toggle('hidden', id !== name));
  render();
}

function finishSale() {
  guard('saleMsg', () => {
    const { state: next, sale } = applySale(state, cart, { payment: $('payment').value, device: device.name, id: newId('v-') });
    commit(next);
    cart = {};
    render();
    say('saleMsg', `Venda registrada: ${money(sale.totalCents)} no ${sale.payment}.`);
  });
}

function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'aparelho';

async function onFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = migrate(JSON.parse(await file.text())); } catch {
    say('fileMsg', 'Arquivo inválido. Escolha um arquivo de cópia de segurança (.json) do Telos Store.', false);
    return;
  }
  if (fileMode === 'merge') {
    guard('fileMsg', () => {
      const { state: next, added } = mergeSales(state, data);
      if (!added) { say('fileMsg', 'Nenhuma venda nova nesse arquivo: todas já estavam aqui.'); return; }
      commit(next); render();
      say('fileMsg', `${added} venda(s) juntada(s) ao relatório. O estoque não mudou.`);
    });
  } else if (fileMode === 'restore') {
    if (!confirm(`Restaurar esta cópia (${data.sales.length} vendas)? O estoque e as vendas atuais deste aparelho serão substituídos. A versão atual fica guardada em “Versões anteriores”.`)) return;
    locked = false;
    guard('fileMsg', () => { commit(data); cart = {}; banner(''); render(); say('fileMsg', 'Cópia restaurada.'); });
  }
}

function bind() {
  $('payment').innerHTML = PAYMENTS.map((p) => `<option>${esc(p)}</option>`).join('');

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.tab) showTab(d.tab);
    else if (d.add && canAdd(state, cart, d.add)) { cart[d.add] = (cart[d.add] || 0) + 1; renderProducts(); renderCart(); }
    else if (d.combo) { const p = state.products.find((x) => x.id === d.combo); if (p && addUnits(p.id, 1, p.bundle.qty)) { renderProducts(); renderCart(); } }
    else if (d.plus && canAdd(state, cart, d.plus)) { cart[d.plus] += 1; renderProducts(); renderCart(); }
    else if (d.minus) { cart[d.minus] -= 1; if (cart[d.minus] <= 0) delete cart[d.minus]; renderProducts(); renderCart(); }
    else if (d.snap !== undefined) {
      if (!confirm('Voltar os dados deste aparelho para essa versão? A versão atual também fica guardada.')) return;
      guard('fileMsg', () => { commit(snapshotState(Number(d.snap))); locked = false; cart = {}; banner(''); render(); say('fileMsg', 'Dados voltaram para a versão escolhida.'); });
    }
  });

  $('finish').onclick = finishSale;
  $('addToCart').onclick = addToCart;
  $('addQty').addEventListener('keydown', (e) => { if (e.key === 'Enter') addToCart(); });

  $('adjustStock').onclick = () => guard('stockMsg', () => {
    const qty = Number($('stockQty').value);
    commit(adjustStock(state, $('stockProduct').value, $('stockAction').value, qty));
    render();
    say('stockMsg', 'Estoque atualizado.');
  });

  $('addItem').onclick = () => guard('itemMsg', () => {
    commit(addCustomItem(state, $('newItemName').value, toCents($('newItemPrice').value), newId('custom_')));
    $('newItemName').value = ''; $('newItemPrice').value = '';
    render();
    say('itemMsg', 'Item incluído. Lance o estoque dele em “Ajustar estoque”.');
  });

  $('csv').onclick = () => download(toCSV(state.sales), `relatorio-telos-${slug(device.name)}-${stamp()}.csv`, 'text/csv;charset=utf-8');
  $('backup').onclick = () => download(JSON.stringify(state, null, 2), `backup-telos-${slug(device.name)}-${stamp()}.json`, 'application/json');
  $('mergeBtn').onclick = () => { fileMode = 'merge'; $('fileInput').click(); };
  $('restoreBtn').onclick = () => { fileMode = 'restore'; $('fileInput').click(); };
  $('fileInput').onchange = onFile;

  $('saveDevice').onclick = () => guard('fileMsg', () => {
    const name = $('deviceName').value.trim();
    if (!name) throw new StoreError('Digite um nome para o aparelho.');
    try { device = setDeviceName(name); } catch { throw new StoreError('Não foi possível salvar o nome.'); }
    render();
    say('fileMsg', 'Nome salvo. As próximas vendas vão com esse nome.');
  });

  // Outra aba aberta mudou os dados: recarrega para não sobrescrever.
  window.addEventListener('storage', (e) => {
    if (e.key === 'telos-store-v2') { state = loadState().state; render(); banner('Os dados foram alterados em outra aba. A tela foi atualizada.'); }
  });

  const net = () => {
    const on = navigator.onLine;
    $('netStatus').textContent = on ? 'ONLINE' : 'SEM INTERNET · FUNCIONANDO';
    $('netStatus').classList.toggle('off', !on);
  };
  window.addEventListener('online', net);
  window.addEventListener('offline', net);
  net();
}

bind();
render();
if (loaded.warning) banner(loaded.warning);
requestPersistence();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Modo offline indisponível:', e));
}
