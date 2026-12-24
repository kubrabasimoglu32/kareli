import { COLS, validateDecision } from './schema.js';
import { DEFAULT_MODEL, MODELS, IntentError } from './gemini.js';
import { askAI } from './openrouter.js';
import { localDecision, fold } from './local-intent.js';
import { findFree, place, rowsOf } from './layout.js';
import { h, svg, renderBody, toLocalIso } from './widgets.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const TIMEOUT = 30_000;
const EXAMPLES = ['Final sınavıma geri sayım koy', 'Bugünkü yapılacaklarım', 'İstanbul hava durumu', 'Vizem 45, finalden kaç almalıyım?'];
const ERRORS = {
  timeout: 'Yapay zekâ zamanında yanıt vermedi.',
  network: 'Yapay zekâya bağlanılamadı. İnternetini kontrol et.',
  auth: 'Yapay zekâ anahtarı kabul edilmedi. Ayarlardan anahtarını kontrol et.',
  quota: 'Yapay zekânın kullanım sınırına ulaşıldı. Bir dakika sonra tekrar dene.',
  model: 'Yapay zekâ modeline erişilemedi. Model kapalı olabilir ya da hesabının gizlilik ayarı izin vermiyor.',
  server: 'Yapay zekâ şu an yanıt veremiyor.',
  bad_output: 'Yapay zekâ geçerli bir kutu tarif edemedi, bu yüzden tuvale eklenmedi.',
  request: 'İstek kabul edilmedi. Daha kısa ya da farklı yazmayı dene.',
};

let user = null, widgets = [], settings = {}, proxy = false;
let pending = null;   // { mode: 'create'|'update'|'delete', widget?, targetId? }
let selectedId = null, busy = null, busySince = 0; // ilk 2 sn'de çift tıklama isteği durdurmaz
const nodes = new Map(); // id -> { el, body, sig, tick }
const wide = matchMedia('(min-width: 960px)');

// ---------- oturum ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter; if (btn) btn.disabled = true;
  try {
    const r = await store.login($('login-name').value, $('login-pass').value);
    $('login-error').textContent = r.error ?? '';
    if (r.user) { $('login-pass').value = ''; open(r.user); }
  } catch { $('login-error').textContent = 'Giriş yapılamadı. Sayfayı https ya da localhost üzerinden aç.'; }
  if (btn) btn.disabled = false;
});
$('logout').addEventListener('click', () => { store.logout(); close(); });

function close() {
  busy?.abort(); busy = null; user = null; widgets = []; pending = null; selectedId = null; settings = {};
  nodes.clear(); $('canvas').replaceChildren(); $('toast').hidden = true; $('prompt').value = '';
  $('app').hidden = true; $('login').hidden = false; $('login-name').focus();
}
function open(id) {
  user = id;
  const r = store.loadCanvas(id);
  widgets = r.widgets; settings = store.loadSettings(id);
  $('login').hidden = true; $('app').hidden = false; $('who').textContent = id;
  if (r.dropped) toast(`${r.dropped} kayıtlı kutu bozuk olduğu için açılamadı.`, { bad: true });
  showEngine(); measure(); render(); setBusy(null); $('prompt').focus();
}
addEventListener('storage', (e) => { // aynı tuval başka sekmede değişirse
  if (user && e.key === store.canvasKey(user)) { widgets = store.loadCanvas(user).widgets; if (pending?.targetId && !byId(pending.targetId)) pending = null; render(); }
});

// ---------- yapay zekâ bağlantısı ----------
const engine = () => (settings.key ? 'key' : proxy ? 'proxy' : 'local');
function showEngine() {
  const kind = engine();
  $('engine').textContent = kind === 'local' ? 'Yerel kurallar (yapay zekâ kapalı)' : `Yapay zekâ açık${kind === 'key' ? ', kendi anahtarın' : ''}`;
  $('engine').classList.toggle('on', kind !== 'local');
}
async function detectProxy() {
  if (location.hostname.endsWith('github.io')) return; // statik barındırma: sunucu yok
  try {
    const r = await fetch('api/intent', { signal: AbortSignal.timeout(5000) });
    proxy = r.ok && (await r.json()).ready === true;
  } catch { proxy = false; }
  if (user) showEngine();
}
async function decide(text, list, signal) {
  const now = `${toLocalIso(new Date())} (${new Date().toLocaleDateString('tr', { weekday: 'long' })})`;
  const input = { text, widgets: list, selectedId, now };
  if (settings.key) return askAI(input, { key: settings.key, model: settings.model || DEFAULT_MODEL, signal });
  let r;
  try {
    r = await fetch('api/intent', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  } catch { throw new IntentError(signal.aborted ? 'timeout' : 'network'); }
  const data = await r.json().catch(() => ({}));
  if (signal.aborted) throw new IntentError('timeout');
  if (!r.ok) throw new IntentError(data.code ?? 'server');
  return checked(data.decision, list); // sunucu yanıtı da güvenilmez sayılır
}
function checked(raw, list) {
  const d = validateDecision(raw, list);
  if (!d.ok) throw new IntentError('bad_output', d.error);
  return d.value;
}

// ---------- istek akışı ----------
const byId = (id) => widgets.find((w) => w.id === id);
$('composer').addEventListener('submit', (e) => { e.preventDefault(); if (busy) { if (performance.now() - busySince > 2000) busy.abort('user'); return; } submit($('prompt').value.trim()); });

async function submit(text, forceLocal = false) {
  if (!text || busy) return;
  hideToast();
  if (pending) {
    const a = fold(text).replace(/[.!]/g, '');
    if (/^(evet|olur|sakla|tamam|sil)$/.test(a)) { $('prompt').value = ''; return answer(true); }
    if (/^(hayir|yok|istemiyorum|vazgec|olmaz)$/.test(a)) { $('prompt').value = ''; return answer(false); }
    if (pending.mode === 'delete') return toast('Önce bu kutuya karar ver: Evet ya da Hayır.');
  }
  // Önizleme varken yazılan istek önizlemeyi değiştirebilir.
  const list = view();
  const draftId = pending?.widget.id;
  if (draftId) selectedId = draftId;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort('timeout'), TIMEOUT);
  const owner = user;
  setBusy(ctl);
  try {
    const d = forceLocal || engine() === 'local' ? checked(localDecision({ text, widgets: list, selectedId }), list) : await decide(text, list, ctl.signal);
    if (user !== owner) return;
    apply(d, draftId);
    if (d.action !== 'clarify') $('prompt').value = '';
  } catch (e) {
    if (user !== owner) return;
    if (ctl.signal.reason === 'user') return toast('İstek durduruldu.');
    const code = e instanceof IntentError ? e.code : 'bad_output';
    if (!(e instanceof IntentError)) console.error(e);
    toast(ERRORS[code] ?? ERRORS.server, { bad: true, actions: [
      ['Tekrar dene', () => submit(text)],
      engine() !== 'local' && ['Yapay zekâsız dene', () => submit(text, true)],
    ].filter(Boolean) });
  } finally {
    clearTimeout(timer);
    if (busy === ctl) setBusy(null);
  }
}

function apply(d, draftId) {
  if (d.action === 'clarify') { toast(d.message || 'Bunu anlayamadım, biraz daha açar mısın?'); return; }
  if (draftId && d.targetId !== draftId) { selectedId = pending.mode === 'update' ? draftId : null; render(); toast('Önce önizlemedeki kutuya karar ver: saklayayım mı?'); return; }
  if (draftId) {
    if (d.action === 'delete') return answer(false);
    const cur = pending.widget;
    if (d.action === 'update') pending.widget = { ...d.widget, id: cur.id, x: cur.x, y: cur.y };
    else pending.widget = place([cur], cur.id, moved(cur, d))[0];
    if (pending.mode === 'create') pending.widget = { ...pending.widget, ...(widgetsHit(pending.widget) ? findFree(widgets, pending.widget) : {}) };
    render(); return;
  }
  if (d.action === 'create') {
    const w = { ...d.widget, id: `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
    if (w.type === 'countdown') w.start = toLocalIso(new Date());
    pending = { mode: 'create', widget: { ...w, ...findFree(widgets, w) }, note: d.message };
  } else if (d.action === 'update') {
    const old = byId(d.targetId);
    pending = { mode: 'update', targetId: old.id, widget: { ...d.widget, id: old.id, x: Math.min(old.x, COLS - d.widget.w), y: old.y }, note: d.message };
  } else if (d.action === 'delete') {
    pending = { mode: 'delete', targetId: d.targetId, widget: byId(d.targetId), note: d.message };
  } else {
    const before = widgets, w = byId(d.targetId);
    const after = place(widgets, w.id, moved(w, d));
    const n = after.find((x) => x.id === w.id);
    if (['x', 'y', 'w', 'h'].every((k) => n[k] === w[k])) return toast('Kutu o yönde daha fazla değiştirilemiyor.');
    selectedId = null; commit(after); undoToast(d.message || 'Kutu güncellendi.', before); reveal(w.id); return;
  }
  selectedId = null;
  render(); reveal(pending.widget.id);
}
const moved = (w, d) => ({ x: w.x + (d.dx ?? 0), y: w.y + (d.dy ?? 0), w: w.w + (d.dw ?? 0), h: w.h + (d.dh ?? 0) });
const widgetsHit = (a) => widgets.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);

$('yes').addEventListener('click', () => answer(true));
$('no').addEventListener('click', () => answer(false));
function answer(yes) {
  const p = pending; if (!p) return;
  const before = widgets;
  pending = null; selectedId = null;
  if (!yes) { render(); toast(p.mode === 'create' ? 'Kutu eklenmedi.' : 'Hiçbir şey değişmedi.'); }
  else if (p.mode === 'delete') { commit(widgets.filter((w) => w.id !== p.targetId)); undoToast('Kutu silindi.', before); }
  else {
    const base = p.mode === 'create' ? [...widgets, p.widget] : widgets.map((w) => (w.id === p.targetId ? p.widget : w));
    if (commit(place(base, p.widget.id, p.widget))) p.mode === 'create' ? toast('Kutu sabitlendi.') : undoToast('Kutu güncellendi.', before);
  }
  $('prompt').focus({ preventScroll: true });
}

/** Tuvalin yeni halini kaydeder ve çizer. */
function commit(next) {
  widgets = next;
  const ok = store.saveCanvas(user, widgets);
  render();
  if (!ok) toast('Tuval kaydedilemedi: tarayıcı depolaması kapalı ya da dolu. Sayfayı kapatırsan son değişiklik kaybolur.', { bad: true });
  return ok;
}

// ---------- mesajlar ----------
let toastTimer;
function toast(text, { bad = false, actions = [] } = {}) {
  clearTimeout(toastTimer);
  const t = $('toast');
  t.className = `toast${bad ? ' bad' : ''}`;
  t.replaceChildren(h('p', { textContent: text }), ...actions.map(([label, fn]) => h('button', { type: 'button', textContent: label, onclick: () => { hideToast(); fn(); } })),
    ...(bad ? [h('button', { type: 'button', textContent: 'Kapat', onclick: hideToast })] : []));
  t.hidden = false;
  if (!bad) toastTimer = setTimeout(hideToast, actions.length ? 8000 : 5000);
}
function hideToast() { clearTimeout(toastTimer); $('toast').hidden = true; }
const undoToast = (text, before) => { if ($('toast').classList.contains('bad') && !$('toast').hidden) return; toast(text, { actions: [['Geri al', () => { pending = null; commit(before); }]] }); };

function setBusy(ctl) {
  busy = ctl; busySince = performance.now();
  $('send').textContent = ctl ? 'Durdur' : 'Oluştur';
  $('composer').setAttribute('aria-busy', String(Boolean(ctl)));
  $('prompt').readOnly = Boolean(ctl);
}

// ---------- çizim ----------
/** Ekranda görünen kutular: kayıtlılar + varsa önizleme. */
function view() {
  if (!pending || pending.mode === 'delete') return widgets;
  if (pending.mode === 'create') return [...widgets, pending.widget];
  return place(widgets.map((w) => (w.id === pending.targetId ? pending.widget : w)), pending.widget.id, pending.widget);
}

function render() {
  if (!user) return;
  const canvas = $('canvas');
  const list = [...view()].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const [id, n] of nodes) if (!list.some((w) => w.id === id)) { n.el.remove(); nodes.delete(id); }
  list.forEach((w, i) => {
    let n = nodes.get(w.id);
    if (!n) { n = createBox(w.id); nodes.set(w.id, n); }
    const isPending = pending?.widget.id === w.id;
    n.el.className = ['box', isPending && 'pending', isPending && pending.mode === 'delete' && 'doomed', selectedId === w.id && 'selected'].filter(Boolean).join(' ');
    n.el.dataset.color = w.color; n.el.dataset.type = w.type;
    n.el.setAttribute('aria-label', `${w.title}${isPending ? ' (önizleme)' : ''}`);
    for (const k of ['x', 'y', 'w', 'h']) n.el.style.setProperty(`--${k}`, w[k]);
    n.title.textContent = w.title; n.title.title = w.title;
    n.tools.forEach((b) => { b.hidden = isPending; });
    n.head.tabIndex = isPending ? -1 : 0;
    const { x, y, w: _w, h: _h, title, color, ...content } = w;
    const sig = JSON.stringify(content);
    if (n.sig !== sig) { n.sig = sig; n.tick = renderBody(w, n.body, (patch, focus, keep) => editContent(w.id, patch, focus, keep)); }
    if (canvas.children[i] !== n.el) canvas.insertBefore(n.el, canvas.children[i] ?? null);
  });
  canvas.style.height = wide.matches && list.length ? `calc(var(--cell) * ${rowsOf(list) + 2} + 1px)` : '';

  $('confirm').hidden = !pending;
  if (pending) {
    $('confirm-q').textContent = pending.mode === 'delete' ? 'Sileyim mi?' : 'Saklayayım mı?';
    $('confirm-note').textContent = pending.note ?? '';
  }
  const sel = byId(selectedId);
  $('target').hidden = !sel || Boolean(pending); $('target-name').textContent = sel?.title ?? '';
  $('examples').hidden = widgets.length > 0 || Boolean(pending);
  $('prompt').placeholder = pending ? 'Evet, hayır ya da değiştirmek istediğin şey' : sel ? 'Bu kutuda ne değişsin?' : 'Ne istiyorsun?';
}

/** Kutunun içinden yapılan değişiklik (işaretleme, tarih seçme…). */
function editContent(id, patch, focus, keep) {
  if (pending?.widget.id === id && pending.mode !== 'delete') { pending.widget = { ...pending.widget, ...patch }; render(); }
  else {
    const next = widgets.map((w) => (w.id === id ? { ...w, ...patch } : w));
    if (keep) { // gövdeyi yeniden çizme: odak alanda kalsın
      const { x, y, w: _w, h: _h, title, color, ...content } = next.find((w) => w.id === id);
      nodes.get(id).sig = JSON.stringify(content);
    }
    commit(next);
  }
  const body = nodes.get(id)?.body;
  if (focus === 'add') body?.querySelector('.add input')?.focus();
  else if (focus?.startsWith('check:')) body?.querySelectorAll('input[type=checkbox]')[+focus.slice(6)]?.focus();
}
const reveal = (id) => requestAnimationFrame(() => {
  const r = nodes.get(id)?.el.getBoundingClientRect(); if (!r) return;
  const bottom = innerHeight - 190; // istek alanının üstünde kalsın
  if (r.top < 70 || r.bottom > bottom) scrollBy({ top: r.top < 70 || r.height > bottom - 70 ? r.top - 80 : r.bottom - bottom, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

function createBox(id) {
  const title = h('h3');
  const edit = h('button', { type: 'button', title: 'İyileştir', 'aria-label': 'Bu kutuyu iyileştir', onclick: () => { selectedId = selectedId === id ? null : id; render(); $('prompt').focus({ preventScroll: true }); } }, svg(['M4 20l1-4L16 5l3 3L8 19l-4 1Z']));
  const del = h('button', { type: 'button', title: 'Sil', 'aria-label': 'Bu kutuyu sil', textContent: '×', onclick: () => {
    if (busy) return;
    const before = widgets; if (selectedId === id) selectedId = null; if (pending?.targetId === id) pending = null;
    commit(widgets.filter((w) => w.id !== id)); undoToast('Kutu silindi.', before);
  } });
  const head = h('div.head', { role: 'group', 'aria-label': 'Taşımak için ok tuşları, boyut için Shift ve ok tuşları' }, title, edit, del);
  const grip = h('button.grip', { type: 'button', tabIndex: -1, title: 'Boyutlandır', 'aria-label': 'Boyutlandır' });
  const body = h('div.body');
  const el = h('section.box', {}, head, body, grip);
  head.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) drag(e, id, el, 'move'); });
  grip.addEventListener('pointerdown', (e) => drag(e, id, el, 'size'));
  head.addEventListener('keydown', (e) => {
    const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!v || e.target !== head || pending || busy || !wide.matches) return;
    e.preventDefault();
    const w = byId(id);
    commit(place(widgets, id, moved(w, e.shiftKey ? { dw: v[0], dh: v[1] } : { dx: v[0], dy: v[1] })));
    head.focus();
  });
  return { el, head, body, title, tools: [edit, del, grip], sig: null, tick: null };
}

// ---------- sürükleme ve boyutlandırma ----------
let cell = 96;
function measure() {
  if (!wide.matches) return;
  cell = Math.min(108, Math.floor((document.documentElement.clientWidth - 49) / 12 / 4) * 4);
  document.documentElement.style.setProperty('--cell', `${cell}px`);
}
addEventListener('resize', () => { measure(); render(); });

function drag(e, id, el, mode) {
  if (e.button !== 0 || pending || busy || !wide.matches) return;
  e.preventDefault();
  const w = byId(id), sx = e.pageX, sy = e.pageY, handle = e.currentTarget;
  const ghost = h('div.ghost');
  let rect = w, started = false;
  handle.setPointerCapture(e.pointerId);
  const onMove = (m) => {
    const dx = m.pageX - sx, dy = m.pageY - sy;
    if (!started) { if (Math.hypot(dx, dy) < 4) return; started = true; el.classList.add('dragging'); $('canvas').append(ghost); }
    const cx = Math.round(dx / cell), cy = Math.round(dy / cell);
    rect = place([w], id, mode === 'move' ? { x: w.x + cx, y: w.y + cy } : { w: Math.min(w.w + cx, COLS - w.x), h: w.h + cy })[0];
    for (const k of ['x', 'y', 'w', 'h']) ghost.style.setProperty(`--${k}`, rect[k]);
    if (mode === 'move') el.style.transform = `translate(${dx}px, ${dy}px)`;
    else { el.style.width = `${Math.max(cell * 2, w.w * cell + dx)}px`; el.style.height = `${Math.max(cell * 2, w.h * cell + dy)}px`; }
    if (m.clientY > innerHeight - 60) scrollBy(0, 12); else if (m.clientY < 60) scrollBy(0, -12);
  };
  const end = (ev) => {
    for (const [t, f] of [['pointermove', onMove], ['pointerup', end], ['pointercancel', end]]) handle.removeEventListener(t, f);
    ghost.remove(); el.classList.remove('dragging');
    el.style.transform = el.style.width = el.style.height = '';
    if (started && ev.type === 'pointerup' && byId(id)) commit(place(widgets, id, rect));
  };
  handle.addEventListener('pointermove', onMove); handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
}

$('target-clear').addEventListener('click', () => { selectedId = null; render(); $('prompt').focus(); });
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !user || $('settings').open) return;
  if (busy) busy.abort('user'); else if (pending) answer(false); else if (selectedId) { selectedId = null; render(); }
});
$('examples').append(...EXAMPLES.map((t) => h('button', { type: 'button', textContent: t, onclick: () => { $('prompt').value = t; submit(t); } })));

// ---------- ayarlar ----------
$('model').append(...MODELS.map((m) => h('option', { value: m, textContent: m })));
$('engine').addEventListener('click', () => {
  $('settings-state').textContent = { local: 'Şu an yapay zekâ bağlı değil; istekler basit yerel kurallarla yorumlanıyor. Serbest yazmak için kendi Gemini ya da OpenRouter anahtarını ekle.', proxy: 'Yapay zekâ bu sitenin sunucusu üzerinden çalışıyor. İstersen kendi anahtarını kullanabilirsin.', key: 'İstekler kendi anahtarınla yorumlanıyor.' }[engine()];
  $('key').value = settings.key ?? ''; $('model').value = MODELS.includes(settings.model) ? settings.model : DEFAULT_MODEL;
  $('key-delete').hidden = !settings.key;
  $('settings').showModal();
});
$('settings-close').addEventListener('click', () => $('settings').close());
function keep(next, text) {
  settings = next; $('settings').close(); showEngine();
  store.saveSettings(user, settings) ? toast(text) : toast('Ayar kaydedilemedi, yalnızca bu oturumda geçerli.', { bad: true });
}
$('settings-form').addEventListener('submit', (e) => { e.preventDefault(); const key = $('key').value.trim(); keep(key ? { key, model: $('model').value } : {}, key ? 'Anahtar kaydedildi.' : 'Ayar kaydedildi.'); });
$('key-delete').addEventListener('click', () => keep({}, 'Anahtar silindi.'));

// ---------- sesli giriş ----------
const Speech = window.SpeechRecognition ?? window.webkitSpeechRecognition;
if (Speech) {
  const rec = new Speech(); rec.lang = 'tr-TR'; rec.interimResults = true;
  let on = false;
  const set = (v) => { on = v; $('mic').setAttribute('aria-pressed', String(v)); };
  $('mic').hidden = false;
  $('mic').addEventListener('click', () => { if (on) return rec.stop(); if (busy) return; try { rec.start(); set(true); } catch { set(false); } });
  rec.onresult = (e) => { $('prompt').value = [...e.results].map((r) => r[0].transcript).join('').slice(0, 500); };
  rec.onend = () => { set(false); $('prompt').focus(); };
  rec.onerror = (e) => { if (e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'Mikrofon izni verilmedi. İsteğini yazabilirsin.' : 'Ses anlaşılamadı. Tekrar dene ya da yaz.'); };
}

setInterval(() => { for (const n of nodes.values()) n.tick?.(); }, 1000);
wide.addEventListener('change', () => { measure(); render(); });
detectProxy();
const active = store.session();
if (active) open(active); else { $('login').hidden = false; $('login-name').focus(); }
