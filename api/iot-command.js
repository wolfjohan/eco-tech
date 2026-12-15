import { createClient } from 'redis';

const COMMAND_KEY = 'ecotech:iot:command';
const HEARTBEAT_KEY = 'ecotech:iot:heartbeat';
const COMMAND_TTL_SECONDS = 30;
const HEARTBEAT_TTL_SECONDS = 10;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido. Utiliza GET o POST.' });
  }

  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (!redisUrl) {
    return res.status(503).json({
      ok: false,
      capture: false,
      error: 'Variable REDIS_URL no configurada en Vercel.'
    });
  }

  const client = createClient({
    url: redisUrl,
    socket: {
      connectTimeout: 4000,
      reconnectStrategy: false
    }
  });

  try {
    await client.connect();

    // POST desde la página web: encola una orden de captura remota (expira en 30 s)
    if (req.method === 'POST') {
      const deviceId = (req.body && req.body.deviceId) ? String(req.body.deviceId) : 'EcoScan-01';
      const payload = {
        capture: true,
        requestedAt: Date.now(),
        deviceId
      };

      await client.set(COMMAND_KEY, JSON.stringify(payload), { EX: COMMAND_TTL_SECONDS });
      return res.status(200).json({ ok: true, queued: true, ...payload });
    }

    // GET desde la ESP32-CAM: registra latido (heartbeat) de presencia por 10 s
    await client.set(HEARTBEAT_KEY, String(Date.now()), { EX: HEARTBEAT_TTL_SECONDS });

    // Consulta si hay orden pendiente y la consume una sola vez
    const rawCmd = await client.get(COMMAND_KEY);
    if (!rawCmd) {
      return res.status(200).json({ capture: false });
    }

    await client.del(COMMAND_KEY);
    let parsed = { capture: true };
    try {
      parsed = JSON.parse(rawCmd);
    } catch {
      parsed = { capture: true };
    }

    return res.status(200).json({ capture: true, ...parsed });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      capture: false,
      error: 'Error en Redis: ' + error.message
    });
  } finally {
    await client.quit().catch(() => {});
  }
}