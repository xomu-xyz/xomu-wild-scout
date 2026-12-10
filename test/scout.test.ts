import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { balanceOf, buildReport, geckoRequest, niceTokens, parseMint, scout, SPL_TOKEN, TOKEN_2022, trending, type Fetch } from '../src/scout';
import { app, config } from '../src/server';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const DAY = 86_400_000;
const NOW = Date.parse('2026-12-10T00:00:00Z');

/// an SPL mint account: 82 bytes, or a Token-2022 one with TLV extensions after byte 166
function mintBytes(o: { freeze?: boolean; mintAuth?: boolean; decimals?: number; ext?: [number, number][] } = {}) {
  const size = o.ext ? 166 + o.ext.reduce((a, [, len]) => a + 4 + len, 0) : 82;
  const d = new Uint8Array(size);
  const v = new DataView(d.buffer);
  v.setUint32(0, o.mintAuth ? 1 : 0, true);
  v.setBigUint64(36, 1_000_000n, true);
  d[44] = o.decimals ?? 6;
  d[45] = 1;
  v.setUint32(46, o.freeze ? 1 : 0, true);
  if (o.ext) {
    d[165] = 1;
    let at = 166;
    for (const [type, len] of o.ext) (v.setUint16(at, type, true), v.setUint16(at + 2, len, true), (at += 4 + len));
  }
  return d;
}

const tokenBody = (o: { price?: string; reserve?: string; pools?: { created: string; traders: number }[] } = {}) => ({
  data: { attributes: { name: 'Bonk', symbol: 'Bonk', decimals: 5, price_usd: o.price ?? '0.000002', total_reserve_in_usd: o.reserve ?? '1300000', volume_usd: { h24: '470000' }, market_cap_usd: '168000000', coingecko_coin_id: 'bonk' } },
  included: (o.pools ?? [{ created: '2023-07-05T14:33:04Z', traders: 3000 }]).map((p) => ({
    type: 'pool',
    attributes: { pool_created_at: p.created, price_change_percentage: { h24: '0.76' }, transactions: { h24: { buys: 10, sells: 12, unique_traders: p.traders } } },
  })),
});
const infoBody = (holders = 1_015_419) => ({
  data: { attributes: { image: { large: 'https://coin-images.coingecko.com/bonk.jpg' }, websites: ['https://www.bonkcoin.com'], twitter_handle: 'bonk_inu', discord_url: 'javascript:alert(1)', description: 'A dog coin.', categories: ['Meme'], holders: { count: holders, distribution_percentage: { top_10: '40.96' } } } },
});

describe('parseMint', () => {
  it('reads a plain SPL mint', () => {
    const m = parseMint(SPL_TOKEN, mintBytes({ mintAuth: true, decimals: 5 }))!;
    expect(m).toMatchObject({ program: 'spl', decimals: 5, mintAuthority: true, freezeAuthority: false, supply: '1000000', extensions: [] });
  });

  it('lists Token-2022 extensions and flags the ones Wild coins refuse', () => {
    const m = parseMint(TOKEN_2022, mintBytes({ ext: [[18, 64], [1, 108], [14, 64]] }))!;
    expect(m.program).toBe('token-2022');
    expect(m.extensions.map((e) => [e.name, e.allowed])).toEqual([['Metadata pointer', true], ['Transfer fee', false], ['Transfer hook', false]]);
  });

  it('refuses accounts that are not mints', () => {
    expect(parseMint('11111111111111111111111111111111', mintBytes())).toBeNull();
    expect(parseMint(SPL_TOKEN, new Uint8Array(40))).toBeNull();
  });
});

describe('buildReport', () => {
  it('turns CoinGecko data and the mint into a report', () => {
    const r = buildReport(MINT, tokenBody(), infoBody(), parseMint(SPL_TOKEN, mintBytes())!, 150, 'pro', NOW);
    expect(r.token).toMatchObject({ name: 'Bonk', symbol: 'BONK', priceUsd: 0.000002, change24h: 0.76, coingeckoId: 'bonk' });
    expect(r.community).toMatchObject({ holders: 1_015_419, top10Pct: 40.96, traders24h: 3000, buys24h: 10, sells24h: 12, pools: 1 });
    expect(r.readiness).toBe('ready');
    expect(r.blockers).toEqual([]);
    expect(r.egg).toMatchObject({ tokens: 2_000_000, targetUsd: 5 });
    expect(r.source.coingecko).toBe('pro');
  });

  it('keeps only https links', () => {
    const r = buildReport(MINT, tokenBody(), infoBody(), parseMint(SPL_TOKEN, mintBytes())!, null, 'public', NOW);
    expect(r.token.links.map((l) => l.label)).toEqual(['bonkcoin.com', '@bonk_inu']);
  });

  it('names what the program would refuse', () => {
    const r = buildReport(MINT, tokenBody(), infoBody(), parseMint(TOKEN_2022, mintBytes({ freeze: true, ext: [[1, 108]] }))!, null, 'public', NOW);
    expect(r.blockers).toHaveLength(2);
    expect(r.blockers[0]).toMatch(/freeze authority/);
    expect(r.blockers[1]).toMatch(/Transfer fee/);
  });

  it('grades a young, small community as early', () => {
    const young = new Date(NOW - 3 * DAY).toISOString();
    const r = buildReport(MINT, tokenBody({ reserve: '8000', pools: [{ created: young, traders: 40 }] }), infoBody(300), parseMint(SPL_TOKEN, mintBytes())!, null, 'public', NOW);
    expect(r.community.ageDays).toBe(3);
    expect(r.checks.every((c) => !c.met)).toBe(true);
    expect(r.readiness).toBe('early');
  });
});

it('rounds egg sizes to numbers people can say', () => {
  expect([niceTokens(2_616_000), niceTokens(140), niceTokens(4_100), niceTokens(0.3), niceTokens(0)]).toEqual([2_000_000, 100, 5_000, 0.2, 0]);
});

describe('CoinGecko requests', () => {
  it('uses the header and host of each plan', () => {
    expect(geckoRequest({ geckoKey: 'k', geckoPlan: 'pro' }, '/x')).toEqual({ url: 'https://pro-api.coingecko.com/api/v3/onchain/x', headers: { accept: 'application/json', 'x-cg-pro-api-key': 'k' } });
    expect(geckoRequest({ geckoKey: 'k', geckoPlan: 'demo' }, '/x').headers['x-cg-demo-api-key']).toBe('k');
    expect(geckoRequest({}, '/x').url).toBe('https://api.geckoterminal.com/api/v2/x');
  });
});

/// answers CoinGecko and RPC calls from fixtures, counting them
function fakeFetch(o: { token?: unknown; info?: unknown; account?: unknown; trending?: unknown } = {}) {
  const calls: string[] = [];
  const f: Fetch = async (url, init) => {
    calls.push(url);
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (init?.method === 'POST') return reply({ result: { value: o.account === undefined ? { owner: SPL_TOKEN, data: [Buffer.from(mintBytes()).toString('base64'), 'base64'] } : o.account } });
    if (url.includes('/simple/price')) return reply({ solana: { usd: 150 } });
    if (url.includes('trending_pools')) return reply(o.trending ?? {});
    if (url.includes('/info')) return reply(o.info ?? infoBody());
    return o.token === null ? reply({}, 404) : reply(o.token ?? tokenBody());
  };
  return { f, calls };
}

describe('scout', () => {
  it('reads CoinGecko, the mint and the SOL price', async () => {
    const { f, calls } = fakeFetch();
    const r = await scout({ rpc: 'https://rpc.test', fetch: f }, MINT);
    expect(r.readiness).toBe('ready');
    expect(r.solUsd).toBe(150);
    expect(calls.filter((c) => c.includes('geckoterminal'))).toHaveLength(2);
  });

  it('says plainly when the address is not a token', async () => {
    const { f } = fakeFetch({ token: null, account: null });
    await expect(scout({ rpc: 'https://rpc.test', fetch: f }, MINT)).rejects.toMatchObject({ status: 404, message: expect.stringMatching(/No token/) });
    await expect(scout({ rpc: 'https://rpc.test', fetch: f }, 'not-an-address')).rejects.toMatchObject({ status: 400 });
  });

  it('lists trending tokens once each, without SOL or stablecoins', async () => {
    const pool = (base: string) => ({ attributes: { base_token_price_usd: '1', volume_usd: { h24: '10' }, price_change_percentage: { h24: '5' } }, relationships: { base_token: { data: { id: `solana_${base}` } } } });
    const tok = (a: string, name: string) => ({ type: 'token', id: `solana_${a}`, attributes: { address: a, name, symbol: name.toLowerCase(), image_url: 'https://img.test/a.png' } });
    const SOL = 'So11111111111111111111111111111111111111112';
    const { f } = fakeFetch({ trending: { data: [pool(MINT), pool(SOL), pool(MINT)], included: [tok(MINT, 'Bonk'), tok(SOL, 'Wrapped SOL')] } });
    expect((await trending({ rpc: 'https://rpc.test', fetch: f })).map((t) => [t.name, t.symbol])).toEqual([['Bonk', 'BONK']]);
  });

  it('fills the trending list from the second page when the first runs short', async () => {
    const pool = (base: string) => ({ attributes: { base_token_price_usd: '1' }, relationships: { base_token: { data: { id: `solana_${base}` } } } });
    const tok = (a: string, name: string) => ({ type: 'token', id: `solana_${a}`, attributes: { address: a, name, symbol: name } });
    const OTHER = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
    const pages: string[] = [];
    const f: Fetch = async (url) => {
      pages.push(url);
      const two = url.includes('page=2');
      return { ok: true, status: 200, json: async () => (two ? { data: [pool(OTHER)], included: [tok(OTHER, 'WIF')] } : { data: [pool(MINT)], included: [tok(MINT, 'BONK')] }) };
    };
    expect((await trending({ rpc: 'https://rpc.test', fetch: f }, 2)).map((t) => t.symbol)).toEqual(['BONK', 'WIF']);
    expect(pages.filter((u) => u.includes('trending_pools'))).toHaveLength(2);
    pages.length = 0;
    expect(await trending({ rpc: 'https://rpc.test', fetch: f }, 1)).toHaveLength(1);
    expect(pages).toHaveLength(1);
  });
});

describe('the server', () => {
  let servers: Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
    servers = [];
  });

  async function serve(f: Fetch) {
    const srv = createServer(app({ rpc: 'https://rpc.test', fetch: f }));
    servers.push(srv);
    await new Promise<void>((r) => srv.listen(0, r));
    return `http://localhost:${(srv.address() as { port: number }).port}`;
  }

  it('serves a report and keeps it for a minute', async () => {
    const { f, calls } = fakeFetch();
    const base = await serve(f);
    const a = await fetch(`${base}/api/scout/${MINT}`);
    expect(a.status).toBe(200);
    expect((await a.json()).token.name).toBe('Bonk');
    const before = calls.length;
    expect((await fetch(`${base}/api/scout/${MINT}`)).status).toBe(200);
    expect(calls.length).toBe(before);
  });

  it('refuses bad addresses and serves the page for /scout links', async () => {
    const { f } = fakeFetch();
    const base = await serve(f);
    expect((await fetch(`${base}/api/scout/nope`)).status).toBe(400);
    const page = await fetch(`${base}/scout/${MINT}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toMatch(/Wild Scout/);
    expect((await fetch(`${base}/../package.json`)).status).not.toBe(200);
  });

  it('reads its key, plan and RPC from the environment', () => {
    expect(config({ COINGECKO_API_KEY: 'k', COINGECKO_PLAN: 'demo', SOLANA_RPC: 'https://rpc.test' })).toEqual({ geckoKey: 'k', geckoPlan: 'demo', rpc: 'https://rpc.test' });
    expect(config({}).geckoKey).toBeUndefined();
  });
});

it('adds up a wallet balance across its token accounts', async () => {
  const acc = (n: number) => ({ account: { data: { parsed: { info: { tokenAmount: { uiAmount: n } } } } } });
  const f: Fetch = async () => ({ ok: true, status: 200, json: async () => ({ result: { value: [acc(1.5), acc(2)] } }) });
  expect(await balanceOf({ rpc: 'https://rpc.test', fetch: f }, MINT, MINT)).toBe(3.5);
  await expect(balanceOf({ rpc: 'https://rpc.test', fetch: f }, 'x', MINT)).rejects.toMatchObject({ status: 400 });
});
