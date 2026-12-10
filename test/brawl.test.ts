import { afterEach, describe, expect, it } from 'vitest';
import { tactics } from '@xomu/engine';
import { beastStats, BOARD_SIZE, brawlBoard, brawlOdds, brawlTeam, logGene, runBracket, suggestLook, type BrawlToken } from '../src/brawl';
import { createServer, type Server } from 'node:http';
import { app } from '../src/server';

const mint = (n: number) => `${'So1ana'}${String(n).padStart(2, '0')}${'1'.repeat(34)}`.slice(0, 44);
const tok = (n: number, o: Partial<{ liq: number; vol: number; holders: number; traders: number; change: number; name: string }> = {}): BrawlToken => ({
  mint: mint(n),
  token: { name: o.name ?? `Token ${n}`, symbol: `T${n}`, image: null, priceUsd: 1, change24h: o.change ?? 0, liquidityUsd: o.liq ?? 100_000, volume24hUsd: o.vol ?? 500_000, categories: [] },
  community: { holders: o.holders ?? 5_000, top10Pct: 30, traders24h: o.traders ?? 400, buys24h: 300, sells24h: 280 },
});

describe('the 4v4 board', () => {
  it('puts four beasts a side on the board with their Brawl stats, and a bot game ends', () => {
    const strong = brawlTeam(tok(1, { liq: 10_000_000, holders: 500_000 }), undefined, 0, BOARD_SIZE);
    const weak = brawlTeam(tok(2, { liq: 20_000, holders: 300 }), undefined, 0, BOARD_SIZE);
    expect(strong.map((x) => x.stage)).toEqual([1, 2, 2, 3]);
    let s = brawlBoard(strong, weak, 7);
    expect(s.units.filter((u) => u.side === 0)).toHaveLength(4);
    expect(s.units[0].maxHp).toBeGreaterThan(s.units[4].maxHp * 1.3);
    const bot = tactics.tacticsBot(1, 7);
    for (let n = 0; s.winner === null && n < 400; n++) s = tactics.applyAction(s, s.toAct, bot.choose(s, s.toAct)).state;
    expect(s.winner).toBe(0);
  });
});

describe('beast stats', () => {
  it('reads each stat from the market on a log scale', () => {
    expect(logGene(5_000, 5_000, 20_000_000)).toBe(0);
    expect(logGene(20_000_000, 5_000, 20_000_000)).toBe(15);
    expect(logGene(null, 1, 10)).toBe(0);
    const s = beastStats(tok(1, { liq: 1_000_000, change: 25 }));
    expect(s.stats.map((x) => x.key)).toEqual(['hp', 'atk', 'def', 'spd']);
    expect(s.stats[0].gene).toBeGreaterThan(beastStats(tok(2, { liq: 20_000 })).stats[0].gene);
    expect(s.momentum).toBe(0.5);
  });

  it('builds three beasts with the market genes and a look from the name', () => {
    const t = tok(3, { name: 'Fire Dog' });
    const team = brawlTeam(t);
    expect(team).toHaveLength(3);
    expect(new Set(team.map((x) => JSON.stringify(x.genes))).size).toBe(1);
    expect(team[0].species.archetype).toBe('dog');
    expect(team[0].species.elements).toEqual(['fire']);
    expect(suggestLook(t)).toEqual(suggestLook(t));
  });
});

describe('fights', () => {
  it('gives the same odds for the same numbers, and favours the stronger market', () => {
    const big = tok(4, { liq: 5_000_000, vol: 40_000_000, holders: 400_000, traders: 20_000 });
    const small = tok(5, { liq: 8_000, vol: 15_000, holders: 150, traders: 25 });
    const o = brawlOdds(big, small, 40);
    expect(o).toEqual(brawlOdds(big, small, 40));
    expect(o.a + o.b + o.draws).toBe(40);
    expect(o.a).toBeGreaterThan(o.b);
  });

  it('runs a knockout of eight down to one champion', () => {
    const field = Array.from({ length: 8 }, (_, i) => tok(i + 10, { liq: 10_000 * (i + 1) ** 3, vol: 50_000 * (i + 1) ** 3 }));
    const b = runBracket(field, 20);
    expect(b.matches.map((m) => m.round)).toEqual([1, 1, 1, 1, 2, 2, 3]);
    expect(field.map((t) => t.mint)).toContain(b.champion);
    expect(b.matches.at(-1)!.winner).toBe(b.champion);
  });
});

describe('the brawl page', () => {
  let srv: Server | null = null;
  afterEach(() => new Promise<void>((r) => (srv ? srv.close(() => r()) : r())));

  it('serves /brawl links and refuses bad addresses', async () => {
    srv = createServer(app({ rpc: 'https://rpc.test', fetch: async () => { throw new Error('offline'); } }));
    await new Promise<void>((r) => srv!.listen(0, r));
    const base = `http://localhost:${(srv.address() as { port: number }).port}`;
    const page = await fetch(`${base}/brawl/${mint(1)}/${mint(2)}`);
    expect(await page.text()).toMatch(/Any two tokens/);
    expect((await fetch(`${base}/api/brawl/nope/${mint(2)}`)).status).toBe(400);
    expect(await (await fetch(`${base}/api/search?q=a`)).json()).toEqual({ tokens: [] });
  });
});
