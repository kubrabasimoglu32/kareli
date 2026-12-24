import { isDeepStrictEqual } from 'node:util';
import { validateDecision } from '../src/schema.js';
const norm = (v) => (typeof v === 'string' ? v.toLocaleLowerCase('tr').replace(/[/.]$/, '') : Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)])) : v);
/** Şema + tür + beklenen alanlar. Hata listesi döner (boşsa geçti). */
export function check(raw, expect) {
  const d = validateDecision(raw, []);
  if (!d.ok) return [`şema: ${d.error}`];
  if (d.value.action !== 'create') return [`create beklenirken ${d.value.action}`];
  return Object.entries(expect).flatMap(([path, want]) => {
    const got = path.split('.').reduce((o, k) => o?.[k], d.value.widget);
    return isDeepStrictEqual(norm(got), norm(want)) ? [] : [`${path}: beklenen ${JSON.stringify(want)}, gelen ${JSON.stringify(got)}`];
  });
}
