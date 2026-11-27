// Armazenamento no navegador, com cópias automáticas e sem nunca apagar dados ilegíveis.
import { freshState, migrate } from './domain.js';

const KEY = 'telos-store-v2';
const LEGACY_KEY = 'telos-store-event-v1'; // página antiga, mesmo endereço
const SNAP_KEY = 'telos-store-v2-snapshots';
const DEVICE_KEY = 'telos-store-device';
const MAX_SNAPSHOTS = 10;

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { localStorage.setItem(k, v); }, // pode lançar erro (cota cheia, modo privado)
};

export function newId(prefix = '') {
  const r = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix + r;
}

// Devolve { state, warning }. Se os dados salvos estiverem corrompidos,
// guarda o texto original numa chave à parte antes de começar do zero.
export function loadState() {
  for (const key of [KEY, LEGACY_KEY]) {
    const raw = ls.get(key);
    if (raw === null) continue;
    try {
      return { state: migrate(JSON.parse(raw)), warning: null, migratedFrom: key === LEGACY_KEY ? key : null };
    } catch {
      let kept = true;
      try { ls.set(`${key}-ilegivel-${Date.now()}`, raw); } catch { kept = false; }
      return {
        state: freshState(),
        // Sem conseguir guardar a cópia, o app não salva nada para não sobrescrever o original.
        locked: !kept,
        warning: kept
          ? 'Os dados salvos não puderam ser lidos. Uma cópia deles foi guardada. Restaure uma cópia de segurança.'
          : 'Os dados salvos não puderam ser lidos e o app está travado para não apagá-los. Restaure uma cópia de segurança.',
      };
    }
  }
  return { state: freshState(), warning: null };
}

export function saveState(state) {
  const previous = ls.get(KEY);
  if (previous !== null) {
    try {
      const snaps = readSnapshots();
      snaps.unshift({ at: new Date().toISOString(), data: previous });
      ls.set(SNAP_KEY, JSON.stringify(snaps.slice(0, MAX_SNAPSHOTS)));
    } catch { /* cópias automáticas são um extra: não impedem a venda */ }
  }
  ls.set(KEY, JSON.stringify(state));
}

export function readSnapshots() {
  try { const s = JSON.parse(ls.get(SNAP_KEY) || '[]'); return Array.isArray(s) ? s : []; } catch { return []; }
}

export function snapshotState(index) {
  const snap = readSnapshots()[index];
  if (!snap) throw new Error('Cópia não encontrada.');
  return migrate(JSON.parse(snap.data));
}

export function getDevice() {
  try {
    const d = JSON.parse(ls.get(DEVICE_KEY));
    if (d && d.id && d.name) return d;
  } catch { /* cria abaixo */ }
  const d = { id: newId(), name: 'Aparelho principal' };
  try { ls.set(DEVICE_KEY, JSON.stringify(d)); } catch { /* segue sem salvar o nome */ }
  return d;
}

export function setDeviceName(name) {
  const d = { ...getDevice(), name };
  ls.set(DEVICE_KEY, JSON.stringify(d));
  return d;
}

// Pede ao navegador para não apagar os dados sozinho quando faltar espaço.
export async function requestPersistence() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
