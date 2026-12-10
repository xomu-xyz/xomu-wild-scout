// Helpers both pages share: an element builder that only ever sets text, and number formats

/// builds an element; strings and numbers become text nodes
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

export const SUB = '₀₁₂₃₄₅₆₇₈₉';
export function tiny(n) {
  if (!(n > 0)) return '0';
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
  const zeros = Math.floor(-Math.log10(n));
  if (zeros < 4) return n.toFixed(zeros + 4).replace(/0+$/, '');
  const digits = (n * 10 ** (zeros + 4)).toFixed(0).slice(0, 4).replace(/0+$/, '') || '0';
  return `0.0${String(zeros).split('').map((d) => SUB[d]).join('')}${digits}`;
}
export const price = (n) => (n ? `$${tiny(n)}` : '–');
export function num(n, d = 1) {
  if (n === null || n === undefined) return '–';
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(d)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(d)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(d)}K`;
  return a % 1 ? n.toFixed(2) : String(n);
}
export const usd = (n) => (n === null || n === undefined ? '–' : n >= 1 ? `$${num(n, 2)}` : price(n));
export const pct = (n) => (n === null || n === undefined ? '–' : `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`);

export async function api(path) {
  const r = await fetch(path);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Loading failed (${r.status}). Try again.`);
  return body;
}
export const $ = (id) => document.getElementById(id);
export const isAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
