// Hazır bileşenler: doğrulanmış kutu tanımını çizer. Metin yalnızca textContent ile yazılır, HTML çalıştırılmaz.
import { loadTimer, saveTimer } from './store.js';

/** Küçük DOM yardımcısı: h('div.sinif', {özellikler}, ...çocuklar) */
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.filter((x) => x != null && x !== false));
  return el;
}
export function svg(paths, viewBox = '0 0 24 24') {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', viewBox); s.setAttribute('aria-hidden', 'true');
  for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}
const pad = (n) => String(n).padStart(2, '0');
const fmt = new Intl.NumberFormat('tr', { maximumFractionDigits: 1 });
export const toLocalIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Her çizici: (kutu, gövde, change) => tick() | undefined. change(patch) kutuyu günceller ve kaydeder.
const RENDER = {
  note(w, body) { body.append(h('p.note', { textContent: w.text })); },

  todo(w, body, change) {
    const set = (items, focus) => change({ items }, focus);
    const input = h('input', { placeholder: 'Madde ekle', maxLength: 200, 'aria-label': 'Yeni madde' });
    body.append(
      h('ul.todo', {}, ...w.items.map((it, i) => h(it.done ? 'li.done' : 'li', {},
        h('label', {}, h('input', { type: 'checkbox', checked: it.done, onchange: () => set(w.items.map((x, j) => (j === i ? { ...x, done: !x.done } : x)), `check:${i}`) }), h('span', { textContent: it.text })),
        h('button', { type: 'button', textContent: '×', 'aria-label': `${it.text} maddesini sil`, onclick: () => set(w.items.filter((_, j) => j !== i)) })))),
      w.items.length < 30 && h('form.add', { onsubmit: (e) => { e.preventDefault(); const text = input.value.trim(); if (text) set([...w.items, { text, done: false }], 'add'); } },
        input, h('button', { type: 'submit', textContent: 'Ekle' })),
    );
  },

  countdown(w, body, change) {
    if (!w.target) {
      const input = h('input', { type: 'datetime-local', 'aria-label': 'Hedef tarih ve saat' });
      body.append(h('form.mid', { onsubmit: (e) => { e.preventDefault(); if (input.value) change({ target: input.value }); } },
        h('p', { textContent: 'Ne zaman?' }), h('div.row', {}, input, h('button', { type: 'submit', textContent: 'Tarihi koy' }))));
      return;
    }
    const target = new Date(w.target);
    const cells = ['gün', 'saat', 'dk', 'sn'].map((u) => { const n = document.createTextNode(''); return { n, el: h('span.big', {}, n, h('span', { textContent: u })) }; });
    const count = h('div.count', {}, ...cells.map((c) => c.el));
    const over = h('p.big', { textContent: 'Süre doldu', hidden: true });
    const fill = h('i');
    const pct = h('p.sub');
    body.append(h('div.mid', {}, count, over,
      w.showProgress && h('div.track', {}, fill), w.showProgress && pct),
    h('p.sub', { textContent: target.toLocaleString('tr', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit' }) }));
    return () => {
      const now = Date.now();
      const s = Math.max(0, Math.floor((target - now) / 1000));
      [Math.floor(s / 86400), pad(Math.floor(s / 3600) % 24), pad(Math.floor(s / 60) % 60), pad(s % 60)].forEach((v, i) => { cells[i].n.data = v; });
      count.hidden = s === 0; over.hidden = s > 0;
      if (w.showProgress) {
        const start = w.start ? +new Date(w.start) : now;
        const p = target <= start ? 100 : Math.min(100, Math.max(0, ((now - start) / (target - start)) * 100));
        fill.style.width = `${p}%`;
        pct.textContent = `Eklendiğinden beri sürenin %${fmt.format(p)} kadarı geçti`;
      }
    };
  },

  clock(w, body) {
    const time = h('p.big'), date = h('p.sub');
    body.append(h('div.mid', {}, time, date));
    const tz = w.timezone ? { timeZone: w.timezone } : {};
    const t = new Intl.DateTimeFormat('tr', { hour: '2-digit', minute: '2-digit', ...(w.showSeconds && { second: '2-digit' }), ...tz });
    const d = new Intl.DateTimeFormat('tr', { weekday: 'long', day: 'numeric', month: 'long', ...tz });
    return () => { const n = new Date(); time.textContent = t.format(n); date.textContent = d.format(n); };
  },

  weather(w, body) {
    const load = async () => {
      body.replaceChildren(h('p.sub.mid', { textContent: 'Hava durumu alınıyor…' }));
      try {
        const x = await getWeather(w.city);
        const [text, icon] = describe(x.code);
        body.replaceChildren(h('div.wx.mid', {}, svg(icon), h('div', {},
          h('p.big', { textContent: `${Math.round(x.temp)}°` }),
          h('p', { textContent: `${text}, ${x.place}` }),
          h('p.sub', { textContent: `En yüksek ${Math.round(x.max)}°, en düşük ${Math.round(x.min)}°` }))));
      } catch (e) {
        body.replaceChildren(h('div.mid', {}, h('p', { textContent: e.message === 'city' ? `“${w.city}” adında bir yer bulunamadı.` : 'Hava durumu alınamadı. Bağlantını kontrol et.' }),
          h('button', { type: 'button', textContent: 'Tekrar dene', onclick: load })));
      }
    };
    load();
  },

  link(w, body) {
    body.append(h('div.links', {}, ...w.links.map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', textContent: l.label }))));
  },

  chart(w, body) {
    const max = Math.max(...w.values, 0) || 1;
    const val = (v) => `${fmt.format(v)}${w.unit ? ` ${w.unit}` : ''}`;
    if (w.chartType === 'line') {
      const pts = w.values.map((v, i) => [((i + 0.5) / w.values.length) * 100, 100 - (v / max) * 100]);
      const line = svg([`M${pts.map((p) => p.join(' ')).join('L')}`], '0 0 100 100');
      line.setAttribute('preserveAspectRatio', 'none');
      line.firstChild.setAttribute('vector-effect', 'non-scaling-stroke');
      const plot = h('div.line-plot', {}, line, ...pts.map(([x, y], i) => { const b = h('b', { textContent: val(w.values[i]) }); b.style.left = `${x}%`; b.style.top = `${y}%`; return b; }));
      body.append(plot, h('div.line-labs', {}, ...w.labels.map((l) => h('span', { textContent: l, title: l }))));
    } else {
      body.append(h('div.chart', {}, ...w.values.map((v, i) => {
        const bar = h('i'); bar.style.height = `${(v / max) * 82}%`;
        return h('div.bar-col', {}, h('div.plot', {}, h('span', { textContent: val(v) }), bar), h('span.lab', { textContent: w.labels[i], title: w.labels[i] }));
      })));
    }
  },

  pomodoro(w, body) {
    const len = (phase) => (phase === 'work' ? w.workMin : w.breakMin) * 60;
    const sig = `${w.workMin}/${w.breakMin}`;
    let t = w.id && loadTimer(w.id);
    if (!t || t.sig !== sig) t = { sig, phase: 'work', left: len('work'), endsAt: null };
    const time = h('p.big'), label = h('p.sub');
    const go = h('button', { type: 'button', onclick: () => { if (t.endsAt) { t.left = left(); t.endsAt = null; } else t.endsAt = Date.now() + t.left * 1000; save(); } });
    const left = () => (t.endsAt ? Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000)) : t.left);
    const save = () => { if (w.id) saveTimer(w.id, t); tick(); };
    const tick = () => {
      if (t.endsAt && left() === 0) { t.phase = t.phase === 'work' ? 'break' : 'work'; t.left = len(t.phase); t.endsAt = null; if (w.id) saveTimer(w.id, t); }
      const s = left();
      time.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
      const untouched = !t.endsAt && t.left === len(t.phase);
      label.textContent = t.phase === 'work' ? (untouched ? 'Çalışma zamanı' : t.endsAt ? 'Çalışıyorsun' : 'Duraklatıldı') : (t.endsAt ? 'Moladasın' : 'Mola zamanı');
      go.textContent = t.endsAt ? 'Duraklat' : 'Başlat';
    };
    body.append(h('div.mid', {}, time, label), h('div.pomo', {}, go,
      h('button', { type: 'button', textContent: 'Sıfırla', onclick: () => { t = { sig, phase: 'work', left: len('work'), endsAt: null }; save(); } })));
    return tick;
  },

  passcalc(w, body, change) {
    const big = h('p.big'), note = h('p.sub');
    const cur = { midterm: w.midterm, midtermWeight: w.midtermWeight, passGrade: w.passGrade };
    const show = () => {
      const need = neededFinal(cur);
      big.textContent = need > 100 ? '—' : fmt.format(need);
      note.textContent = need > 100 ? `Final 100 olsa bile ortalama ${cur.passGrade} olmuyor (${fmt.format(need)} gerekir).` : need === 0 ? 'Vize notun geçmek için yetiyor.' : 'finalden almam gereken en düşük not';
    };
    const row = (key, text, min, max) => {
      const input = h('input', { type: 'number', min, max, step: 'any', value: cur[key], id: `${key}-${w.id}`,
        oninput: () => { const v = input.valueAsNumber; if (Number.isFinite(v) && v >= min && v <= max) { cur[key] = v; show(); } },
        onchange: () => { input.value = cur[key]; change({ [key]: cur[key] }, null, true); } });
      const l = h('label', { textContent: text }); l.htmlFor = input.id;
      return [l, input];
    };
    show();
    body.append(h('div.verdict', {}, big, note), h('div.calc', {}, ...row('midterm', 'Vize notum', 0, 100), ...row('midtermWeight', 'Vizenin ağırlığı (%)', 1, 99), ...row('passGrade', 'Geçme notu', 1, 100)));
  },
};

/** Geçmek için gereken final notu; bir ondalığa yukarı yuvarlanır. */
export function neededFinal({ midterm, midtermWeight, passGrade }) {
  const need = (passGrade * 100 - midterm * midtermWeight) / (100 - midtermWeight);
  return Math.max(0, Math.ceil(need * 10 - 1e-9) / 10);
}

export function renderBody(widget, body, change) {
  body.replaceChildren();
  try {
    const tick = RENDER[widget.type](widget, body, change);
    tick?.();
    return tick;
  } catch (e) {
    console.error('Kutu çizilemedi', e);
    body.replaceChildren(h('p', { textContent: 'Bu kutu çizilemedi. Silebilir ya da yeniden isteyebilirsin.' }));
  }
}

// --- Open-Meteo: anahtarsız ve ücretsiz ---
const cache = new Map();
async function getWeather(city) {
  const k = city.toLocaleLowerCase('tr');
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 600_000) return hit.data;
  const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(10_000) }); if (!r.ok) throw new Error('http'); return r.json(); };
  const place = (await get(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(city)}`)).results?.[0];
  if (!place) throw new Error('city');
  const f = await get(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`);
  const data = { place: place.name, temp: f.current.temperature_2m, code: f.current.weather_code, max: f.daily.temperature_2m_max[0], min: f.daily.temperature_2m_min[0] };
  if (![data.temp, data.max, data.min].every(Number.isFinite)) throw new Error('http');
  cache.set(k, { at: Date.now(), data });
  return data;
}
const CLOUD = 'M7 17a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 10.5a3.3 3.3 0 0 1 0 6.5Z';
function describe(code) {
  if (code === 0) return ['Açık', ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19']];
  if (code <= 2) return ['Parçalı bulutlu', [CLOUD]];
  if (code === 3) return ['Kapalı', [CLOUD]];
  if (code <= 48) return ['Sisli', ['M4 8h16M4 12h16M4 16h16']];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['Karlı', [CLOUD, 'M8 20v.5M12 20v.5M16 20v.5']];
  if (code >= 95) return ['Gök gürültülü', [CLOUD, 'm12 17-2 3h3l-2 3']];
  return ['Yağmurlu', [CLOUD, 'M8 20l-1 2M12 20l-1 2M16 20l-1 2']];
}
