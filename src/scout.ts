// Wild Scout: can an existing Solana token become a Wild coin? CoinGecko data plus the mint's rules.

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export type GeckoPlan = 'pro' | 'demo' | 'public';

export interface ScoutConfig {
  /// a CoinGecko API key; without one the keyless GeckoTerminal API serves the same onchain data
  geckoKey?: string;
  /// 'pro' for paid plans (Analyst, Lite, ...), 'demo' for the free Demo key
  geckoPlan?: 'pro' | 'demo';
  /// a Solana mainnet RPC
  rpc: string;
  fetch?: Fetch;
  timeoutMs?: number;
}

export const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/// a base58 Solana address
export const isAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

// ---------- CoinGecko ----------

export function geckoPlan(cfg: Pick<ScoutConfig, 'geckoKey' | 'geckoPlan'>): GeckoPlan {
  return cfg.geckoKey ? (cfg.geckoPlan ?? 'pro') : 'public';
}

/// the URL and headers for an onchain path such as `/networks/solana/tokens/<mint>`
export function geckoRequest(cfg: Pick<ScoutConfig, 'geckoKey' | 'geckoPlan'>, path: string): { url: string; headers: Record<string, string> } {
  const plan = geckoPlan(cfg);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (plan === 'pro') return { url: `https://pro-api.coingecko.com/api/v3/onchain${path}`, headers: { ...headers, 'x-cg-pro-api-key': cfg.geckoKey! } };
  if (plan === 'demo') return { url: `https://api.coingecko.com/api/v3/onchain${path}`, headers: { ...headers, 'x-cg-demo-api-key': cfg.geckoKey! } };
  return { url: `https://api.geckoterminal.com/api/v2${path}`, headers };
}

/// the URL and headers for a core CoinGecko path such as `/simple/price?...`
function coreRequest(cfg: Pick<ScoutConfig, 'geckoKey' | 'geckoPlan'>, path: string): { url: string; headers: Record<string, string> } {
  const plan = geckoPlan(cfg);
  if (plan === 'pro') return { url: `https://pro-api.coingecko.com/api/v3${path}`, headers: { accept: 'application/json', 'x-cg-pro-api-key': cfg.geckoKey! } };
  return { url: `https://api.coingecko.com/api/v3${path}`, headers: { accept: 'application/json', ...(plan === 'demo' ? { 'x-cg-demo-api-key': cfg.geckoKey! } : {}) } };
}

export class ScoutError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function getJson(cfg: ScoutConfig, req: { url: string; headers: Record<string, string> }, what: string) {
  const f = cfg.fetch ?? (fetch as unknown as Fetch);
  let r;
  try {
    r = await f(req.url, { headers: req.headers, signal: AbortSignal.timeout(cfg.timeoutMs ?? 12_000) });
  } catch {
    throw new ScoutError(502, `${what} did not answer. Try again.`);
  }
  if (r.status === 404) return null;
  if (r.status === 429) throw new ScoutError(429, 'CoinGecko is busy right now. Try again in a minute.');
  if (!r.ok) throw new ScoutError(502, `${what} answered ${r.status}. Try again.`);
  return r.json();
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

// ---------- the mint, read over RPC ----------

/// Token-2022 extensions by type number, with what each one means for a holder
const EXTENSIONS: Record<number, string> = {
  1: 'Transfer fee',
  2: 'Transfer fee amount',
  3: 'Mint close authority',
  4: 'Confidential transfers',
  5: 'Confidential transfer account',
  6: 'Default account state',
  7: 'Immutable owner',
  8: 'Memo on transfer',
  9: 'Non-transferable',
  10: 'Interest bearing',
  11: 'CPI guard',
  12: 'Permanent delegate',
  13: 'Non-transferable account',
  14: 'Transfer hook',
  15: 'Transfer hook account',
  16: 'Confidential transfer fee',
  17: 'Confidential transfer fee amount',
  18: 'Metadata pointer',
  19: 'Token metadata',
  20: 'Group pointer',
  21: 'Token group',
  22: 'Group member pointer',
  23: 'Token group member',
  24: 'Confidential mint and burn',
  25: 'Scaled UI amount',
  26: 'Pausable',
  27: 'Pausable account',
};
/// the only extensions the Xomu program accepts on a Wild mint: metadata and groups
export const ALLOWED_EXTENSIONS = new Set([18, 19, 20, 21, 22, 23]);

export interface MintFacts {
  program: 'spl' | 'token-2022';
  decimals: number;
  supply: string;
  mintAuthority: boolean;
  freezeAuthority: boolean;
  extensions: { id: number; name: string; allowed: boolean }[];
}

/// reads an SPL or Token-2022 mint account (base64 data); null when it is not one
export function parseMint(owner: string, data: Uint8Array): MintFacts | null {
  if (owner !== SPL_TOKEN && owner !== TOKEN_2022) return null;
  if (data.length < 82 || data[45] !== 1) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const facts: MintFacts = {
    program: owner === SPL_TOKEN ? 'spl' : 'token-2022',
    mintAuthority: view.getUint32(0, true) === 1,
    supply: view.getBigUint64(36, true).toString(),
    decimals: data[44],
    freezeAuthority: view.getUint32(46, true) === 1,
    extensions: [],
  };
  // Token-2022 pads the mint to 165 bytes, then an account type byte, then TLV extensions
  if (owner === TOKEN_2022 && data.length > 166) {
    let at = 166;
    while (at + 4 <= data.length) {
      const type = view.getUint16(at, true);
      const len = view.getUint16(at + 2, true);
      if (type === 0) break;
      facts.extensions.push({ id: type, name: EXTENSIONS[type] ?? `Unknown extension ${type}`, allowed: ALLOWED_EXTENSIONS.has(type) });
      at += 4 + len;
    }
  }
  return facts;
}

const fromBase64 = (s: string) => (typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export async function readMint(cfg: ScoutConfig, mint: string): Promise<MintFacts | null> {
  const f = cfg.fetch ?? (fetch as unknown as Fetch);
  let r;
  try {
    r = await f(cfg.rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, { encoding: 'base64', commitment: 'confirmed' }] }),
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 12_000),
    });
  } catch {
    throw new ScoutError(502, 'The Solana RPC did not answer. Try again.');
  }
  if (!r.ok) throw new ScoutError(502, 'The Solana RPC did not answer. Try again.');
  const body = await r.json();
  const v = body?.result?.value;
  if (!v) return null;
  return parseMint(v.owner, fromBase64(v.data?.[0] ?? ''));
}

// ---------- the report ----------

export type Readiness = 'ready' | 'promising' | 'early';

export interface Check {
  key: 'holders' | 'liquidity' | 'traders' | 'age';
  label: string;
  value: number | null;
  goal: number;
  met: boolean;
}

export interface ScoutReport {
  mint: string;
  token: {
    name: string;
    symbol: string;
    image: string | null;
    decimals: number;
    priceUsd: number | null;
    change24h: number | null;
    marketCapUsd: number | null;
    fdvUsd: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    coingeckoId: string | null;
    description: string;
    links: { label: string; url: string }[];
    categories: string[];
  };
  community: {
    holders: number | null;
    top10Pct: number | null;
    buys24h: number;
    sells24h: number;
    traders24h: number;
    pools: number;
    firstPoolAt: string | null;
    ageDays: number | null;
  };
  chain: (MintFacts & { found: true }) | { found: false };
  /// what the Xomu program needs from the mint; empty when it qualifies
  blockers: string[];
  readiness: Readiness;
  checks: Check[];
  egg: { tokens: number; usd: number | null; targetUsd: number };
  solUsd: number | null;
  source: { coingecko: GeckoPlan; at: string };
}

/// the community goals a Wild coin should meet before launch
export const GOALS = { holders: 2_000, liquidity: 50_000, traders: 200, age: 30 } as const;
/// what one egg should cost at the token's price
export const EGG_TARGET_USD = 5;

/// rounds to 1, 2 or 5 times a power of ten, so an egg is a number people can say
export function niceTokens(n: number): number {
  if (!(n > 0) || !Number.isFinite(n)) return 0;
  const p = 10 ** Math.floor(Math.log10(n));
  const m = n / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function blockersOf(chain: ScoutReport['chain']): string[] {
  if (!chain.found) return ['This address is not a token mint on Solana mainnet.'];
  const out: string[] = [];
  if (chain.freezeAuthority) out.push('The mint has a freeze authority, so tokens held inside a Xomu could be frozen.');
  for (const e of chain.extensions) if (!e.allowed) out.push(`The mint uses the ${e.name} extension, which Wild coins do not accept.`);
  return out;
}

export function readinessOf(checks: Check[]): Readiness {
  const met = checks.filter((c) => c.met).length;
  return met === checks.length ? 'ready' : met >= 2 ? 'promising' : 'early';
}

const DAY = 86_400_000;

/// builds the report from CoinGecko's token (with top pools) and token info answers, and the mint
export function buildReport(mint: string, token: any, info: any, chainFacts: MintFacts | null, solUsd: number | null, plan: GeckoPlan, now = Date.now()): ScoutReport {
  const t = token?.data?.attributes ?? {};
  const i = info?.data?.attributes ?? {};
  const pools: any[] = (token?.included ?? []).filter((x: any) => x?.type === 'pool').map((x: any) => x.attributes ?? {});
  const tx = pools.reduce((a, p) => ({ buys: a.buys + (num(p.transactions?.h24?.buys) ?? 0), sells: a.sells + (num(p.transactions?.h24?.sells) ?? 0), traders: a.traders + (num(p.transactions?.h24?.unique_traders) ?? num(p.transactions?.h24?.buyers) ?? 0) }), { buys: 0, sells: 0, traders: 0 });
  const created = pools.map((p) => Date.parse(p.pool_created_at)).filter((d) => Number.isFinite(d));
  const first = created.length ? Math.min(...created) : null;
  const top = pools[0];
  const price = num(t.price_usd);
  const holders = num(i.holders?.count);
  const liquidity = num(t.total_reserve_in_usd);
  const ageDays = first === null ? null : Math.floor((now - first) / DAY);

  const links: { label: string; url: string }[] = [];
  for (const w of (i.websites ?? []).slice(0, 2)) {
    const host = typeof w === 'string' && w.startsWith('https://') ? URL.canParse(w) && new URL(w).hostname : '';
    if (host) links.push({ label: host.replace(/^www\./, ''), url: w });
  }
  if (i.twitter_handle) links.push({ label: `@${i.twitter_handle}`, url: `https://x.com/${encodeURIComponent(i.twitter_handle)}` });
  if (i.telegram_handle) links.push({ label: 'Telegram', url: `https://t.me/${encodeURIComponent(i.telegram_handle)}` });
  if (typeof i.discord_url === 'string' && i.discord_url.startsWith('https://')) links.push({ label: 'Discord', url: i.discord_url });

  const chain: ScoutReport['chain'] = chainFacts ? { ...chainFacts, found: true } : { found: false };
  const checks: Check[] = [
    { key: 'holders', label: 'Holders', value: holders, goal: GOALS.holders, met: (holders ?? 0) >= GOALS.holders },
    { key: 'liquidity', label: 'Liquidity', value: liquidity, goal: GOALS.liquidity, met: (liquidity ?? 0) >= GOALS.liquidity },
    { key: 'traders', label: 'Traders in 24h', value: pools.length ? tx.traders : null, goal: GOALS.traders, met: tx.traders >= GOALS.traders },
    { key: 'age', label: 'Days trading', value: ageDays, goal: GOALS.age, met: (ageDays ?? 0) >= GOALS.age },
  ];
  const eggTokens = price ? niceTokens(EGG_TARGET_USD / price) : 0;
  const description = String(i.description ?? '').replace(/\s+/g, ' ').trim();

  return {
    mint,
    token: {
      name: String(t.name ?? i.name ?? 'Unknown token'),
      symbol: String(t.symbol ?? i.symbol ?? '').toUpperCase(),
      image: typeof (i.image?.large ?? t.image_url) === 'string' && String(i.image?.large ?? t.image_url).startsWith('https://') ? String(i.image?.large ?? t.image_url) : null,
      decimals: num(t.decimals) ?? (chainFacts?.decimals ?? 0),
      priceUsd: price,
      change24h: num(top?.price_change_percentage?.h24),
      marketCapUsd: num(t.market_cap_usd),
      fdvUsd: num(t.fdv_usd),
      liquidityUsd: liquidity,
      volume24hUsd: num(t.volume_usd?.h24),
      coingeckoId: typeof t.coingecko_coin_id === 'string' ? t.coingecko_coin_id : null,
      description: description.length > 320 ? `${description.slice(0, 317).replace(/\s+\S*$/, '')}…` : description,
      links,
      categories: Array.isArray(i.categories) ? i.categories.filter((c: unknown) => typeof c === 'string').slice(0, 4) : [],
    },
    community: {
      holders,
      top10Pct: num(i.holders?.distribution_percentage?.top_10),
      buys24h: tx.buys,
      sells24h: tx.sells,
      traders24h: tx.traders,
      pools: pools.length,
      firstPoolAt: first === null ? null : new Date(first).toISOString(),
      ageDays,
    },
    chain,
    blockers: blockersOf(chain),
    readiness: readinessOf(checks),
    checks,
    egg: { tokens: eggTokens, usd: price && eggTokens ? eggTokens * price : null, targetUsd: EGG_TARGET_USD },
    solUsd,
    source: { coingecko: plan, at: new Date(now).toISOString() },
  };
}

export async function solPrice(cfg: ScoutConfig): Promise<number | null> {
  try {
    const body = await getJson(cfg, coreRequest(cfg, '/simple/price?ids=solana&vs_currencies=usd'), 'CoinGecko');
    return num(body?.solana?.usd);
  } catch {
    return null;
  }
}

/// the full scout of one mint: CoinGecko token + info, the mint over RPC, and the SOL price
export async function scout(cfg: ScoutConfig, mint: string): Promise<ScoutReport> {
  if (!isAddress(mint)) throw new ScoutError(400, 'That is not a Solana token address.');
  const path = `/networks/solana/tokens/${mint}`;
  const [token, info, chainFacts, sol] = await Promise.all([
    getJson(cfg, geckoRequest(cfg, `${path}?include=top_pools`), 'CoinGecko'),
    getJson(cfg, geckoRequest(cfg, `${path}/info`), 'CoinGecko').catch((e) => (e instanceof ScoutError && e.status === 429 ? Promise.reject(e) : null)),
    readMint(cfg, mint),
    solPrice(cfg),
  ]);
  if (!token?.data) {
    if (!chainFacts) throw new ScoutError(404, 'No token found at that address on Solana mainnet.');
    throw new ScoutError(404, 'CoinGecko has no market data for this token yet. It needs a trading pool first.');
  }
  return buildReport(mint, token, info, chainFacts, sol, geckoPlan(cfg));
}

export interface TrendingToken {
  mint: string;
  name: string;
  symbol: string;
  image: string | null;
  priceUsd: number | null;
  change24h: number | null;
  volume24hUsd: number | null;
}

const QUOTES = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);

/// tokens trending on Solana right now, one per token, most traded pool first
export async function trending(cfg: ScoutConfig, limit = 20): Promise<TrendingToken[]> {
  const page = (n: number) => geckoRequest(cfg, `/networks/solana/trending_pools?include=base_token&page=${n}`);
  const first = await getJson(cfg, page(1), 'CoinGecko');
  const out = poolTokens(first, limit);
  if (out.length >= limit) return out;
  // one page holds 20 pools, and repeats and quote tokens drop out, so a second page fills the list
  const second = await getJson(cfg, page(2), 'CoinGecko').catch(() => null);
  if (!second) return out;
  return poolTokens({ data: [...(first?.data ?? []), ...(second?.data ?? [])], included: [...(first?.included ?? []), ...(second?.included ?? [])] }, limit);
}

/// Solana tokens whose name, symbol or address matches `q`, from CoinGecko's pool search
export async function searchTokens(cfg: ScoutConfig, q: string, limit = 8): Promise<TrendingToken[]> {
  const query = q.trim().slice(0, 60);
  if (query.length < 2) return [];
  return poolTokens(await getJson(cfg, geckoRequest(cfg, `/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token&page=1`), 'CoinGecko'), limit);
}

/// one entry per base token from a list of pools, skipping SOL and the dollar stablecoins
function poolTokens(body: any, limit: number): TrendingToken[] {
  const tokens = new Map<string, any>();
  for (const x of body?.included ?? []) if (x?.type === 'token') tokens.set(x.id, x.attributes ?? {});
  const out: TrendingToken[] = [];
  const seen = new Set<string>();
  for (const p of body?.data ?? []) {
    const id = p?.relationships?.base_token?.data?.id;
    const t = tokens.get(id);
    const mint = String(t?.address ?? String(id ?? '').replace(/^solana_/, ''));
    if (!isAddress(mint) || QUOTES.has(mint) || seen.has(mint)) continue;
    seen.add(mint);
    const a = p.attributes ?? {};
    out.push({
      mint,
      name: String(t?.name ?? a.name ?? mint.slice(0, 6)),
      symbol: String(t?.symbol ?? '').toUpperCase(),
      image: typeof t?.image_url === 'string' && t.image_url.startsWith('https://') ? t.image_url : null,
      priceUsd: num(a.base_token_price_usd),
      change24h: num(a.price_change_percentage?.h24),
      volume24hUsd: num(a.volume_usd?.h24),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/// how many whole tokens of `mint` a wallet holds on mainnet, across all its token accounts
export async function balanceOf(cfg: ScoutConfig, owner: string, mint: string): Promise<number> {
  if (!isAddress(owner) || !isAddress(mint)) throw new ScoutError(400, 'That is not a Solana address.');
  const f = cfg.fetch ?? (fetch as unknown as Fetch);
  let body;
  try {
    const r = await f(cfg.rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }] }),
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 12_000),
    });
    body = await r.json();
  } catch {
    throw new ScoutError(502, 'The Solana RPC did not answer. Try again.');
  }
  if (body?.error) throw new ScoutError(502, 'The Solana RPC could not read that wallet.');
  return (body?.result?.value ?? []).reduce((a: number, acc: any) => a + (num(acc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount) ?? 0), 0);
}
