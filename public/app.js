// The Wild Scout page: plain DOM, every value from the API set as text, never as HTML
import { $, api, h, isAddress, num, pct, price, tiny, usd } from './ui.js';
const MAX_BURN_BPS = 5000;
const HATCH_FEE_SOL = 0.005;

function open(mint, push = true) {
  if (push && location.pathname !== `/scout/${mint}`) history.pushState(null, '', `/scout/${mint}`);
  $('mint').value = mint;
  $('hero').classList.add('compact');
  run(mint);
}

async function run(mint) {
  const err = $('err');
  err.hidden = true;
  const box = $('report');
  box.hidden = false;
  box.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spin' }), 'Reading CoinGecko and Solana…'));
  $('go').disabled = true;
  try {
    const r = await api(`/api/scout/${mint}`);
    document.title = `${r.token.name} · Wild Scout`;
    box.replaceChildren(...report(r));
  } catch (e) {
    box.hidden = true;
    err.textContent = e.message;
    err.hidden = false;
  } finally {
    $('go').disabled = false;
  }
}

function report(r) {
  const t = r.token;
  const blocked = r.blockers.length > 0;
  const met = r.checks.filter((c) => c.met).length;
  const verdict = blocked
    ? ['bad', 'Not as it is', 'The Xomu program would refuse this mint. Here is why:']
    : r.readiness === 'ready'
      ? ['good', 'Ready for a Wild species', `The mint qualifies and the community meets all ${r.checks.length} goals.`]
      : r.readiness === 'promising'
        ? ['mid', 'Close', `The mint qualifies. The community meets ${met} of ${r.checks.length} goals.`]
        : ['low', 'Early', `The mint qualifies, but the community is still small: ${met} of ${r.checks.length} goals met.`];

  const head = h('div', { class: `headcard ${verdict[0]}` },
    h('div', { class: 'token' },
      t.image ? h('img', { src: t.image, alt: '' }) : h('span', { class: 'noimg big' }, t.symbol.slice(0, 2)),
      h('div', { class: 'name' },
        h('h2', {}, t.name, ' ', h('small', {}, t.symbol)),
        h('code', { title: r.mint }, `${r.mint.slice(0, 6)}…${r.mint.slice(-6)}`),
        t.links.length ? h('div', { class: 'links' }, t.links.map((l) => h('a', { href: l.url, target: '_blank', rel: 'noreferrer' }, l.label))) : null),
      h('div', { class: 'score', style: `--p:${blocked ? 0 : met / r.checks.length}`, title: `${met} of ${r.checks.length} community goals` },
        h('b', {}, blocked ? '–' : `${met}/${r.checks.length}`), h('small', {}, 'goals'))),
    h('dl', { class: 'stats' },
      stat('Price', price(t.priceUsd), h('small', { class: (t.change24h ?? 0) >= 0 ? 'up' : 'down' }, ' ', pct(t.change24h))),
      stat('Market cap', usd(t.marketCapUsd ?? t.fdvUsd)),
      stat('Volume 24h', usd(t.volume24hUsd)),
      stat('Holders', num(r.community.holders))),
    h('div', { class: 'verdict' },
      h('span', { class: 'mark' }, blocked ? '×' : r.readiness === 'ready' ? '✓' : 'i'),
      h('div', {}, h('b', {}, verdict[1]), h('p', {}, verdict[2]), blocked ? h('ul', {}, r.blockers.map((b) => h('li', {}, b))) : null)));

  const community = h('div', { class: 'card' },
    h('h3', {}, h('i', {}, '1'), 'Community', h('span', {}, 'CoinGecko')),
    h('div', { class: 'checks' }, r.checks.map((c) => {
      const shown = c.key === 'liquidity' ? usd(c.value) : c.key === 'age' && c.value !== null ? c.value.toLocaleString('en-US') : num(c.value);
      const goal = c.key === 'liquidity' ? usd(c.goal) : num(c.goal, 0);
      const w = Math.min(100, ((c.value ?? 0) / c.goal) * 100);
      return h('div', { class: c.met ? 'met' : '' },
        h('span', { class: 'top' }, h('b', {}, c.label), h('span', {}, shown, ' ', h('small', {}, `/ ${goal}`))),
        h('i', {}, h('em', { style: `width:${w}%` })));
    })),
    h('ul', { class: 'facts' },
      r.community.top10Pct !== null ? fact('Top 10 wallets hold', `${r.community.top10Pct.toFixed(1)}%`) : null,
      fact('Buys and sells in 24h', `${num(r.community.buys24h)} / ${num(r.community.sells24h)}`),
      r.community.firstPoolAt ? fact('First pool', new Date(r.community.firstPoolAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) : null));

  const c = r.chain;
  const badExt = c.found && c.extensions.some((e) => !e.allowed);
  const mint = h('div', { class: 'card' },
    h('h3', {}, h('i', {}, '1'), 'The mint', h('span', {}, 'Solana')),
    c.found
      ? h('ul', { class: 'rules' },
        rule('ok', 'Token program', c.program === 'spl' ? 'SPL Token' : 'Token-2022'),
        rule(c.freezeAuthority ? 'no' : 'ok', 'Freeze authority', c.freezeAuthority ? 'Set' : 'None'),
        rule(`${badExt ? 'no' : 'ok'}${c.extensions.length > 2 ? ' list' : ''}`, 'Extensions', c.extensions.length ? c.extensions.map((e) => e.name).join(', ') : 'None'),
        rule('fact', 'New tokens can be minted', c.mintAuthority ? 'Yes' : 'No'))
      : h('p', { class: 'muted' }, 'No mint account at this address on Solana mainnet.'),
    h('p', { class: 'note' }, 'The first three are enforced onchain, so every Xomu stays fully backed.'));

  return [head, h('div', { class: 'cols' }, community, mint), h('div', { class: 'cols' }, egg(r), wallet(r))];
}

const stat = (label, value, extra) => h('div', {}, h('dt', {}, label), h('dd', {}, value, extra ?? null));
const fact = (label, value) => h('li', {}, h('span', {}, label), h('b', {}, value));
const rule = (cls, label, value) => h('li', { class: cls }, h('span', { class: 'dot' }), h('span', {}, label), h('b', {}, value));

function egg(r) {
  const card = h('div', { class: 'card' }, h('h3', {}, h('i', {}, '2'), 'The egg', h('span', {}, 'Priced by CoinGecko')));
  const eggTokens = r.egg.tokens;
  const p = r.token.priceUsd;
  if (!eggTokens) return card.append(h('p', { class: 'muted' }, 'CoinGecko has no price for this token yet, so the egg cannot be sized.')), card;
  const out = h('div', { class: 'egg' });
  const note = h('p', { class: 'note' });
  const label = h('b', {});
  const draw = (bps) => {
    const burn = Math.round((eggTokens * bps) / 10000);
    label.textContent = `${bps / 100}%`;
    out.replaceChildren(
      cell('One egg', `${num(eggTokens, 0)} ${r.token.symbol}`, `about ${usd(eggTokens * p)}`),
      cell('Burned per hatch', num(burn), `about ${usd(burn * p)}`),
      cell('Hatch fee', `${HATCH_FEE_SOL} SOL`, `about ${r.solUsd ? usd(HATCH_FEE_SOL * r.solUsd) : '–'}`));
    note.textContent = `1,000 hatches burn ${num(burn * 1000)} ${r.token.symbol}, about ${usd(burn * 1000 * p)}. The rest stays inside each Xomu.`;
  };
  const slider = h('input', { type: 'range', min: 0, max: MAX_BURN_BPS, step: 500, value: 2000, oninput: (e) => draw(Number(e.target.value)) });
  draw(2000);
  card.append(out, h('label', { class: 'burn' }, h('span', {}, 'Burn per hatch ', label), slider), note);
  return card;
}

const cell = (k, v, s) => h('div', {}, h('small', {}, k), h('b', {}, v), h('span', {}, s));

function wallet(r) {
  const card = h('div', { class: 'card you' }, h('h3', {}, h('i', {}, '3'), 'Your wallet', h('span', {}, 'Solana')));
  const body = h('div', {}, h('p', {}, `See how many eggs your ${r.token.symbol || 'tokens'} would hatch.`));
  const provider = window.phantom?.solana ?? window.solana;
  const connect = h('button', { class: 'btn ghost', onclick: async () => {
    if (!provider) return void (body.replaceChildren(h('p', {}, 'No Solana wallet found in this browser. Install Phantom, or open this page in a wallet app.')));
    try {
      const { publicKey } = await provider.connect();
      const owner = publicKey.toString();
      body.replaceChildren(h('p', { class: 'muted' }, 'Reading your balance…'));
      const { amount } = await api(`/api/balance/${r.mint}/${owner}`);
      const eggs = r.egg.tokens ? Math.floor(amount / r.egg.tokens) : 0;
      body.replaceChildren(h('div', { class: 'held' },
        h('b', {}, `${num(amount)} ${r.token.symbol}`),
        h('span', {}, eggs > 0 ? `Enough for ${num(eggs, 0)} ${eggs === 1 ? 'egg' : 'eggs'}.` : 'Not enough for an egg yet.')));
      connect.remove();
    } catch (e) {
      body.replaceChildren(h('p', { class: 'muted' }, e.message || 'The wallet did not connect.'));
    }
  } }, 'Connect wallet');
  const share = `https://xomu.xyz/scout/${r.mint}`;
  card.append(body, connect, h('div', { class: 'cta' },
    h('a', { class: 'btn gold', href: share, target: '_blank', rel: 'noreferrer' }, 'See its species on xomu.xyz'),
    h('a', { class: 'btn ghost', href: `mailto:team@xomu.xyz?subject=${encodeURIComponent(`Wild species for ${r.token.symbol || r.token.name}`)}&body=${encodeURIComponent(`Token: ${r.token.name} (${r.mint})\n\nAbout our community:\n`)}` }, 'Bring it to Xomu')));
  return card;
}

async function loadTrending() {
  const box = $('trending');
  try {
    const { tokens } = await api('/api/trending');
    if (!tokens.length) throw new Error();
    box.replaceChildren(...tokens.map((t) => h('button', { class: 'tok', onclick: () => (open(t.mint), scrollTo({ top: 0, behavior: 'smooth' })) },
      t.image ? h('img', { src: t.image, alt: '', loading: 'lazy' }) : h('span', { class: 'noimg' }, t.symbol.slice(0, 2)),
      h('span', { class: 'tname' }, h('b', {}, t.name), h('small', {}, t.symbol)),
      h('span', { class: 'tnum' }, h('b', {}, price(t.priceUsd)), h('small', { class: (t.change24h ?? 0) >= 0 ? 'up' : 'down' }, pct(t.change24h))))));
  } catch {
    box.replaceChildren(h('p', { class: 'muted' }, 'Trending tokens did not load. Paste an address above instead.'));
  }
}

$('home').addEventListener('click', () => {
  history.pushState(null, '', '/');
  $('hero').classList.remove('compact');
  $('report').hidden = true;
  $('mint').value = '';
  document.title = 'Wild Scout · Xomu';
});
$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const m = $('mint').value.trim();
  if (!isAddress(m)) return void (($('err').textContent = 'Paste a Solana token address (the mint).'), ($('err').hidden = false));
  open(m);
});
for (const b of document.querySelectorAll('.try button')) b.addEventListener('click', () => open(b.dataset.mint));
addEventListener('popstate', () => {
  const m = location.pathname.match(/^\/scout\/([^/]+)$/)?.[1];
  if (m && isAddress(m)) open(m, false);
  else ($('hero').classList.remove('compact'), ($('report').hidden = true));
});
const first = location.pathname.match(/^\/scout\/([^/]+)$/)?.[1];
if (first && isAddress(first)) open(first, false);
loadTrending();
