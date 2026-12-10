# Token Brawl

Any two Solana tokens. One fight.

Every Solana token gets a beast whose stats come from its live market on CoinGecko: liquidity is its health, 24h volume its attack, holders its defense, traders its speed. Pick two tokens and Token Brawl runs 200 fights between them, then tells you who won and why, in plain words. Then you can take control of either side and try to beat the numbers yourself.

Every day, sixteen trending Solana tokens on CoinGecko meet in a knockout. You pick the champion with your Solana wallet. At midnight UTC the bracket runs on each token's closing numbers, so the token whose market grows during the day grows a stronger beast.

It is built on [Xomu](https://xomu.xyz), a launchpad on Solana where every coin hatches its own beasts. This repo also has **Wild Scout**, which checks whether a token's holders could hatch Xomu with it.

- **Live:** [xomu.xyz/brawl](https://xomu.xyz/brawl), with the 3D beasts, playable fights and daily picks
- **Wild Scout:** [xomu.xyz/scout](https://xomu.xyz/scout)
- **This repo:** both as a small standalone app you can run in a minute
- **Demo video:** _link coming_

![Bonk against dogwifhat on xomu.xyz/brawl](docs/brawl.jpg)

## What it does

1. **Find any token.** Type a name or symbol; the search comes from CoinGecko's onchain pool search. An address works too.
2. **Build its beast.** Four stats, each read from one market number and shown next to it, so anyone can see why a beast is strong or weak. Its element and class come from the token's name and categories.
3. **Fight 200 times.** Both sides are played by the same bot. Each fight uses three fresh beasts per token with their own moves, so matchups still matter, but the market decides most of it. The same numbers always give the same fights.
4. **Explain it.** "BONK shrugs off hits: holders 1.0M against 265.0K." No charts to read, no jargon.
5. **Play it.** On xomu.xyz, take either side against the bot in a full battle.
6. **Today's Brawl.** The day's sixteen trending tokens as a knockout, a live "if it ended now" bracket, one champion pick per wallet, yesterday's result and the best callers.

![Taking BONK into a fight against the bot](docs/fight.jpg)

## Run it

Needs Node 20 or later.

```bash
git clone https://github.com/xomu-xyz/xomu-wild-scout.git
cd xomu-wild-scout
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000/brawl and pick Bonk vs dogwifhat, or search for any Solana token. Wild Scout is at http://localhost:3000.

It runs without a key on CoinGecko's keyless onchain API (GeckoTerminal), which allows about 30 calls a minute. For full use, put a CoinGecko key in `.env`:

| Variable | What it is |
| --- | --- |
| `COINGECKO_API_KEY` | Your CoinGecko API key |
| `COINGECKO_PLAN` | `pro` for paid plans (Analyst, Lite, Pro), `demo` for a free Demo key |
| `SOLANA_RPC` | A Solana mainnet RPC; the public one is rate limited |
| `PORT` | Defaults to 3000 |

The key never reaches the browser: the page calls this server, and the server calls CoinGecko.

```bash
npm test          # 21 tests, no network needed
npm run typecheck
```

## How CoinGecko API is used

The product is the CoinGecko data: every stat, every fight and every daily bracket comes from it. All calls use the onchain endpoints on the `solana` network. See [`src/scout.ts`](src/scout.ts) and [`src/brawl.ts`](src/brawl.ts).

| Endpoint | Used for |
| --- | --- |
| `/onchain/search/pools?query=…&network=solana&include=base_token` | Finding a token by name or symbol |
| `/onchain/networks/solana/tokens/{address}?include=top_pools` | Price, 24h change, liquidity and 24h volume; unique traders, buys and sells from the top pools |
| `/onchain/networks/solana/tokens/{address}/info` | Name, logo, categories, holder count and how much the top 10 wallets hold |
| `/onchain/networks/solana/trending_pools?include=base_token` | The daily field of sixteen, and the trending list of twenty (two pages when one runs short) |
| `/simple/price?ids=solana&vs_currencies=usd` | The SOL price, for Wild Scout's hatch fee |

How the numbers become a beast ([`beastStats`](src/brawl.ts)):

| Stat | From | Scale (log) |
| --- | --- | --- |
| Health | Liquidity | $5K to $20M |
| Attack | 24h volume | $10K to $100M |
| Defense | Holders, and how spread out they are (top 10 share) | 100 to 1M holders |
| Speed | Unique traders in 24h | 20 to 50K |
| Momentum | 24h price change | lifts or lowers every stat a little |

Answers are cached for a minute per token, two minutes for trending and five for searches, so a shared link does not spend the quota. CoinGecko is credited wherever its data is shown.

## How Solana is used

- **Every fighter is a Solana token**, found and read by its mint address on Solana mainnet.
- **Picks are signed by a Solana wallet.** On xomu.xyz, picking a champion signs you in with Sign-In With Solana (the wallet signs a message; it costs nothing and moves no funds), and each wallet gets one pick a day on the leaderboard.
- **Wild Scout reads the mint account** over RPC (`getAccountInfo`) and decodes the SPL Token and Token-2022 layouts, including the extension list, to check the rules the Xomu program enforces for a Wild species. It also reads a connected wallet's balance of the token (`getTokenAccountsByOwner`).
- **The beasts and the battle engine are Xomu's.** Xomu is a Solana program (devnet today) where every coin hatches its own beasts; Token Brawl gives every token on Solana one, no launch needed. The engine is open source: [@xomu/engine](https://www.npmjs.com/package/@xomu/engine).

![Wild Scout: a scout report for Bonk](docs/report.jpg)

## Built for the Long Tail hackathon

Xomu existed before this hackathon. Everything in this repo, and the `/brawl` and `/scout` pages with their APIs on xomu.xyz, were built from 1 December 2026:

- Token Brawl: the market-to-beast stats, the 200-fight matchup, the reasons, the playable fight against the bot, search by name
- Today's Brawl: the daily field from trending tokens, wallet picks, settlement on closing numbers, the leaderboard
- Wild Scout: the CoinGecko client, the SPL Token and Token-2022 mint decoder, the readiness goals, egg sizing and the wallet check
- this standalone app and its tests

What came before: the Xomu program, its battle engine (published as @xomu/engine), the beast art and the rest of xomu.xyz.

## Layout

```
src/brawl.ts     market numbers to beast stats, fights, odds, reasons, the daily knockout
src/scout.ts     CoinGecko client, mint decoder, Wild Scout report
src/server.ts    HTTP server: the pages and /api/brawl, /api/search, /api/scout, /api/trending
public/          the pages (plain HTML, CSS and JS)
test/            unit and server tests with fixtures
```

## License

MIT
