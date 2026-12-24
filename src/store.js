// Yerel oturum ve kalıcılık. Her kullanıcının tuvali kendi adıyla ayrı anahtarda durur.
import { validateWidget, COLS } from './schema.js';

const P = 'kareli:';
const read = (k) => { try { return JSON.parse(localStorage.getItem(P + k)); } catch { return null; } };
/** @returns {boolean} yazılabildiyse true (kota dolu ya da depolama kapalıysa false) */
const write = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); return true; } catch { return false; } };
const drop = (k) => { try { localStorage.removeItem(P + k); } catch { /* depolama kapalı */ } };

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hash(password, salt) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 210_000 }, key, 256));
}

export const normalizeName = (n) => n.trim().toLocaleLowerCase('tr');

export async function login(name, password) {
  const id = normalizeName(name);
  if (!/^[\p{L}\d._-]{2,24}$/u.test(id)) return { error: 'Kullanıcı adı 2–24 karakter olmalı; harf, rakam, nokta, tire kullanabilirsin.' };
  if (password.length < 4) return { error: 'Parola en az 4 karakter olmalı.' };
  const key = `user:${id}`;
  const user = read(key);
  if (user) {
    if ((await hash(password, user.salt)) !== user.hash) return { error: 'Bu kullanıcı adı bu tarayıcıda kayıtlı ve parola eşleşmiyor.' };
  } else {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    if (!write(key, { salt, hash: await hash(password, salt) })) return { error: 'Tarayıcı depolaması kapalı ya da dolu. Gizli sekmedeysen normal sekmede dene.' };
  }
  write('session', id);
  return { user: id };
}
export const session = () => { const id = read('session'); return typeof id === 'string' && read(`user:${id}`) ? id : null; };
export const logout = () => drop('session');

/** Kayıtlı kutuları okur; bozuk olanları ayıklar ve kaç tane atıldığını bildirir. */
export function loadCanvas(user) {
  const raw = read(`canvas:${user}`);
  const widgets = [];
  let dropped = 0;
  for (const r of Array.isArray(raw) ? raw : []) {
    const v = validateWidget(r);
    const pos = v.ok && typeof r.id === 'string' && Number.isInteger(r.x) && Number.isInteger(r.y) && r.x >= 0 && r.y >= 0 && r.y < 1000 && r.x + v.value.w <= COLS;
    if (pos && !widgets.some((w) => w.id === r.id)) widgets.push({ ...v.value, id: r.id, x: r.x, y: r.y });
    else dropped++;
  }
  return { widgets, dropped };
}
export const saveCanvas = (user, widgets) => write(`canvas:${user}`, widgets);
export const canvasKey = (user) => `${P}canvas:${user}`;

export const loadSettings = (user) => read(`settings:${user}`) ?? {};
export const saveSettings = (user, s) => write(`settings:${user}`, s);
export const loadTimer = (id) => read(`timer:${id}`);
export const saveTimer = (id, t) => (t ? write(`timer:${id}`, t) : drop(`timer:${id}`));
