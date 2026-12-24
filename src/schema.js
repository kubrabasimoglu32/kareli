// Kutu kataloğu: LLM yalnızca bu türlerden birini seçip parametrelerini doldurur.
// Hem tarayıcı hem Vercel fonksiyonu hem de testler bu dosyayı kullanır.

export const COLS = 12;
export const MAX_H = 8;
export const COLORS = ['blue', 'red', 'green', 'amber', 'violet'];

export const CATALOG = {
  note:      { label: 'Not',          min: [2, 2], size: [3, 2] },
  todo:      { label: 'Yapılacaklar', min: [3, 2], size: [3, 3] },
  countdown: { label: 'Geri sayım',   min: [3, 2], size: [4, 2] },
  clock:     { label: 'Saat',         min: [2, 2], size: [3, 2] },
  weather:   { label: 'Hava durumu',  min: [3, 2], size: [4, 2] },
  link:      { label: 'Bağlantılar',  min: [2, 2], size: [3, 2] },
  chart:     { label: 'Grafik',       min: [3, 2], size: [5, 3] },
  pomodoro:  { label: 'Pomodoro',     min: [3, 2], size: [3, 2] },
  passcalc:  { label: 'Geçme notu',   min: [3, 3], size: [4, 3] },
};
export const TYPES = Object.keys(CATALOG);
export const ACTIONS = ['create', 'update', 'delete', 'move', 'resize', 'clarify'];

const str = (max) => (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const num = (min, max) => (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const bool = (v) => typeof v === 'boolean';
const list = (max, check) => (v) => Array.isArray(v) && v.length <= max && v.every(check);

export function isLocalDate(v) {
  const m = typeof v === 'string' && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2})?$/.exec(v);
  if (!m) return false;
  const [y, mo, d, h, mi] = m.slice(1, 6).map(Number);
  const dt = new Date(y, mo - 1, d, h, mi);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d && h < 24 && mi < 60;
}
export function isSafeUrl(v) {
  try { return ['http:', 'https:'].includes(new URL(v).protocol) && v.length <= 500; } catch { return false; }
}
function isTimeZone(v) {
  try { new Intl.DateTimeFormat('tr', { timeZone: v }); return typeof v === 'string' && v.length > 0; } catch { return false; }
}

// tür -> alan -> [doğrulayıcı, zorunlu mu / varsayılan]
const REQUIRED = Symbol('zorunlu');
const FIELDS = {
  note: { text: [str(1000), REQUIRED] },
  todo: { items: [list(30, (i) => i && str(200)(i.text) && (i.done === undefined || bool(i.done))), []] },
  countdown: { target: [isLocalDate], start: [isLocalDate], showProgress: [bool, false] },
  clock: { timezone: [isTimeZone], showSeconds: [bool, false] },
  weather: { city: [str(80), REQUIRED] },
  link: { links: [(v) => list(12, (l) => l && str(80)(l.label) && isSafeUrl(l.url))(v) && v.length > 0, REQUIRED] },
  chart: {
    chartType: [(v) => v === 'bar' || v === 'line', 'bar'],
    labels: [(v) => list(24, str(40))(v) && v.length > 0, REQUIRED],
    values: [(v) => list(24, num(0, 1e9))(v) && v.length > 0, REQUIRED],
    unit: [str(16)],
  },
  pomodoro: { workMin: [num(1, 180), 25], breakMin: [num(1, 60), 5] },
  passcalc: {
    midterm: [num(0, 100), 50],
    midtermWeight: [num(1, 99), 40],
    passGrade: [num(1, 100), 50],
  },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Ham (güvenilmeyen) kutu tanımını doğrular. { ok, value } ya da { ok:false, error } döner. */
export function validateWidget(raw) {
  const fail = (error) => ({ ok: false, error });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('kutu tanımı bir nesne değil');
  if (typeof raw.type !== 'string' || !Object.hasOwn(CATALOG, raw.type)) return fail(`bilinmeyen kutu türü: ${String(raw.type).slice(0, 40)}`);
  const { label, min, size } = CATALOG[raw.type];
  const out = { type: raw.type };

  if (raw.title != null && !(typeof raw.title === 'string' && raw.title.length <= 80)) return fail('başlık geçersiz');
  out.title = raw.title?.trim() || label;
  if (raw.color != null) {
    if (!COLORS.includes(raw.color)) return fail('renk geçersiz');
    out.color = raw.color;
  } else out.color = 'blue';

  for (const [i, key] of ['w', 'h'].entries()) {
    const v = raw[key] ?? size[i];
    if (!num(-1e6, 1e6)(v)) return fail(`${key} sayı değil`);
    out[key] = clamp(Math.round(v), min[i], i ? MAX_H : COLS);
  }
  for (const [key, [check, fallback]] of Object.entries(FIELDS[raw.type])) {
    const v = raw[key];
    if (v == null) {
      if (fallback === REQUIRED) return fail(`${key} alanı eksik`);
      if (fallback !== undefined) out[key] = structuredClone(fallback);
    } else if (!check(v)) return fail(`${key} alanı geçersiz`);
    else out[key] = structuredClone(v);
  }
  if (out.type === 'todo') out.items = out.items.map((i) => ({ text: i.text.trim(), done: i.done === true }));
  if (out.type === 'link') out.links = out.links.map(({ label: l, url }) => ({ label: l, url }));
  if (out.type === 'chart' && out.labels.length !== out.values.length) return fail('etiket ve değer sayısı farklı');
  return { ok: true, value: out };
}

/** LLM'in (ya da yerel kuralların) kararını doğrular. Tuvaldeki kutular `widgets` ile gelir. */
export function validateDecision(raw, widgets = []) {
  const fail = (error) => ({ ok: false, error });
  if (!raw || typeof raw !== 'object') return fail('yanıt bir nesne değil');
  if (!ACTIONS.includes(raw.action)) return fail('bilinmeyen işlem');
  const message = typeof raw.message === 'string' ? raw.message.slice(0, 300) : '';
  if (raw.action === 'clarify') return { ok: true, value: { action: 'clarify', message } };
  if (raw.action === 'create') {
    const w = validateWidget(raw.widget);
    return w.ok ? { ok: true, value: { action: 'create', widget: w.value, message } } : w;
  }
  const target = widgets.find((w) => w.id === raw.targetId);
  if (!target) return fail('hedef kutu bulunamadı');
  const base = { action: raw.action, targetId: target.id, message };
  if (raw.action === 'delete') return { ok: true, value: base };
  if (raw.action === 'update') {
    const patch = Object.fromEntries(Object.entries(raw.widget ?? {}).filter(([, v]) => v != null));
    if (!Object.keys(patch).length) return fail('değişiklik boş');
    const w = validateWidget({ ...target, ...patch, type: target.type });
    return w.ok ? { ok: true, value: { ...base, widget: w.value } } : w;
  }
  // move / resize: göreli (dx,dy / dw,dh) tam sayılar
  const keys = raw.action === 'move' ? ['dx', 'dy'] : ['dw', 'dh'];
  const deltas = keys.map((k) => raw[k] ?? 0);
  if (!deltas.every(Number.isInteger) || deltas.every((d) => d === 0)) return fail('taşıma/boyut değeri geçersiz');
  return { ok: true, value: { ...base, [keys[0]]: deltas[0], [keys[1]]: deltas[1] } };
}

const S = { type: 'string' }, N = { type: 'number' }, I = { type: 'integer' }, B = { type: 'boolean' };
/** Gemini'ye gönderilen yapılandırılmış çıktı şeması. */
export const DECISION_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ACTIONS },
    targetId: { ...S, description: 'create ve clarify dışında zorunlu: tuvaldeki kutunun id değeri' },
    dx: I, dy: I, dw: I, dh: I,
    widget: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: TYPES },
        title: S,
        color: { type: 'string', enum: COLORS },
        w: I, h: I,
        text: S,
        items: { type: 'array', items: { type: 'object', properties: { text: S, done: B }, required: ['text', 'done'] } },
        target: { ...S, description: 'YYYY-MM-DDTHH:mm, yerel saat' },
        showProgress: B,
        timezone: { ...S, description: 'IANA saat dilimi, ör. Europe/Istanbul' },
        showSeconds: B,
        city: S,
        links: { type: 'array', items: { type: 'object', properties: { label: S, url: S }, required: ['label', 'url'] } },
        chartType: { type: 'string', enum: ['bar', 'line'] },
        labels: { type: 'array', items: S },
        values: { type: 'array', items: N },
        unit: S,
        workMin: N, breakMin: N,
        midterm: N, midtermWeight: N, passGrade: N,
      },
    },
    message: { ...S, description: 'Kullanıcıya tek cümlelik Türkçe açıklama' },
  },
  required: ['action', 'message'],
};
