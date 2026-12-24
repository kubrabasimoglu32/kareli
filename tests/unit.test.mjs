import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWidget, validateDecision } from '../src/schema.js';
import { askGemini, parseDecision } from '../src/gemini.js';
import { askAI, OPENROUTER_MODELS } from '../src/openrouter.js';
import { localDecision } from '../src/local-intent.js';
import { place, findFree } from '../src/layout.js';
import { neededFinal } from '../src/widgets.js';
import intent from '../api/intent.js';

const now = new Date('2026-12-24T12:00');
const canvas = [
  { id: 'a', type: 'countdown', title: 'Final sınavı', color: 'blue', x: 0, y: 0, w: 4, h: 2, target: '2027-01-15T09:00', showProgress: false },
  { id: 'b', type: 'todo', title: 'Yapılacaklar', color: 'blue', x: 4, y: 0, w: 3, h: 3, items: [{ text: 'Rapor', done: true }] },
  { id: 'c', type: 'note', title: 'Not', color: 'blue', x: 7, y: 0, w: 3, h: 2, text: 'Merhaba' },
];
const say = (text, selectedId) => { const d = validateDecision(localDecision({ text, widgets: canvas, selectedId, now }), canvas); assert.ok(d.ok, d.error); return d.value; };

test('şema: ödevdeki örnek tanım kabul edilir, küçük boyut asgariye çekilir', () => {
  const r = validateWidget({ type: 'countdown', title: 'Final', target: '2027-01-15T09:00', w: 2, h: 1 });
  assert.ok(r.ok); assert.equal(r.value.w, 3); assert.equal(r.value.h, 2);
});
test('şema: bozuk ve tehlikeli tanımlar reddedilir', () => {
  for (const bad of [null, [], 'x', {}, { type: 'html', html: '<script>' }, { type: 'constructor' }, { type: 'countdown', target: '2027-02-31T09:00' },
    { type: 'link', links: [{ label: 'x', url: 'javascript:alert(1)' }] }, { type: 'chart', labels: ['a'], values: [1, 2] }, { type: 'chart', labels: ['a'], values: ['1'] },
    { type: 'note' }, { type: 'note', text: 5 }, { type: 'todo', items: [{ text: 1 }] }, { type: 'clock', timezone: 'Mars/Base' }, { type: 'note', text: 'a', color: 'url(x)' }]) {
    assert.equal(validateWidget(bad).ok, false, JSON.stringify(bad));
  }
});
test('karar: olmayan kutu ve boş değişiklik reddedilir', () => {
  assert.equal(validateDecision({ action: 'delete', targetId: 'yok' }, canvas).ok, false);
  assert.equal(validateDecision({ action: 'update', targetId: 'a', widget: {} }, canvas).ok, false);
  assert.equal(validateDecision({ action: 'patla' }, canvas).ok, false);
});
test('yerel kurallar: iyileştir, sil, büyüt, taşı', () => {
  let d = say('geri sayıma ilerleme çubuğu ekle'); assert.equal(d.action, 'update'); assert.equal(d.targetId, 'a'); assert.equal(d.widget.showProgress, true); assert.equal(d.widget.target, '2027-01-15T09:00');
  d = say('notu sil'); assert.equal(d.action, 'delete'); assert.equal(d.targetId, 'c');
  d = say('geri sayımı büyüt'); assert.deepEqual([d.action, d.targetId, d.dw, d.dh], ['resize', 'a', 1, 1]);
  d = say('yapılacakları küçült'); assert.deepEqual([d.action, d.targetId, d.dw], ['resize', 'b', -1]);
  d = say('final sınavını sağa taşı'); assert.deepEqual([d.action, d.targetId, d.dx], ['move', 'a', 3]);
  d = say('yapılacaklar listesine süt al ekle'); assert.equal(d.targetId, 'b'); assert.deepEqual(d.widget.items.map((i) => i.text), ['Rapor', 'Süt al']);
  d = say('kırmızı yap', 'c'); assert.equal(d.widget.color, 'red'); assert.equal(d.targetId, 'c');
  d = say('adını Bütünleme yap', 'a'); assert.equal(d.widget.title, 'Bütünleme');
});
test('yerel kurallar: var olan kutular yeni istekleri engellemez', () => {
  for (const [t, type] of [['Not ekle: süt al', 'note'], ['bir saat ekle', 'clock'], ['Isparta hava durumu', 'weather'], ['yılbaşına geri sayım', 'countdown'], ['alışveriş listesi: süt, yumurta', 'todo'], ['Final sınavıma geri sayım koy', 'countdown'], ['Bugünkü yapılacaklarım', 'todo'], ['not al: eski notları sil', 'note']]) {
    const d = say(t); assert.equal(d.action, 'create', t); assert.equal(d.widget.type, type, t);
  }
  assert.equal(say('Isparta hava durumu').widget.city, 'Isparta');
  assert.equal(say('asdf qwer').action, 'clarify');
});
test('yerleşim: çakışan kutular aşağı itilir, sınır dışına çıkılmaz', () => {
  const n = place(canvas, 'a', { x: 20, y: -4 });
  assert.deepEqual([n[0].x, n[0].y], [8, 0]);
  for (const p of n) for (const q of n) if (p !== q) assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y);
  assert.deepEqual(findFree(canvas, { w: 3, h: 2 }), { x: 0, y: 2 });
  assert.deepEqual(findFree([], { w: 3, h: 2 }), { x: 0, y: 0 });
});
test('geçme notu hesabı', () => {
  assert.equal(neededFinal({ midterm: 45, midtermWeight: 40, passGrade: 50 }), 53.4);
  assert.equal(neededFinal({ midterm: 100, midtermWeight: 60, passGrade: 50 }), 0);
  assert.equal(neededFinal({ midterm: 50, midtermWeight: 40, passGrade: 50 }), 50);
});

const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const ai = (text) => ({ candidates: [{ content: { parts: [{ text }] } }] });
const ask = (fetchFn, signal) => askGemini({ text: 'x', widgets: [], now: 'n' }, { key: 'k', fetchFn, signal });
test('Gemini istemcisi: geçerli yanıt, sabit ayarlar ve hata kodları', async () => {
  let sent;
  const ok = await ask(async (_u, o) => { sent = JSON.parse(o.body); return reply(200, ai('{"action":"create","message":"","widget":{"type":"note","text":"a"}}')); });
  assert.equal(ok.widget.type, 'note'); assert.equal(sent.generationConfig.temperature, 0);
  const code = (f, s) => assert.rejects(ask(f, s), (e) => { got.push(e.code); return true; }); const got = [];
  await code(async () => reply(429, '')); await code(async () => reply(403, '')); await code(async () => reply(400, 'API key not valid')); await code(async () => reply(503, ''));
  await code(async () => { throw new TypeError('x'); }); await code(async () => reply(200, ai('bozuk{'))); await code(async () => reply(200, 'html')); await code(async () => reply(200, {}));
  await code(async () => { throw 'timeout'; }, AbortSignal.abort('timeout'));
  assert.deepEqual(got, ['quota', 'auth', 'auth', 'server', 'network', 'bad_output', 'bad_output', 'bad_output', 'timeout']);
  assert.throws(() => parseDecision('{"action":"create","widget":{"type":"iframe"}}', []));
});
test('Gemini istemcisi: eski alan adlarına bir kez geri düşer', async () => {
  let n = 0;
  const r = await ask(async (_u, o) => { n++; return JSON.parse(o.body).generationConfig.responseFormat ? reply(400, 'Unknown name "responseFormat"') : reply(200, ai('{"action":"clarify","message":"?"}')); });
  assert.equal(n, 2); assert.equal(r.action, 'clarify');
});
test('Vercel fonksiyonu: anahtar yoksa, başka kökenden ya da bozuk gövdeyle çalışmaz', async () => {
  const call = async (req) => { const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; await intent({ headers: { host: 'x.app' }, ...req }, res); return res; };
  delete process.env.GEMINI_API_KEY; delete process.env.OPENROUTER_API_KEY;
  assert.equal((await call({ method: 'GET' })).body.ready, false); assert.equal((await call({ method: 'POST' })).code, 503);
  process.env.GEMINI_API_KEY = 'gizli';
  const g = await call({ method: 'GET' }); assert.equal(g.body.ready, true); assert.ok(!JSON.stringify(g.body).includes('gizli'));
  assert.equal((await call({ method: 'POST', headers: { host: 'x.app', origin: 'https://kotu.site' }, body: {} })).code, 403);
  assert.equal((await call({ method: 'POST', body: { text: 'a'.repeat(501), widgets: [], now: 'n' } })).code, 400);
  delete process.env.GEMINI_API_KEY;
});
test('OpenRouter: sk-or- anahtarı doğru servise gider, hatalar ve kod bloğu çözülür', async () => {
  const chat = (content) => ({ choices: [{ message: { content } }] });
  let url, sent;
  const go = (res) => askAI({ text: 'x', widgets: [], now: 'n' }, { key: 'sk-or-v1-deneme', fetchFn: async (u, o) => { url = u; sent = JSON.parse(o.body); return res; } });
  const r = await go(reply(200, chat('```json\n{"action":"create","message":"","widget":{"type":"weather","city":"İstanbul"}}\n```')));
  assert.equal(r.widget.city, 'İstanbul'); assert.match(url, /^https:\/\/openrouter\.ai\//); assert.equal(sent.temperature, 0); assert.deepEqual(sent.models, OPENROUTER_MODELS);
  for (const [res, code] of [[reply(401, ''), 'auth'], [reply(429, ''), 'quota'], [reply(404, ''), 'model'], [reply(200, { error: { code: 429, message: 'x' } }), 'quota'], [reply(200, chat(null)), 'bad_output'], [reply(200, chat('merhaba')), 'bad_output']]) {
    await assert.rejects(go(res), (e) => e.code === code, code);
  }
});
