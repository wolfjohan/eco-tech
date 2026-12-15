import { createClient } from 'redis';

async function saveIoTScanToRedis(parsedResult, deviceId = 'EcoScan-01', imageDataUrl = null) {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (!redisUrl) return false;

  const client = createClient({
    url: redisUrl,
    socket: {
      connectTimeout: 4000,
      reconnectStrategy: false
    }
  });

  try {
    await client.connect();
    const baseRecord = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      source: 'esp32-cam',
      deviceId,
      result: parsedResult
    };

    // Guardar foto en el registro más reciente (límite seguro ~350 KB) para mostrarla en vivo en la web
    const latestRecord = (imageDataUrl && imageDataUrl.length <= 350000)
      ? { ...baseRecord, imageDataUrl }
      : baseRecord;

    await client.set('ecotech:iot:latest', JSON.stringify(latestRecord), { EX: 86400 });
    await client.lPush('ecotech:iot:history', JSON.stringify(baseRecord));
    await client.lTrim('ecotech:iot:history', 0, 19);
    return true;
  } catch (err) {
    console.error('Error guardando escaneo IoT en Redis:', err.message);
    return false;
  } finally {
    await client.quit().catch(() => {});
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido. Utiliza POST.' });
  }

  try {
    const { imageBase64, mimeType, source, deviceId } = req.body || {};

    if (!imageBase64) {
      return res.status(400).json({ error: 'Se requiere la imagen en formato base64.' });
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(500).json({
        error: 'Falta configurar la variable GEMINI_API_KEY en Vercel.'
      });
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-z]+;base64,/, '');
    const validMimeType = mimeType || 'image/jpeg';

    const promptText = `
Eres un experto en gestión ambiental y reciclaje de Residuos de Aparatos Eléctricos y Electrónicos (RAEE).
Analiza la imagen adjunta e identifica el objeto tecnológico o desecho electrónico.

Devuelve estrictamente un objeto JSON con el siguiente formato exacto:
{
  "is_tech_waste": true,
  "item_name": "Nombre común del desecho (ej. Batería de laptop, Teclado averiado, Placa PCB, Celular)",
  "category": "Categoría RAEE (ej. Informática y Telecomunicaciones, Pequeño Electrodoméstico, Baterías, Periféricos)",
  "recyclability_status": "Reciclable" | "Tratamiento Especial" | "Peligroso",
  "status_color": "green" | "yellow" | "red",
  "materials_recoverable": ["lista de materiales como Cobre, Estaño, Plástico ABS, Oro, Aluminio"],
  "hazardous_materials": ["sustancias como Plomo, Cadmio, Litio, Mercurio o Ninguno"],
  "disposal_guide": "Instrucciones de dónde y cómo entregarlo (ej. punto limpio, centro de acopio RAEE).",
  "safety_warnings": "Advertencias de seguridad (ej. no abrir, no perforar, no mezclar con basura común).",
  "environmental_value": "Breve dato de por qué es crucial reciclar este componente."
}

Si el objeto en la imagen NO es un desecho tecnológico o electrónico, devuelve:
{
  "is_tech_waste": false,
  "message": "No se detectó un desecho tecnológico en la imagen. Por favor apunta la cámara hacia un dispositivo o componente electrónico."
}
`;

    const geminiPayload = {
      contents: [
        {
          parts: [
            { text: promptText },
            {
              inlineData: {
                mimeType: validMimeType,
                data: cleanBase64
              }
            }
          ]
        }
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2
      }
    };

    // 1. Obtener la lista dinámica de modelos disponibles para tu clave
    let targetModels = [];
    try {
      const listResp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
      if (listResp.ok) {
        const listData = await listResp.json();
        const available = (listData.models || [])
          .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map(m => m.name.replace(/^models\//, ''));

        available.sort((a, b) => {
          const score = (name) => {
            if (name.includes('flash-lite')) return 3;
            if (name.includes('flash')) return 2;
            return 1;
          };
          return score(b) - score(a);
        });
        targetModels = available;
      }
    } catch (e) {
      console.error('Error listando modelos:', e);
    }

    if (targetModels.length === 0) {
      targetModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-2.0-flash'];
    }

    let lastError = null;
    let data = null;

    for (const model of targetModels) {
      const generateUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      try {
        const genResp = await fetch(generateUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiPayload)
        });

        if (genResp.ok) {
          data = await genResp.json();
          break;
        } else {
          const genErr = await genResp.text();
          lastError = `Modelo ${model} (${genResp.status}): ${genErr}`;
        }
      } catch (networkErr) {
        lastError = networkErr.message;
      }
    }

    if (!data) {
      return res.status(502).json({
        error: `Servidores de Google temporalmente congestionados. Por favor reintenta en unos segundos. (${lastError})`
      });
    }

    const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!candidateText) {
      return res.status(500).json({ error: 'No se obtuvo contenido en la respuesta de la IA.' });
    }

    let parsedResult;
    try {
      parsedResult = JSON.parse(candidateText);
    } catch (parseErr) {
      const cleanedText = candidateText.replace(/```json/g, '').replace(/```/g, '').trim();
      parsedResult = JSON.parse(cleanedText);
    }

    // Si el escaneo proviene del hardware IoT (ESP32-CAM), guardarlo en Redis con su foto para mostrarlo en vivo
    if (source === 'esp32-cam' || source === 'iot') {
      const imageDataUrl = `data:${validMimeType};base64,${cleanBase64}`;
      const saved = await saveIoTScanToRedis(parsedResult, deviceId || 'EcoScan-01', imageDataUrl);
      parsedResult.iot_synced = saved;
    }

    return res.status(200).json(parsedResult);
  } catch (error) {
    return res.status(500).json({
      error: 'Error interno en el servidor: ' + error.message
    });
  }
}