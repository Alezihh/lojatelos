// Registro de eventos no Redis (Upstash, criado pelo painel do Vercel).
// Cada evento entra uma vez só (pelo id) e recebe um número de ordem do servidor.
const EVENTS = 'telos:events';
const IDS = 'telos:ids';

// Atômico: só grava se o id ainda não existe. Devolve a posição (1, 2, 3…) ou 0 se já existia.
const APPEND = `
if redis.call('HSETNX', KEYS[2], ARGV[1], '1') == 0 then return 0 end
return redis.call('RPUSH', KEYS[1], ARGV[2])
`;

export function redisFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const call = async (cmd) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new Error(`Redis: ${body.error || res.status}`);
    return body.result;
  };
  return {
    append: (id, json) => call(['EVAL', APPEND, '2', EVENTS, IDS, id, json]),
    list: (from) => call(['LRANGE', EVENTS, String(from), '-1']),
  };
}

// Versão em memória, para testes.
export function memoryStore() {
  const list = []; const ids = new Set();
  return {
    async append(id, json) { if (ids.has(id)) return 0; ids.add(id); list.push(json); return list.length; },
    async list(from) { return list.slice(from); },
  };
}
