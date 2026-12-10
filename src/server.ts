// A small HTTP server: the page in public/ and the scout API, with the CoinGecko key kept here
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { balanceOf, isAddress, scout, ScoutError, trending, type ScoutConfig } from './scout';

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
  const reports = memo<unknown>(MINUTE);
  const hot = memo<unknown>(2 * MINUTE);

  const api = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    try {
      if (path === '/api/trending') return send(res, 200, { tokens: await hot('trending', () => trending(cfg)) }, 120);
      const bal = path.match(/^\/api\/balance\/([^/]+)\/([^/]+)$/);
      if (bal) return send(res, 200, { amount: await balanceOf(cfg, bal[2], bal[1]) });
      const one = path.match(/^\/api\/scout\/([^/]+)$/);
      if (one && isAddress(one[1])) return send(res, 200, await reports(one[1], () => scout(cfg, one[1])), 60);
      if (one) return send(res, 400, { error: 'That is not a Solana token address.' });
      send(res, 404, { error: 'Not found.' });
    } catch (e) {
      send(res, e instanceof ScoutError ? e.status : 502, { error: e instanceof ScoutError ? e.message : 'Scout failed. Try again.' });
    }
  };

  return (req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path.startsWith('/api/')) return void api(req, res, path);
    // every other path is the page, so /scout/<mint> links open straight into a report
    const file = normalize(join(PUBLIC, extname(path) ? path : 'index.html'));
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
    console.log(`Wild Scout on http://localhost:${port} (${plan})`);
  });
}
