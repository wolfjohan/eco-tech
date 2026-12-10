import { createClient } from 'redis';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido. Utiliza GET.' });
  }

  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (!redisUrl) {
    return res.status(200).json({
      connected: false,
      latest: null,
      message: 'Variable REDIS_URL no configurada en Vercel.'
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
    const rawLatest = await client.get('ecotech:iot:latest');
    const latest = rawLatest ? JSON.parse(rawLatest) : null;

    if (req.query?.history === '1') {
      const rawHistory = await client.lRange('ecotech:iot:history', 0, 19);
      const history = rawHistory.map((item) => {
        try { return JSON.parse(item); } catch { return null; }
      }).filter(Boolean);
      return res.status(200).json({ connected: true, latest, history });
    }

    return res.status(200).json({ connected: true, latest });
  } catch (error) {
    return res.status(500).json({
      connected: false,
      latest: null,
      error: 'Error consultando Redis: ' + error.message
    });
  } finally {
    await client.quit().catch(() => {});
  }
}