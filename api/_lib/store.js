// Registro de eventos no Redis (Upstash, criado pelo painel do Vercel).
// Cada evento entra uma vez só (pelo id) e recebe um número de ordem do servidor.
const EVENTS = 'telos:events';
const IDS = 'telos:ids';

// Atômico: só grava se o id ainda não existe. Devolve a posição (1, 2, 3…) ou 0 se já existia.
const APPEND = `
if redis.call('HSETNX', KEYS[2], ARGV[1], '1') == 0 then return 0 end
return redis.call('RPUSH', KEYS[1], ARGV[2])
`;

// O Vercel pode pôr um prefixo nos nomes (ex.: STORAGE_KV_REST_API_URL): aceita qualquer prefixo.
function pick(env, suffixes) {
  for (const sfx of suffixes) {
    if (env[sfx]) return env[sfx];
    const k = Object.keys(env).find((n) => n.endsWith(`_${sfx}`) && env[n]);
    if (k) return env[k];
  }
  return '';
}

// Explica o que falta, sem mostrar nomes nem valores.
export function redisDiagnosis(env = process.env) {
  const names = Object.keys(env);
  const hasUrl = !!pick(env, ['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL']);
  const hasToken = !!pick(env, ['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN']);
  if (hasUrl && hasToken) return 'ok';
  if (hasUrl || hasToken) return 'Banco encontrado pela metade: falta o endereço ou o token REST do Upstash.';
  if (names.some((n) => /REDIS_URL$|KV_URL$/.test(n))) return 'Achei um Redis, mas sem acesso REST. Use o "Upstash for Redis" do Marketplace do Vercel.';
  return 'Nenhum banco ligado a este ambiente. Em Storage, ligue o Upstash ao projeto marcando Production e faça Redeploy.';
}

export function redisFromEnv(env = process.env) {
  const url = pick(env, ['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL']);
  const token = pick(env, ['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN']);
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
