// Yerel kural motoru: AI anahtarı yokken sayfa yine denenebilsin diye. Yapay zekâ DEĞİLDİR;
// aynı karar biçimini (create/update/...) üretir, böylece iki yol da aynı doğrulamadan geçer.
import { CATALOG } from './schema.js';

const FOLD = { ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };
/** Küçük harfe çevirip Türkçe harfleri sadeleştirir; uzunluk korunur. */
export const fold = (s) => [...s].map((c) => { const l = c.toLocaleLowerCase('tr'); return FOLD[l] ?? (l.length === c.length ? l : c); }).join('');

const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const COLOR_WORDS = [[/\bmavi/, 'blue'], [/\bkirmizi/, 'red'], [/\byesil/, 'green'], [/\b(sari|turuncu)/, 'amber'], [/\bmor\b|\bmora\b/, 'violet']];
const ZONES = [[/londra/, 'Europe/London', 'Londra'], [/new york/, 'America/New_York', 'New York'], [/tokyo/, 'Asia/Tokyo', 'Tokyo'], [/berlin/, 'Europe/Berlin', 'Berlin'], [/paris/, 'Europe/Paris', 'Paris'], [/dublin/, 'Europe/Dublin', 'Dublin']];
const TYPE_WORDS = [
  ['countdown', /geri ?say|kac gun kaldi|ne kadar kaldi/],
  ['passcalc', /finalden (en az )?kac|gecme notu|gecmek icin|kac almam/],
  ['pomodoro', /pomodoro|calisma sayac|odak sayac/],
  ['weather', /hava/],
  ['chart', /grafi[kg]/],
  ['todo', /yapilacak|gorev|alisveris listesi|\bliste|todo/],
  ['link', /https?:\/\/|\blink|baglanti|\bwww\./],
  ['note', /\bnot(\b|u|um|lar|a\b)/],
  ['clock', /\bsaat/],
];

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const cap = (s) => (s ? s[0].toLocaleUpperCase('tr') + s.slice(1) : s);

export function parseDate(f, now) {
  let d = null, m, yearGiven = false;
  const day = (off) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + off);
  if ((m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(f))) { d = new Date(+m[1], m[2] - 1, +m[3]); yearGiven = true; }
  else if ((m = /\b(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?\b/.exec(f)) && +m[2] <= 12) { yearGiven = !!m[3]; d = new Date(yearGiven ? +m[3] : now.getFullYear(), m[2] - 1, +m[1]); }
  else if ((m = new RegExp(`\\b(\\d{1,2}) (${MONTHS.join('|')})\\w*(?: (\\d{4}))?`).exec(f))) { yearGiven = !!m[3]; d = new Date(yearGiven ? +m[3] : now.getFullYear(), MONTHS.indexOf(m[2]), +m[1]); }
  else if ((m = /\b(\d{1,3}) (gun|hafta) sonra/.exec(f))) { d = day(+m[1] * (m[2] === 'hafta' ? 7 : 1)); yearGiven = true; }
  else if (/\byarin/.test(f)) { d = day(1); yearGiven = true; }
  else if (/\bbugun/.test(f)) { d = day(0); yearGiven = true; }
  if (!d) return null;
  const t = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(f) ?? /\bsaat ([01]?\d|2[0-3])\b/.exec(f);
  d.setHours(t ? +t[1] : 9, t?.[2] ? +t[2] : 0);
  if (!yearGiven && d < now) d.setFullYear(d.getFullYear() + 1);
  return iso(d);
}

const afterColon = (text) => { const i = text.search(/:(?!\/\/|\d\d)/); return i < 0 ? '' : text.slice(i + 1).trim(); };
const splitItems = (s) => s.split(/\s*(?:,|;|\n| ve )\s*/).map((x) => x.trim()).filter(Boolean);
const numAfter = (f, re) => { const m = re.exec(f); return m ? Number(m[1].replace(',', '.')) : undefined; };

function createWidget(type, text, f, now) {
  const w = { type };
  const color = COLOR_WORDS.find(([re]) => re.test(f))?.[1];
  if (color) w.color = color;
  if (type === 'countdown') {
    const target = parseDate(f, now);
    if (target) w.target = target;
    const m = /(final|vize|butunleme|sinav|teslim|odev|mezuniyet|tatil|yilbasi|dogum gunu|proje|sunum)/.exec(f);
    const names = { final: 'Final sınavı', vize: 'Vize sınavı', butunleme: 'Bütünleme', sinav: 'Sınav', teslim: 'Teslim', odev: 'Ödev teslimi', yilbasi: 'Yılbaşı', 'dogum gunu': 'Doğum günü' };
    w.title = m ? names[m[1]] ?? cap(m[1]) : 'Geri sayım';
    if (m?.[1] === 'yilbasi' && !target) w.target = `${now.getFullYear() + 1}-01-01T00:00`;
    if (/ilerleme/.test(f)) w.showProgress = true;
  } else if (type === 'passcalc') {
    w.midterm = numAfter(f, /vize\w*\s*(?:notum\s*)?(\d+(?:[.,]\d+)?)/);
    w.midtermWeight = numAfter(f, /(?:yuzde ?|%)(\d+)/);
    w.passGrade = numAfter(f, /gecme notu\w*\s*(\d+)/);
    w.title = 'Finalden kaç almalıyım?';
  } else if (type === 'pomodoro') {
    w.workMin = numAfter(f, /(\d+) ?(?:dk|dakika)/) ?? 25;
    w.breakMin = numAfter(f, /(\d+) ?(?:dk|dakika) mola/) ?? 5;
    if (/^\D*\d+ ?(dk|dakika) mola/.test(f)) w.workMin = 25;
  } else if (type === 'weather') {
    const words = text.replace(/[?.!]/g, '').split(/\s+/);
    const i = words.findIndex((x) => /^hava/.test(fold(x)));
    const skip = /^(bugun|bugunku|yarin|bana|icin|guncel|su|an|anki|simdi|simdiki)$/;
    const city = words.slice(0, i).filter((x) => !skip.test(fold(x))).join(' ').replace(/['’].*$/, '');
    w.city = cap(city || 'İstanbul');
    w.title = `${w.city} hava durumu`;
  } else if (type === 'chart') {
    const pairs = [...text.matchAll(/([\p{L}][\p{L} ]*?)\s*[:=]?\s+(\d+(?:[.,]\d+)?)/gu)];
    const strip = (s) => s.replace(/^.*(?:grafi[ğk]\p{L}*|çiz|ve)\s+/iu, '').trim();
    if (!pairs.length) return null;
    w.labels = pairs.map((p) => cap(strip(p[1]))); w.values = pairs.map((p) => Number(p[2].replace(',', '.')));
    w.chartType = /cizgi/.test(f) ? 'line' : 'bar';
    w.title = 'Grafik';
  } else if (type === 'todo') {
    w.items = splitItems(afterColon(text)).map((t) => ({ text: cap(t), done: false }));
    w.title = /bugun/.test(f) ? 'Bugün yapılacaklar' : /alisveris/.test(f) ? 'Alışveriş listesi' : 'Yapılacaklar';
  } else if (type === 'link') {
    const urls = text.match(/(?:https?:\/\/|www\.)[^\s,]+/g);
    if (!urls) return null;
    w.links = urls.map((u) => { const url = u.startsWith('www.') ? `https://${u}` : u; let label = url; try { label = new URL(url).hostname.replace(/^www\./, ''); } catch { /* şema reddeder */ } return { label, url }; });
    w.title = 'Bağlantılar';
  } else if (type === 'note') {
    w.text = cap(afterColon(text) || text.replace(/^\s*not(?:\s+(?:al|ekle|et|olarak|yaz))?\s*/i, '').replace(/\s+not(?:u)?\s+(?:al|ekle|et|yaz|koy)\s*$/i, '').trim()) || 'Yeni not';
  } else if (type === 'clock') {
    const z = ZONES.find(([re]) => re.test(f));
    if (z) { w.timezone = z[1]; w.title = `${z[2]} saati`; }
    if (/saniye/.test(f)) w.showSeconds = true;
  }
  return Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined));
}

function findTarget(f, widgets, selectedId) {
  const selected = widgets.find((w) => w.id === selectedId);
  if (selected) return selected;
  const byTitle = widgets.filter((w) => f.includes(fold(w.title)));
  if (byTitle.length) return byTitle.at(-1);
  const type = TYPE_WORDS.find(([, re]) => re.test(f))?.[0];
  if (type) return widgets.filter((w) => w.type === type).at(-1) ?? null;
  const first = widgets.filter((w) => fold(w.title).split(/\s+/).some((t) => t.length > 3 && f.includes(t)));
  if (first.length) return first.at(-1);
  return /\b(kutu|bunu|onu|sonuncu)/.test(f) || widgets.length === 1 ? widgets.at(-1) ?? null : null;
}

function buildPatch(t, text, f, now) {
  const p = {};
  let m;
  const color = COLOR_WORDS.find(([re]) => re.test(f))?.[1];
  if (color) p.color = color;
  if ((m = /(?:başlığını|başlığı|adını|adı|ismini)\s+["“']?(.+?)["”']?\s+(?:yap|koy|olsun|olarak değiştir|değiştir)/iu.exec(text))) p.title = cap(m[1]);
  if (t.type === 'countdown') {
    if (/ilerleme|cubu[kg]/.test(f)) p.showProgress = !/kaldir|cikar|olmasin/.test(f);
    const d = parseDate(f, now); if (d) p.target = d;
  }
  if (t.type === 'clock' && /saniye/.test(f)) p.showSeconds = !/kaldir|cikar|olmasin/.test(f);
  if (t.type === 'chart') { if (/cizgi/.test(f)) p.chartType = 'line'; if (/sutun|cubuk/.test(f)) p.chartType = 'bar'; }
  if (t.type === 'pomodoro') { const n = numAfter(f, /(\d+) ?(?:dk|dakika)/); if (n) p[/mola/.test(f) ? 'breakMin' : 'workMin'] = n; }
  if (t.type === 'passcalc') {
    const v = numAfter(f, /vize\w*\s*(\d+)/), g = numAfter(f, /gecme notu\w*\s*(\d+)/), a = numAfter(f, /(?:yuzde ?|%)(\d+)/);
    if (v !== undefined) p.midterm = v; if (g !== undefined) p.passGrade = g; if (a !== undefined) p.midtermWeight = a;
  }
  if (t.type === 'todo' && !Object.keys(p).length && /\bekle/.test(f)) {
    const add = afterColon(text) || text.replace(/^(?:.*?(?:listesine|listeme|listeye)|.*?(?:yapılacaklar|görevler)\p{L}*)\s+/iu, '').replace(/\s*\bekle\p{L}*[.!]?\s*$/iu, '');
    const items = splitItems(add).map((x) => ({ text: cap(x), done: false }));
    if (items.length) p.items = [...t.items, ...items];
  }
  if (t.type === 'note' && !Object.keys(p).length) {
    const add = afterColon(text) || (/\bekle/.test(f) ? text.replace(/\s*\bekle\p{L}*[.!]?\s*$/iu, '').replace(/^\s*(?:nota|notuma)\s+/iu, '') : '');
    if (add) p.text = /\bekle/.test(f) ? `${t.text}\n${cap(add)}` : cap(add);
  }
  return p;
}

/** @returns ham karar (validateDecision'dan geçirilmelidir) */
export function localDecision({ text, widgets = [], selectedId, now = new Date() }) {
  const f = fold(text);
  const head = f.split(/:(?!\/\/|\d\d)/)[0]; // iki noktadan sonrası içeriktir, komut değildir
  const clarify = (message) => ({ action: 'clarify', message });
  const nameOf = (w) => `“${w.title}”`;
  const verb = /\b(sil|siler|kaldir|kaldirir)\b/.test(head) && !/(cubu|saniye)/.test(head) ? 'delete'
    : /\b(buyut|buyult|genislet)|daha buyuk/.test(head) ? 'grow'
      : /\b(kucult|daralt)|daha kucuk/.test(head) ? 'shrink'
        : /\b(tasi|kaydir|cek|gotur)\w*\b/.test(head) && /\b(sag|sol|yukari|asagi|uste|alta)/.test(head) ? 'move' : null;

  if (verb) {
    const t = findTarget(head, widgets, selectedId);
    if (!t) return clarify('Hangi kutu? Kutunun üzerindeki kalemi seçip tekrar yazabilirsin.');
    if (verb === 'delete') return { action: 'delete', targetId: t.id, message: `${nameOf(t)} silinecek.` };
    if (verb === 'move') {
      const dir = (re) => (re.test(head) ? 3 : 0);
      return { action: 'move', targetId: t.id, dx: dir(/\bsag/) - dir(/\bsol/), dy: dir(/\b(asagi|alta)/) - dir(/\b(yukari|uste)/), message: `${nameOf(t)} taşındı.` };
    }
    const s = verb === 'grow' ? 1 : -1;
    return { action: 'resize', targetId: t.id, dw: s, dh: s, message: `${nameOf(t)} ${s > 0 ? 'büyütüldü' : 'küçültüldü'}.` };
  }

  const editing = widgets.some((w) => w.id === selectedId)
    || /ilerleme cubu|saniye (ekle|goster)|basligi|\badini|\bismini|(mavi|kirmizi|yesil|sari|mor) (yap|olsun)|cizgi(ye| yap)/.test(head)
    || /\b(geri sayim|not|liste|saat|grafig|pomodoro)\w*(a|e|na|ne|ma|me|ya|ye|yi|i)\b.*\b(ekle|yap|degistir)/.test(head) && /(yapilacaklar\w*(a|ma)|listesine|listeme|listeye|notuma|\bnota)\b/.test(head);
  if (editing) {
    const t = findTarget(head, widgets, selectedId);
    if (t) {
      const patch = buildPatch(t, text, f, now);
      if (Object.keys(patch).length) return { action: 'update', targetId: t.id, widget: patch, message: `${nameOf(t)} güncellendi.` };
      return clarify('Bu değişikliği yerel kurallarla yapamıyorum. Ayarlardan bir yapay zekâ anahtarı eklersen daha serbest yazabilirsin.');
    }
  }
  const todoAdd = /(yapilacaklar\w*(a|ma)|listesine|listeme|listeye)\b.*\bekle/.test(f) && widgets.filter((w) => w.type === 'todo').at(-1);
  if (todoAdd) {
    const patch = buildPatch(todoAdd, text, f, now);
    if (patch.items) return { action: 'update', targetId: todoAdd.id, widget: patch, message: `${nameOf(todoAdd)} güncellendi.` };
  }

  const type = TYPE_WORDS.find(([, re]) => re.test(head))?.[0] ?? (/https?:\/\//.test(f) ? 'link' : null);
  if (!type) return clarify('Bunu bir kutuya çeviremedim. Geri sayım, yapılacaklar, not, saat, hava durumu, bağlantı, grafik, pomodoro ya da geçme notu isteyebilirsin.');
  const widget = createWidget(type, text, f, now);
  if (!widget) return clarify(type === 'chart' ? 'Grafiğe koyacağım sayıları da yazar mısın? Örneğin: “grafik: Pzt 3, Sal 5, Çar 2”.' : 'Bağlantının adresini de yazar mısın?');
  return { action: 'create', widget, message: `${CATALOG[type].label} kutusu hazır.` };
}
