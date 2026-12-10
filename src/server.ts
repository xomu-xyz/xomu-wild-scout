// A small HTTP server for the pages in public/ and the scout and brawl APIs; the key stays here
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { balanceOf, isAddress, scout, ScoutError, searchTokens, trending, type ScoutConfig, type ScoutReport } from './scout';
import { ARCHETYPES, ELEMENT_NAME, ELEMENTS } from '@xomu/engine';
import { beastStats, brawlOdds, brawlReasons, runBracket, suggestLook, toBrawlToken, type BrawlToken } from './brawl';

if (existsSync('.env')) process.loadEnvFile('.env');

export const config = (env = process.env): ScoutConfig => ({
  geckoKey: env.COINGECKO_API_KEY || undefined,
  geckoPlan: env.COINGECKO_PLAN === 'demo' ? 'demo' : 'pro',
  rpc: env.SOLANA_RPC || 'https://api.mainnet-beta.solana.com',
});

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const MINUTE = 60_000;

const send = (res: ServerResponse, status: number, body: unknown, maxAge = 0) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': status === 200 && maxAge ? `public, max-age=${maxAge}` : 'no-store' });
  res.end(JSON.stringify(body));
};

/// keeps each answer for a while, so a busy page does not spend the CoinGecko quota
function memo<T>(ms: number) {
  const kept = new Map<string, { at: number; value: Promise<T> }>();
  return (key: string, make: () => Promise<T>) => {
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.value;
    const value = make();
    value.catch(() => kept.delete(key));
    if (kept.size > 500) kept.delete(kept.keys().next().value!);
    kept.set(key, { at: Date.now(), value });
    return value;
  };
}

export function app(cfg: ScoutConfig) {
  const reports = memo<ScoutReport>(MINUTE);
  const hot = memo<Awaited<ReturnType<typeof trending>>>(2 * MINUTE);
  const found = memo<unknown>(5 * MINUTE);
  const fights = memo<unknown>(MINUTE);
  const day = memo<unknown>(10 * MINUTE);
  const report = (mint: string) => reports(mint, () => scout(cfg, mint));
  const fighter = (t: BrawlToken) => {
    const look = suggestLook(t);
    return { ...t, ...beastStats(t), kind: `${ELEMENT_NAME[ELEMENTS[look.element]]} ${ARCHETYPES[look.klass].name}` };
  };

  /// two tokens' beasts, 200 fights between them and the reasons, in plain words
  const brawl = (a: string, b: string) => fights(`${a}|${b}`, async () => {
    const [ra, rb] = (await Promise.all([report(a), report(b)])).map(toBrawlToken);
    return { a: fighter(ra), b: fighter(rb), odds: brawlOdds(ra, rb, 200), reasons: brawlReasons(ra, rb) };
  });

  /// the top sixteen trending tokens as a knockout on their numbers right now
  const today = () => day('today', async () => {
    // keyless GeckoTerminal allows about 30 calls a minute, enough for eight reports but not sixteen
    const want = cfg.geckoKey ? 16 : 8;
    const field: BrawlToken[] = [];
    for (const t of await hot('trending', () => trending(cfg))) {
      if (field.length >= want) break;
      const r = await report(t.mint).catch(() => null);
      if (r?.token.priceUsd) field.push(toBrawlToken(r));
    }
    if (field.length < 4) throw new ScoutError(503, 'CoinGecko is busy right now. Try again in a minute.');
    const size = [16, 8, 4].find((n) => field.length >= n) ?? 4;
    return { field: field.slice(0, size), ...runBracket(field.slice(0, size)) };
  });

  const api = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    try {
      if (path === '/api/trending') return send(res, 200, { tokens: await hot('trending', () => trending(cfg)) }, 120);
      if (path === '/api/search') {
        const q = (new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 60);
        return send(res, 200, { tokens: q.length < 2 ? [] : await found(q, () => searchTokens(cfg, q)) }, 300);
      }
      if (path === '/api/brawl/today') return send(res, 200, await today(), 600);
      const vs = path.match(/^\/api\/brawl\/([^/]+)\/([^/]+)$/);
      if (vs && isAddress(vs[1]) && isAddress(vs[2])) return send(res, 200, await brawl(vs[1], vs[2]), 60);
      if (vs) return send(res, 400, { error: 'Those are not two Solana token addresses.' });
      const bal = path.match(/^\/api\/balance\/([^/]+)\/([^/]+)$/);
      if (bal) return send(res, 200, { amount: await balanceOf(cfg, bal[2], bal[1]) });
      const one = path.match(/^\/api\/scout\/([^/]+)$/);
      if (one && isAddress(one[1])) return send(res, 200, await report(one[1]), 60);
      if (one) return send(res, 400, { error: 'That is not a Solana token address.' });
      send(res, 404, { error: 'Not found.' });
    } catch (e) {
      send(res, e instanceof ScoutError ? e.status : 502, { error: e instanceof ScoutError ? e.message : 'Scout failed. Try again.' });
    }
  };

  return (req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path.startsWith('/api/')) return void api(req, res, path);
    // every other path is a page, so /scout/<mint> and /brawl/<mint>/<mint> links open straight in
    const page = path === '/brawl' || path.startsWith('/brawl/') ? 'brawl.html' : 'index.html';
    const file = normalize(join(PUBLIC, extname(path) ? path : page));
    if (!file.startsWith(PUBLIC) || !existsSync(file)) return void (res.writeHead(404), res.end('Not found'));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cfg = config();
  const port = Number(process.env.PORT || 3000);
  createServer(app(cfg)).listen(port, () => {
    const plan = cfg.geckoKey ? `CoinGecko ${cfg.geckoPlan} key` : 'keyless GeckoTerminal API';
    console.log(`Token Brawl and Wild Scout on http://localhost:${port} (${plan})`);
  });
}
