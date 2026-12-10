// The Token Brawl page: two token pickers, the matchup the server fought, and today's knockout
import { $, api, h, isAddress, pct, price } from './ui.js';

const PAIRS = [
  ['Bonk vs dogwifhat', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
  ['Popcat vs Bonk', '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
  ['Jupiter vs Raydium', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'],
];
const ROUND = ['Quarterfinals', 'Semifinals', 'Final'];
const state = { a: null, b: null };
const label = (t) => t.token.symbol || t.token.name;
const logo = (t) => (t.token.image ? h('img', { src: t.token.image, alt: '', loading: 'lazy' }) : h('span', { class: 'noimg' }, label(t).slice(0, 2)));

function go(a, b, push = true) {
  const path = a ? `/brawl/${a}${b ? `/${b}` : ''}` : '/brawl';
  if (push && location.pathname !== path) history.pushState(null, '', path);
  state.a = a ?? null;
  state.b = b ?? null;
  render();
}

/// a search box backed by CoinGecko's pool search; an address works too
function picker(box, side) {
  const input = h('input', { placeholder: 'Name, symbol or address', spellcheck: 'false', autocomplete: 'off', 'aria-label': side === 'a' ? 'First token' : 'Second token' });
  const list = h('div', { class: 'list', hidden: true });
  let timer = 0;
  const choose = (mint) => {
    list.hidden = true;
    input.value = '';
    if (side === 'a') go(mint, state.b && state.b !== mint ? state.b : undefined);
    else go(state.a ?? mint, state.a ? mint : undefined);
  };
  const show = (tokens) => list.replaceChildren(...(tokens.length ? tokens.map((t) => h('button', { type: 'button', onclick: () => choose(t.mint) },
    t.image ? h('img', { src: t.image, alt: '', loading: 'lazy' }) : h('span', { class: 'noimg' }, t.symbol.slice(0, 2)),
    h('span', {}, h('b', {}, t.name), h('small', {}, t.symbol)),
    h('em', { class: (t.change24h ?? 0) >= 0 ? 'up' : 'down' }, pct(t.change24h)))) : [h('p', { class: 'muted' }, 'No Solana token by that name. Paste its address instead.')]));
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (isAddress(q)) return void (list.hidden = true);
    if (q.length < 2) return void (list.hidden = true);
    list.hidden = false;
    list.replaceChildren(h('p', { class: 'muted' }, 'Searching CoinGecko…'));
    timer = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q)}`).then((d) => show(d.tokens)).catch(() => show([])), 350);
  });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); const q = input.value.trim(); if (isAddress(q)) choose(q); else list.querySelector('button')?.click(); } }, input);
  box.append(form, list);
  box.addEventListener('focusout', (e) => !box.contains(e.relatedTarget) && setTimeout(() => (list.hidden = true), 150));
}

function fighter(f, wins, n, lead) {
  return h('article', { class: `fighter${lead ? ' lead' : ''}` },
    h('header', {}, logo(f), h('div', {}, h('h3', {}, f.token.name), h('small', {}, `${f.token.symbol} · ${price(f.token.priceUsd)} `, h('span', { class: (f.token.change24h ?? 0) >= 0 ? 'up' : 'down' }, pct(f.token.change24h))))),
    h('p', { class: 'kind' }, f.kind),
    h('ul', { class: 'bars' }, f.stats.map((s) => h('li', {},
      h('span', {}, h('b', {}, s.name), h('small', {}, `${s.from}: ${s.value === null ? 'no data' : s.unit === 'usd' ? `$${short(s.value)}` : short(s.value)}`)),
      h('i', {}, h('em', { style: `width:${((s.gene + 1) / 16) * 100}%` }))))),
    h('p', { class: 'wins' }, h('b', {}, String(wins)), ` of ${n} fights won`));
}
const short = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));

async function render() {
  const box = $('match');
  $('err').hidden = true;
  if (!state.a || !state.b) {
    box.hidden = !state.a;
    if (state.a) box.replaceChildren(h('div', { class: 'loading' }, 'First token is in. Pick a second token to fight it.'));
    return;
  }
  box.hidden = false;
  box.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spin' }), 'Reading both tokens from CoinGecko and running 200 fights…'));
  try {
    const m = await api(`/api/brawl/${state.a}/${state.b}`);
    const { a, b, odds } = m;
    const winner = odds.a === odds.b ? null : odds.a > odds.b ? a : b;
    document.title = `${label(a)} vs ${label(b)} · Token Brawl`;
    const share = `https://xomu.xyz/brawl/${a.mint}/${b.mint}`;
    box.replaceChildren(
      h('div', { class: 'ring' },
        fighter(a, odds.a, odds.n, odds.a > odds.b),
        h('div', { class: 'mid' },
          h('span', { class: 'vs big' }, 'VS'),
          h('div', { class: 'bar' }, h('em', { style: `width:${(odds.a / odds.n) * 100}%` })),
          h('p', { class: 'call' }, winner ? h('b', {}, label(winner)) : h('b', {}, 'Dead even'), winner ? `wins ${Math.max(odds.a, odds.b)} of ${odds.n}` : ''),
          h('button', { class: 'swap', onclick: () => go(state.b, state.a) }, 'Swap sides')),
        fighter(b, odds.b, odds.n, odds.b > odds.a)),
      h('div', { class: 'cols' },
        h('div', { class: 'card' }, h('h3', {}, 'Why', h('span', {}, 'From the market data')), h('ul', { class: 'why' }, m.reasons.map((r) => h('li', {}, r))),
          h('p', { class: 'note' }, 'Each fight uses three fresh beasts per token with their own moves, so matchups still matter. The same numbers always give the same fights.')),
        h('div', { class: 'card' }, h('h3', {}, 'Play it', h('span', {}, 'xomu.xyz')), h('p', {}, 'See both beasts in 3D and take control of either side against the bot.'),
          h('div', { class: 'cta' },
            h('a', { class: 'btn gold', href: share, target: '_blank', rel: 'noreferrer' }, `Fight as ${label(a)}`),
            h('a', { class: 'btn ghost', href: `https://x.com/intent/post?text=${encodeURIComponent(`${label(a)} vs ${label(b)} on Token Brawl: ${winner ? `${label(winner)} won ${Math.max(odds.a, odds.b)} of ${odds.n} fights` : 'dead even'}, with stats from live @coingecko data.`)}&url=${encodeURIComponent(share)}`, target: '_blank', rel: 'noreferrer' }, 'Post on X'),
            h('a', { class: 'btn ghost', href: `/scout/${a.mint}` }, `Scout ${label(a)}`)))));
  } catch (e) {
    box.hidden = true;
    $('err').textContent = e.message;
    $('err').hidden = false;
  }
}

async function loadToday() {
  const box = $('today');
  try {
    const d = await api('/api/brawl/today');
    const by = new Map(d.field.map((t) => [t.mint, t]));
    const rounds = [...new Set(d.matches.map((m) => m.round))];
    const champ = by.get(d.champion);
    box.replaceChildren(h('div', { class: 'bracket' },
      rounds.map((r) => h('div', { class: 'round' }, h('small', {}, ROUND[ROUND.length - rounds.length + r - 1]),
        d.matches.filter((m) => m.round === r).map((m) => h('button', { class: 'match', onclick: () => (go(m.a, m.b), scrollTo({ top: 0, behavior: 'smooth' })) },
          [m.a, m.b].map((mint, i) => h('span', { class: mint === m.winner ? 'won' : '' }, logo(by.get(mint)), h('b', {}, label(by.get(mint))), h('em', {}, String(i ? m.odds.b : m.odds.a)))))))),
      champ ? h('div', { class: 'round' }, h('small', {}, 'Champion'), h('div', { class: 'champ' }, logo(champ), h('b', {}, label(champ)))) : null));
  } catch (e) {
    box.replaceChildren(h('p', { class: 'muted' }, e.message));
  }
}

picker($('pick-a'), 'a');
picker($('pick-b'), 'b');
$('pairs').append(...PAIRS.map(([name, a, b]) => h('button', { onclick: () => go(a, b) }, name)));
const read = () => location.pathname.match(/^\/brawl\/([^/]+)(?:\/([^/]+))?$/);
addEventListener('popstate', () => { const m = read(); go(m?.[1], m?.[2], false); });
const m = read();
if (m && isAddress(m[1]) && (!m[2] || isAddress(m[2]))) go(m[1], m[2], false);
loadToday();
