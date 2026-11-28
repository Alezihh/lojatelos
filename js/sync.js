// Sincronização com o banco online. Guarda no aparelho:
//  - os registros já confirmados pelo servidor (para abrir sem internet);
//  - os registros feitos aqui que ainda não subiram (fila).
// O estado da tela = registros do servidor + fila, aplicados em ordem.
import { fold } from './domain.js';

const K = {
  server: 'telos-cloud-events',
  pending: 'telos-cloud-pending',
  pass: 'telos-cloud-pass',
};
const POLL_MS = 20000;

const read = (k, fallback) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fallback; } catch { return fallback; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export class AuthError extends Error {}

export function createSync({ onChange, onStatus, fetchImpl = (...a) => fetch(...a) }) {
  let server = read(K.server, { events: [], last: 0 });
  let pending = read(K.pending, []);
  let password = (() => { try { return localStorage.getItem(K.pass) || ''; } catch { return ''; } })();
  let busy = null;
  let timer = null;
  let lastError = '';

  const state = () => fold([...server.events, ...pending]);
  const status = () => onStatus && onStatus({ pending: pending.length, error: lastError, loggedIn: !!password, synced: server.last > 0 || !pending.length });

  async function api(method, body, query = '') {
    const res = await fetchImpl(`/api/events${query}`, {
      method,
      headers: { Authorization: `Bearer ${password}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new AuthError(data.error || 'Senha incorreta.');
    if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
    return data;
  }

  async function pull() {
    const data = await api('GET', null, `?after=${server.last}`);
    if (data.events.length) {
      const known = new Set(server.events.map((e) => e.id));
      const fresh = data.events.filter((e) => !known.has(e.id));
      server = { events: [...server.events, ...fresh], last: data.last };
      write(K.server, server);
      const onServer = new Set(server.events.map((e) => e.id));
      pending = pending.filter((e) => !onServer.has(e.id));
      write(K.pending, pending);
      return true;
    }
    return false;
  }

  async function push() {
    if (!pending.length) return;
    await api('POST', { events: pending.slice(0, 200) });
  }

  // Envia a fila e baixa o que for novo. Uma rodada por vez.
  function syncNow() {
    if (!password) { status(); return Promise.resolve(); }
    if (busy) return busy;
    busy = (async () => {
      try {
        await push();
        const changed = await pull();
        lastError = '';
        if (changed) onChange(state());
      } catch (e) {
        lastError = e instanceof AuthError ? 'senha' : (navigator.onLine === false ? 'offline' : e.message);
        if (e instanceof AuthError) { password = ''; try { localStorage.removeItem(K.pass); } catch { /* ok */ } }
      } finally {
        busy = null;
        status();
      }
    })();
    return busy;
  }

  return {
    state,
    hasPassword: () => !!password,
    serverIsEmpty: () => server.last === 0 && !pending.length,

    async login(pass) {
      const prev = password;
      password = pass;
      try {
        await api('GET', null, `?after=${server.last}`);
      } catch (e) {
        password = prev;
        throw e;
      }
      try { localStorage.setItem(K.pass, pass); } catch { /* fica só nesta sessão */ }
      await syncNow();
      onChange(state());
    },

    logout() {
      password = '';
      try { localStorage.removeItem(K.pass); } catch { /* ok */ }
      status();
    },

    // Grava o registro na fila do aparelho (vale na hora) e tenta enviar.
    record(event) {
      const next = [...pending, event];
      write(K.pending, next); // se falhar (sem espaço), a exceção sobe e nada muda
      pending = next;
      onChange(state());
      syncNow();
    },

    syncNow,

    start() {
      status();
      syncNow();
      clearInterval(timer);
      timer = setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, POLL_MS);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
      window.addEventListener('online', () => syncNow());
    },
  };
}
