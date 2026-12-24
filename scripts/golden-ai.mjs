// Golden set'i gerçek Gemini ile çalıştırır:  GEMINI_API_KEY=... npm run test:ai
import { readFileSync } from 'node:fs';
import { askGemini, DEFAULT_MODEL } from '../src/gemini.js';
import { check } from '../tests/golden-check.mjs';
const key = process.env.GEMINI_API_KEY;
if (!key) { console.error('GEMINI_API_KEY ortam değişkeni gerekli.'); process.exit(2); }
const golden = JSON.parse(readFileSync(new URL('../tests/golden.json', import.meta.url)));
const usage = { in: 0, out: 0 };
const fetchFn = async (...a) => { const r = await fetch(...a); r.clone().json().then((d) => { usage.in += d.usageMetadata?.promptTokenCount ?? 0; usage.out += (d.usageMetadata?.candidatesTokenCount ?? 0) + (d.usageMetadata?.thoughtsTokenCount ?? 0); }).catch(() => {}); return r; };
let passed = 0;
for (const c of golden.cases) {
  let errors;
  try { errors = check(await askGemini({ text: c.intent, widgets: [], now: golden.now }, { key, fetchFn, signal: AbortSignal.timeout(30_000) }), c.expect); }
  catch (e) { errors = [`${e.code}: ${e.message}`]; }
  if (!errors.length) passed++;
  console.log(`${errors.length ? 'KALDI' : 'GEÇTİ'}  ${c.intent}${errors.map((x) => `\n       ${x}`).join('')}`);
  await new Promise((r) => setTimeout(r, 4500)); // ücretsiz katmanın dakika sınırına takılmamak için
}
console.log(`\n${passed}/${golden.cases.length} geçti · model ${DEFAULT_MODEL} · sorgu başına ortalama ${Math.round(usage.in / golden.cases.length)} giriş, ${Math.round(usage.out / golden.cases.length)} çıkış token`);
process.exit(passed === golden.cases.length ? 0 : 1);
