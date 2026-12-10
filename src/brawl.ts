// Token Brawl: any Solana token becomes a beast whose stats come from its CoinGecko market data
import {
  applyReplacement, ARCHETYPES, chainXomu, createBattle, deriveChainSpecies, ELEMENTS, finalStats, hash32, intermediate, needsReplacement, PALETTE_HUES, seedRng, step, tactics,
  type RuleOverrides, type Species, type Xomu,
} from '@xomu/engine';
import type { ScoutReport } from './scout';

/// the part of a scout report a beast is built from, so a bracket can carry many without the rest
export type BrawlToken = Pick<ScoutReport, 'mint'> & {
  token: Pick<ScoutReport['token'], 'name' | 'symbol' | 'image' | 'priceUsd' | 'change24h' | 'liquidityUsd' | 'volume24hUsd' | 'categories'>;
  community: Pick<ScoutReport['community'], 'holders' | 'top10Pct' | 'traders24h' | 'buys24h' | 'sells24h'>;
};

/// genes swing stats by ±40% and the 24h move by ±10%, so the market decides more than luck
export const BRAWL_RULES: RuleOverrides = { geneRange: 0.8, marketRange: 0.2 };
export const TEAM_SIZE = 3;
/// the squad each token brings to the 4v4 board
export const BOARD_SIZE = tactics.MAX_UNITS;
const RANKS: Record<number, { stage: 1 | 2 | 3; name: string }[]> = {
  3: [{ stage: 1, name: 'Hatchling' }, { stage: 2, name: 'Warrior' }, { stage: 3, name: 'Legend' }],
  4: [{ stage: 1, name: 'Hatchling' }, { stage: 2, name: 'Warrior' }, { stage: 2, name: 'Guard' }, { stage: 3, name: 'Legend' }],
};

const CLASS_WORDS: [string, RegExp][] = [
  ['dog', /\b(dog|doge|inu|wif|shib|puppy|pup|bonk|corgi|shiba)\b/],
  ['cat', /\b(cat|kitty|kitten|popcat|meow|mew|neko)\b/],
  ['toad', /\b(frog|pepe|toad|ribbit)\b/],
  ['ape', /\b(ape|monkey|chimp|gorilla|bonobo)\b/],
  ['dragon', /\b(dragon|drake|wyrm)\b/],
  ['tiger', /\b(tiger|lion|leopard)\b/],
  ['fox', /\b(fox|kitsune)\b/],
  ['rat', /\b(rat|mouse|hamster)\b/],
  ['eagle', /\b(eagle|bird|hawk|falcon|owl)\b/],
  ['koi', /\b(fish|koi|shark|whale)\b/],
  ['serpent', /\b(snake|serpent|viper)\b/],
  ['turtle', /\b(turtle|tortoise)\b/],
  ['buffalo', /\b(bull|ox|buffalo|cow)\b/],
  ['horse', /\b(horse|pony|unicorn)\b/],
  ['goat', /\b(goat|ram)\b/],
  ['rooster', /\b(chicken|rooster|hen)\b/],
  ['boar', /\b(pig|boar|hog)\b/],
  ['deer', /\b(deer|stag)\b/],
  ['beetle', /\b(bug|beetle|ant)\b/],
];
const ELEMENT_WORDS: [string, RegExp][] = [
  ['fire', /\b(fire|flame|burn|lava|hot)\b/],
  ['water', /\b(water|sea|ocean|wave|rain)\b/],
  ['thunder', /\b(ai|gpt|agent|agents|bot|robot|thunder|bolt)\b/],
  ['ice', /\b(ice|snow|frost|cold)\b/],
  ['dark', /\b(dark|shadow|night|black)\b/],
  ['light', /\b(light|sun|gold|holy)\b/],
  ['wood', /\b(tree|leaf|forest|green|wood)\b/],
  ['wind', /\b(wind|air|sky|cloud)\b/],
  ['spirit', /\b(ghost|spirit|soul)\b/],
  ['crystal', /\b(crystal|diamond|gem)\b/],
  ['sound', /\b(music|sound|song|beat)\b/],
  ['poison', /\b(toxic|poison|venom)\b/],
  ['metal', /\b(metal|steel|iron|chrome)\b/],
];

/// a first look for the species, from the token's name, categories and market
export function suggestLook(r: BrawlToken): { klass: number; element: number; palette: number } {
  const text = `${r.token.name} ${r.token.symbol} ${r.token.categories.join(' ')}`.toLowerCase();
  const seed = hash32(r.mint);
  const cls = CLASS_WORDS.find(([, re]) => re.test(text))?.[0];
  const klass = cls ? ARCHETYPES.findIndex((a) => a.id === cls) : seed % ARCHETYPES.length;
  const move = r.token.change24h ?? 0;
  const el = ELEMENT_WORDS.find(([, re]) => re.test(text))?.[0] ?? (move > 15 ? 'fire' : move < -15 ? 'ice' : null);
  const element = el ? ELEMENTS.indexOf(el as (typeof ELEMENTS)[number]) : (seed >>> 8) % 10;
  return { klass: Math.max(0, klass), element: Math.max(0, element), palette: (seed >>> 16) % PALETTE_HUES.length };
}

/// a value on a log scale from lo to hi, as a gene from 0 to 15
export function logGene(v: number | null, lo: number, hi: number): number {
  if (!v || v <= 0) return 0;
  const t = (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo));
  return Math.round(Math.min(1, Math.max(0, t)) * 15);
}

export type StatKey = 'hp' | 'atk' | 'def' | 'spd';
export interface BeastStat { key: StatKey; name: string; gene: number; from: string; value: number | null; unit: 'usd' | 'count' | 'pct' }

/// how each stat is read from the market, shown so anyone can see why a beast is strong or weak
export function beastStats(r: BrawlToken): { stats: BeastStat[]; momentum: number } {
  const c = r.community;
  const spread = c.top10Pct === null ? 0.5 : Math.min(1, Math.max(0, 1 - c.top10Pct / 100));
  const holders = logGene(c.holders, 100, 1_000_000);
  const def = Math.round(holders * 0.6 + spread * 15 * 0.4);
  return {
    stats: [
      { key: 'hp', name: 'Health', gene: logGene(r.token.liquidityUsd, 5_000, 20_000_000), from: 'Liquidity', value: r.token.liquidityUsd, unit: 'usd' },
      { key: 'atk', name: 'Attack', gene: logGene(r.token.volume24hUsd, 10_000, 100_000_000), from: 'Volume 24h', value: r.token.volume24hUsd, unit: 'usd' },
      { key: 'def', name: 'Defense', gene: def, from: c.top10Pct === null ? 'Holders' : 'Holders and spread', value: c.holders, unit: 'count' },
      { key: 'spd', name: 'Speed', gene: logGene(c.traders24h, 20, 50_000), from: 'Traders 24h', value: c.traders24h, unit: 'count' },
    ],
    momentum: Math.max(-1, Math.min(1, (r.token.change24h ?? 0) / 50)),
  };
}

const EDGE: Record<StatKey, string> = { hp: 'lasts longer', atk: 'hits harder', def: 'shrugs off hits', spd: 'moves first more often' };
const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
export const statValue = (s: BeastStat) => (s.value === null ? 'no data' : s.unit === 'usd' ? `$${compact(s.value)}` : compact(s.value));
const label = (t: BrawlToken) => t.token.symbol || t.token.name;

/// plain reasons for a result, from the biggest stat gaps and the day's price move
export function brawlReasons(a: BrawlToken, b: BrawlToken): string[] {
  const sa = beastStats(a), sb = beastStats(b);
  const out = sa.stats.map((s, i) => ({ s, o: sb.stats[i], gap: s.gene - sb.stats[i].gene })).filter((x) => Math.abs(x.gap) >= 3).sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap)).slice(0, 3)
    .map(({ s, o, gap }) => (gap > 0 ? `${label(a)} ${EDGE[s.key]}: ${s.from.toLowerCase()} ${statValue(s)} against ${statValue(o)}.` : `${label(b)} ${EDGE[s.key]}: ${s.from.toLowerCase()} ${statValue(o)} against ${statValue(s)}.`));
  for (const [t, m] of [[a, sa.momentum], [b, sb.momentum]] as const) if (Math.abs(m) >= 0.1) out.push(`${label(t)} is ${m > 0 ? 'up' : 'down'} ${Math.abs(t.token.change24h ?? 0).toFixed(0)}% today, so every stat is ${m > 0 ? 'a little higher' : 'a little lower'}.`);
  if (!out.length) out.push('Their numbers are close, so element and class matchups decide most fights.');
  return out;
}

export function brawlSpecies(r: BrawlToken, look = suggestLook(r)): Species {
  return deriveChainSpecies({ id: `brawl:${r.mint}`, name: r.token.name, symbol: r.token.symbol || r.token.name.slice(0, 5).toUpperCase(), class: look.klass, elements: [look.element] });
}

/// three of the token's beasts: the same market stats, each with its own moves, nature and trait
export function brawlTeam(r: BrawlToken, look = suggestLook(r), roll = 0, size = TEAM_SIZE): Xomu[] {
  const species = brawlSpecies(r, look);
  const { stats, momentum } = beastStats(r);
  const g = (k: StatKey) => stats.find((s) => s.key === k)!.gene;
  const genes: Xomu['genes'] = { hp: g('hp'), atk: g('atk'), def: g('def'), spd: g('spd') };
  return (RANKS[size] ?? RANKS[TEAM_SIZE]).map(({ stage, name }, i) => {
    const dna = new Uint8Array(32);
    new DataView(dna.buffer).setUint32(8, hash32(roll ? `${r.mint}:${roll}:${i}` : `${r.mint}:${i}`), true);
    const x = chainXomu(species, dna, 0, false, look.palette, momentum);
    return { ...x, genes, rarity: 'common', market: momentum, stage, nickname: `${r.token.symbol || r.token.name} ${name}` };
  });
}

/// a 4v4 Tactics board where each beast keeps its Brawl stats, so the market still decides
export function brawlBoard(mine: Xomu[], foes: Xomu[], seed: number): tactics.TacticsState {
  const s = tactics.newTacticsMatch([mine, foes], seed);
  const all = [...mine, ...foes];
  for (const u of s.units) {
    const st = finalStats(all[u.id], BRAWL_RULES);
    u.hp = u.maxHp = Math.round(st.hp * tactics.HP_SCALE);
    Object.assign(u, { atk: st.atk, def: st.def, spd: st.spd });
  }
  const spd = [0, 1].map((side) => s.units.reduce((n, u) => n + (u.side === side ? u.spd : 0), 0));
  if (spd[0] !== spd[1]) s.first = s.toAct = spd[0] > spd[1] ? 0 : 1;
  s.energy = [0, 1].map((side) => tactics.START_ENERGY[side === s.first ? 0 : 1]) as [number, number];
  return s;
}

/// one bot-vs-bot fight to the end; returns the winner (2 is a draw)
export function fight(a: Xomu[], b: Xomu[], seed: number): 0 | 1 | 2 {
  const s = createBattle([a, b], seed, { rules: BRAWL_RULES });
  const rng = seedRng(seed ^ 0x9e3779b9);
  for (let guard = 0; s.winner === null && guard < 200; guard++) {
    step(s, [intermediate.choose(s, 0, rng), intermediate.choose(s, 1, rng)]);
    for (const side of [0, 1] as const) if (s.winner === null && needsReplacement(s, side)) applyReplacement(s, side, intermediate.replace(s, side, rng));
  }
  return s.winner ?? 2;
}

export interface Odds { a: number; b: number; draws: number; n: number }

/// fresh beasts each fight, the same fights for the same numbers; sides swap every other fight
export function brawlOdds(a: BrawlToken, b: BrawlToken, n = 200): Odds {
  const la = suggestLook(a), lb = suggestLook(b);
  const base = hash32(`${a.mint}|${b.mint}`);
  const out: Odds = { a: 0, b: 0, draws: 0, n };
  for (let i = 0; i < n; i++) {
    const swap = i % 2 === 1;
    const ta = brawlTeam(a, la, i), tb = brawlTeam(b, lb, i);
    const w = fight(swap ? tb : ta, swap ? ta : tb, (base + i * 7919) >>> 0);
    if (w === 2) out.draws++;
    else if ((w === 0) !== swap) out.a++;
    else out.b++;
  }
  return out;
}

/// the market numbers a beast is built from, cut from a full report
export function toBrawlToken(r: ScoutReport): BrawlToken {
  const { name, symbol, image, priceUsd, change24h, liquidityUsd, volume24hUsd, categories } = r.token;
  const { holders, top10Pct, traders24h, buys24h, sells24h } = r.community;
  return { mint: r.mint, token: { name, symbol, image, priceUsd, change24h, liquidityUsd, volume24hUsd, categories }, community: { holders, top10Pct, traders24h, buys24h, sells24h } };
}

export interface BracketMatch { round: number; a: string; b: string; odds: Odds; winner: string }

/// a knockout of eight tokens in seed order; each match goes to whoever wins more of its fights
export function runBracket(tokens: BrawlToken[], n = 100): { matches: BracketMatch[]; champion: string | null } {
  let field = tokens.map((t) => t.mint);
  const byMint = new Map(tokens.map((t) => [t.mint, t]));
  const matches: BracketMatch[] = [];
  for (let round = 1; field.length > 1; round++) {
    const next: string[] = [];
    for (let i = 0; i + 1 < field.length; i += 2) {
      const a = byMint.get(field[i])!, b = byMint.get(field[i + 1])!;
      const odds = brawlOdds(a, b, n);
      const winner = odds.a > odds.b || (odds.a === odds.b && hash32(`${a.mint}${b.mint}`) % 2 === 0) ? a.mint : b.mint;
      matches.push({ round, a: a.mint, b: b.mint, odds, winner });
      next.push(winner);
    }
    if (field.length % 2) next.push(field[field.length - 1]);
    field = next;
  }
  return { matches, champion: field[0] ?? null };
}
