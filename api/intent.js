// Vercel serverless fonksiyonu: anahtar yalnızca sunucudaki ortam değişkeninde durur
// (OPENROUTER_API_KEY; tanımlı değilse GEMINI_API_KEY).
import { DEFAULT_MODEL, IntentError, MAX_TEXT } from '../src/gemini.js';
import { askAI, isOpenRouterKey, OPENROUTER_MODELS } from '../src/openrouter.js';

export const config = { maxDuration: 30 };

const STATUS = { auth: 502, quota: 429, timeout: 504, network: 502, server: 502, bad_output: 502, model: 502, request: 502 };

export default async function handler(req, res) {
  const key = (process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ ready: Boolean(key), model: isOpenRouterKey(key) ? OPENROUTER_MODELS[0] : DEFAULT_MODEL });
  if (req.method !== 'POST') return res.status(405).json({ code: 'request' });
  if (!key) return res.status(503).json({ code: 'auth' });

  // Başka sitelerin bu ucu tarayıcıdan kullanmasını engelle.
  const origin = req.headers.origin;
  try {
    if (origin && new URL(origin).host !== req.headers.host) return res.status(403).json({ code: 'request' });
  } catch { return res.status(403).json({ code: 'request' }); }

  const { text, widgets, selectedId, now } = req.body ?? {};
  const valid = typeof text === 'string' && text.trim() && text.length <= MAX_TEXT
    && Array.isArray(widgets) && widgets.length <= 60 && JSON.stringify(widgets).length <= 40_000
    && typeof now === 'string' && now.length <= 60;
  if (!valid) return res.status(400).json({ code: 'request' });

  try {
    const decision = await askAI({ text, widgets, selectedId, now }, { key, signal: AbortSignal.timeout(26_000) });
    return res.status(200).json({ decision });
  } catch (e) {
    const code = e instanceof IntentError ? e.code : 'server';
    return res.status(STATUS[code] ?? 500).json({ code });
  }
}
