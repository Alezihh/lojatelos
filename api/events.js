import { handle } from './_lib/handler.js';
import { storeFromEnv, redisDiagnosis } from './_lib/store.js';

export default async function events(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const [status, body] = await handle(
      { method: req.method, auth: req.headers.authorization, query: req.query || {}, body: req.body },
      { store: storeFromEnv(), password: process.env.APP_PASSWORD, diagnosis: redisDiagnosis() },
    );
    res.status(status).json(body);
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: 'Falha ao falar com o banco de dados.' });
  }
}
