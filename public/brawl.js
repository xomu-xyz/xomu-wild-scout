// The Token Brawl page: two token pickers, the matchup the server fought, trending fights and today's knockout
import { $, api, h, isAddress, pct, price } from './ui.js';

const PAIRS = [
  ['Bonk vs dogwifhat', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
  ['Popcat vs Bonk', '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
  ['Jupiter vs Raydium', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'],
];
const ROUND = ['Round of 16', 'Quarterfinals', 'Semifinals', 'Final'];
const state = { a: null, b: null };
const label = (t) => t.token?.symbol || t.symbol || t.token?.name || t.name;
const logo = (t, cls = '') => {
  const img = t.token ? t.token.image : t.image;
  return img ? h('img', { src: img, alt: '', loading: 'lazy', class: cls }) : h('span', { class: `noimg ${cls}` }, label(t).slice(0, 2));
};
const tone = (n) => ((n ?? 0) >= 0 ? 'up' : 'down');
const short = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
const value = (s) => (s.value === null ? '–' : s.unit === 'usd' ? `$${short(s.value)}` : short(s.value));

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
    logo(t), h('span', {}, h('b', {}, t.name), h('small', {}, t.symbol)), h('em', { class: tone(t.change24h) }, pct(t.change24h)))) : [h('p', { class: 'muted' }, 'No Solana token by that name. Paste its address instead.')]));
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (isAddress(q) || q.length < 2) return void (list.hidden = true);
    list.hidden = false;
    list.replaceChildren(h('p', { class: 'muted' }, 'Searching CoinGecko…'));
    timer = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q)}`).then((d) => show(d.tokens)).catch(() => show([])), 350);
  });
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); const q = input.value.trim(); if (isAddress(q)) choose(q); else list.querySelector('button')?.click(); } }, input);
  box.append(form, list);
  box.addEventListener('focusout', (e) => !box.contains(e.relatedTarget) && setTimeout(() => (list.hidden = true), 150));
  return input;
}

/// one side of the arena: the token, its glowing badge and what kind of beast it is
function corner(f, side, lead) {
  return h('div', { class: `corner ${side}${lead ? ' lead' : ''}` },
    h('header', {}, logo(f), h('div', {}, h('h3', {}, f.token.name), h('small', {}, `${f.token.symbol} · ${price(f.token.priceUsd)} `, h('span', { class: tone(f.token.change24h) }, pct(f.token.change24h))))),
    h('div', { class: 'badge' }, lead ? h('span', { class: 'fav' }, 'Favourite') : null, logo(f, 'big')),
    h('p', { class: 'kind' }, f.kind));
}

/// every stat side by side: the bars grow out from the middle and the stronger side lights up
function tape(a, b) {
  const ahead = (x, y) => x.stats.filter((s, i) => s.gene > y.stats[i].gene).length;
  const side = (f, k, n) => h('div', { class: `tside ${k}` }, logo(f), h('span', {}, h('b', {}, label(f)), h('small', {}, `${n} of ${f.stats.length} stats ahead`)));
  return h('section', { class: 'tape' },
    h('header', {}, side(a, 'a', ahead(a, b)), h('div', { class: 'ttitle' }, h('h3', {}, 'Head to head'), h('small', {}, 'Live CoinGecko numbers')), side(b, 'b', ahead(b, a))),
    a.stats.map((s, i) => {
      const o = b.stats[i];
      const w = s.gene === o.gene ? 'even' : s.gene > o.gene ? 'wa' : 'wb';
      return h('div', { class: `row ${w}` },
        h('span', { class: 'val a' }, value(s)),
        h('i', { class: 'meter a' }, h('em', { style: `width:${((s.gene + 1) / 16) * 100}%` })),
        h('span', { class: 'stat' }, h('b', {}, s.name), h('small', {}, s.from)),
        h('i', { class: 'meter b' }, h('em', { style: `width:${((o.gene + 1) / 16) * 100}%` })),
        h('span', { class: 'val b' }, value(o)));
    }),
    h('div', { class: 'row mom' },
      h('span', { class: `val a ${tone(a.token.change24h)}` }, pct(a.token.change24h)), h('span', {}),
      h('span', { class: 'stat' }, h('b', {}, 'Momentum'), h('small', {}, 'Price 24h')), h('span', {}),
      h('span', { class: `val b ${tone(b.token.change24h)}` }, pct(b.token.change24h))));
}

async function render() {
  const box = $('match');
  const open = !!state.a;
  $('hero').classList.toggle('compact', open);
  $('hot').hidden = open || !$('pairs-hot').childElementCount;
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
    const pa = Math.round((odds.a / odds.n) * 100);
    document.title = `${label(a)} vs ${label(b)} · Token Brawl`;
    const share = `https://xomu.xyz/brawl/${a.mint}/${b.mint}`;
    box.replaceChildren(
      h('div', { class: 'arena' },
        corner(a, 'a', odds.a > odds.b),
        h('div', { class: 'odds' },
          h('div', { class: 'pct' }, h('b', { class: odds.a >= odds.b ? 'hi' : '' }, `${pa}%`), h('span', {}, 'vs'), h('b', { class: odds.b > odds.a ? 'hi' : '' }, `${100 - pa}%`)),
          h('div', { class: 'bar' }, h('em', { style: `width:${pa}%` })),
          h('p', { class: 'call' }, winner ? [h('b', {}, label(winner)), ` won ${Math.max(odds.a, odds.b)} of ${odds.n} fights`] : h('b', {}, `Dead even over ${odds.n} fights`))),
        corner(b, 'b', odds.b > odds.a)),
      tape(a, b),
      h('div', { class: 'cols' },
        h('div', { class: 'card' }, h('h3', {}, winner ? `Why ${label(winner)} is ahead` : 'Why it is close', h('span', {}, 'From the market data')),
          h('ol', { class: 'why' }, m.reasons.map((r) => h('li', {}, r))),
          h('p', { class: 'note' }, `Same numbers, same ${odds.n} fights. Matchups and luck still count.`)),
        h('div', { class: 'card' }, h('h3', {}, 'Your turn', h('span', {}, 'xomu.xyz')),
          h('p', {}, 'See both beasts in 3D and take either side onto the board, 4 v 4 against the bot.'),
          h('div', { class: 'go' },
            h('a', { class: 'btn gold', href: share, target: '_blank', rel: 'noreferrer' }, logo(a), `Fight as ${label(a)}`),
            h('a', { class: 'btn ghost', href: share, target: '_blank', rel: 'noreferrer' }, logo(b), `Fight as ${label(b)}`)),
          h('div', { class: 'share' },
            h('a', { href: `https://x.com/intent/post?text=${encodeURIComponent(`${label(a)} vs ${label(b)} on Token Brawl: ${winner ? `${label(winner)} won ${Math.max(odds.a, odds.b)} of ${odds.n} fights` : 'dead even'}, with stats from live @coingecko data.`)}&url=${encodeURIComponent(share)}`, target: '_blank', rel: 'noreferrer' }, 'Post on X'),
            h('a', { href: `/scout/${a.mint}` }, `Scout ${label(a)}`),
            h('a', { href: `/scout/${b.mint}` }, `Scout ${label(b)}`)))));
  } catch (e) {
    box.hidden = true;
    $('err').textContent = e.message;
    $('err').hidden = false;
  }
}

async function loadHot() {
  try {
    const { tokens } = await api('/api/trending');
    const list = tokens.slice(0, 12);
    const side = (t) => h('span', { class: 'pside' }, logo(t), h('b', {}, t.symbol), h('small', { class: tone(t.change24h) }, pct(t.change24h)));
    $('pairs-hot').replaceChildren(...Array.from({ length: Math.floor(list.length / 2) }, (_, i) => [list[i * 2], list[i * 2 + 1]]).map(([x, y]) =>
      h('button', { class: 'pair', onclick: () => (go(x.mint, y.mint), scrollTo({ top: 0, behavior: 'smooth' })) }, side(x), h('span', { class: 'pvs' }, 'VS'), side(y))));
    $('hot').hidden = !!state.a || list.length < 4;
  } catch {
    $('hot').hidden = true;
  }
}

// the knockout as columns of matches joined by lines; the winner of each is lit
function bracket(d, by, rounds, champ) {
  const open = (m) => (go(m.a, m.b), scrollTo({ top: 0, behavior: 'smooth' }));
  const final = d.matches.find((m) => m.round === rounds[rounds.length - 1]);
  const cols = rounds.map((r, ri) => {
    const ms = d.matches.filter((m) => m.round === r);
    const cls = `round${ri ? ' in' : ''}${ri < rounds.length - 1 || champ ? ' out' : ''}${ms.length > 1 ? ' pairs' : ''}`;
    return h('div', { class: cls }, h('small', {}, ROUND[ROUND.length - rounds.length + r - 1]),
      h('div', { class: 'col' }, ms.map((m) => h('div', { class: 'slot' }, h('button', { class: 'match', onclick: () => open(m) },
        [m.a, m.b].map((mint, i) => {
          const odds = i ? m.odds.b : m.odds.a;
          return h('span', { class: `brow${mint === m.winner ? ' won' : ''}`, style: `--w:${odds}%` }, logo(by.get(mint)), h('b', {}, label(by.get(mint))), h('em', {}, String(odds)));
        }))))));
  });
  if (champ) {
    const won = final ? (final.winner === final.a ? final.odds.a : final.odds.b) : null;
    cols.push(h('div', { class: 'round in' }, h('small', {}, 'Champion'), h('div', { class: 'col' }, h('div', { class: 'slot' },
      h('div', { class: 'crown' }, logo(champ), h('b', {}, label(champ)), h('span', {}, champ.token.name), won === null ? null : h('small', {}, `Wins the final ${won} of 100`))))));
  }
  return h('div', { class: 'bracket' }, cols);
}

async function loadToday() {
  const box = $('today');
  try {
    const d = await api('/api/brawl/today');
    const by = new Map(d.field.map((t) => [t.mint, t]));
    const rounds = [...new Set(d.matches.map((m) => m.round))];
    const champ = by.get(d.champion);
    box.replaceChildren(
      h('div', { class: 'field' }, d.field.map((t, i) => h('button', { class: `ftok${t.mint === d.champion ? ' lead' : ''}`, onclick: () => (go(t.mint), scrollTo({ top: 0, behavior: 'smooth' })) },
        h('span', { class: 'seed' }, String(i + 1)), logo(t), h('b', { title: t.token.name }, label(t)), h('small', { class: tone(t.token.change24h) }, pct(t.token.change24h))))),
      h('div', { class: 'card' }, h('h3', {}, 'If it ended now', h('span', {}, 'Live CoinGecko numbers')),
        bracket(d, by, rounds, champ),
        h('p', { class: 'note' }, 'Fights won out of 100. Tap a match for details.')));
  } catch (e) {
    box.replaceChildren(h('p', { class: 'muted' }, e.message));
  }
}

picker($('pick-a'), 'a');
picker($('pick-b'), 'b');
$('swap').addEventListener('click', () => state.a && state.b && go(state.b, state.a));
$('home').addEventListener('click', () => go());
$('pairs').append(...PAIRS.map(([name, a, b]) => h('button', { onclick: () => go(a, b) }, name)));
const read = () => location.pathname.match(/^\/brawl\/([^/]+)(?:\/([^/]+))?$/);
addEventListener('popstate', () => { const m = read(); go(m?.[1], m?.[2], false); });
const m = read();
go(m && isAddress(m[1]) ? m[1] : undefined, m && m[2] && isAddress(m[2]) ? m[2] : undefined, false);
loadHot();
loadToday();
