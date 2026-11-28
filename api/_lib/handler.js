import { timingSafeEqual, createHash } from 'node:crypto';

const MAX_EVENTS_PER_POST = 200;
const MAX_EVENT_BYTES = 200_000; // uma restauração completa cabe com folga
const TYPES = new Set(['sale', 'stock', 'item', 'snapshot']);

const digest = (s) => createHash('sha256').update(String(s)).digest();
export function passwordOk(given, expected) {
  if (!expected || typeof given !== 'string' || !given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

function validEvent(e) {
  return e && typeof e === 'object'
    && typeof e.id === 'string' && /^[\w:.-]{4,100}$/.test(e.id)
    && TYPES.has(e.type)
    && typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at));
}

// Lógica da API separada do Vercel para poder testar.
export async function handle({ method, auth, query, body }, { store, password, diagnosis }) {
  if (!store) return [503, { error: diagnosis || 'Banco de dados não configurado no Vercel.' }];
  if (!password) return [503, { error: 'Senha do caixa (APP_PASSWORD) não configurada no Vercel.' }];
  const given = (auth || '').replace(/^Bearer\s+/i, '');
  if (!passwordOk(given, password)) return [401, { error: 'Senha incorreta.' }];

  if (method === 'GET') {
    const after = Math.max(0, parseInt(query.after, 10) || 0);
    const rows = await store.list(after);
    const events = rows.map((r, i) => ({ ...JSON.parse(r), seq: after + i + 1 }));
    return [200, { events, last: after + rows.length }];
  }

  if (method === 'POST') {
    const list = body && Array.isArray(body.events) ? body.events : null;
    if (!list || list.length > MAX_EVENTS_PER_POST) return [400, { error: 'Envio inválido.' }];
    const accepted = [];
    for (const e of list) {
      if (!validEvent(e)) return [400, { error: `Registro inválido: ${String(e && e.id).slice(0, 40)}` }];
      const { seq, ...clean } = e;
      const json = JSON.stringify(clean);
      if (json.length > MAX_EVENT_BYTES) return [413, { error: 'Registro grande demais.' }];
      const pos = await store.append(clean.id, json);
      accepted.push({ id: clean.id, seq: pos || null, duplicate: !pos });
    }
    return [200, { accepted }];
  }

  return [405, { error: 'Método não permitido.' }];
}
