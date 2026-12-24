// Golden set'i gerçek yapay zekâ ile çalıştırır:  OPENROUTER_API_KEY=... npm run test:ai  (ya da GEMINI_API_KEY)
import { readFileSync } from 'node:fs';
import { DEFAULT_MODEL } from '../src/gemini.js';
import { askAI, isOpenRouterKey, OPENROUTER_MODELS } from '../src/openrouter.js';
import { check } from '../tests/golden-check.mjs';
const key = (process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || '').trim();
if (!key) { console.error('OPENROUTER_API_KEY ya da GEMINI_API_KEY ortam değişkeni gerekli.'); process.exit(2); }
const golden = JSON.parse(readFileSync(new URL('../tests/golden.json', import.meta.url)));
const usage = { in: 0, out: 0 };
const fetchFn = async (...a) => { const r = await fetch(...a); r.clone().json().then((d) => { usage.in += d.usageMetadata?.promptTokenCount ?? d.usage?.prompt_tokens ?? 0; usage.out += (d.usageMetadata?.candidatesTokenCount ?? d.usage?.completion_tokens ?? 0) + (d.usageMetadata?.thoughtsTokenCount ?? 0); }).catch(() => {}); return r; };
let passed = 0;
for (const c of golden.cases) {
  let errors;
  try { errors = check(await askAI({ text: c.intent, widgets: [], now: golden.now }, { key, fetchFn, signal: AbortSignal.timeout(60_000) }), c.expect); }
  catch (e) { errors = [`${e.code}: ${e.message}`]; }
  if (!errors.length) passed++;
  console.log(`${errors.length ? 'KALDI' : 'GEÇTİ'}  ${c.intent}${errors.map((x) => `\n       ${x}`).join('')}`);
  await new Promise((r) => setTimeout(r, 4500)); // ücretsiz katmanın dakika sınırına takılmamak için
}
console.log(`\n${passed}/${golden.cases.length} geçti · model ${isOpenRouterKey(key) ? OPENROUTER_MODELS[0] : DEFAULT_MODEL} · sorgu başına ortalama ${Math.round(usage.in / golden.cases.length)} giriş, ${Math.round(usage.out / golden.cases.length)} çıkış token`);
process.exit(passed === golden.cases.length ? 0 : 1);
