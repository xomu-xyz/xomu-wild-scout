# Wild Scout

Paste any Solana token and see if its holders could hatch [Xomu](https://xomu.xyz) with it.

Xomu is a launchpad on Solana where every coin hatches its own beasts and holders battle with them. **Wild coins** bring that to tokens that already exist: a community keeps its token, its liquidity and its chart, and gets a species its holders hatch by depositing the token they already hold. Part of each deposit burns; the rest stays inside the Xomu and can be melted back into tokens.

Wild Scout answers the first question a community asks: can our coin do this, and what would it look like?

- **Live:** [xomu.xyz/scout](https://xomu.xyz/scout) (inside the Xomu app, with the species art)
- **This repo:** the same scout as a small standalone app you can run in a minute
- **Demo video:** _link coming_

![A scout report for Bonk](docs/report.jpg)

## What it does

1. **Scouts the token.** Price, market cap, liquidity, volume, holders, holder spread, trades and pool age, from the CoinGecko API.
2. **Reads the mint on Solana.** Token program, freeze authority, mint authority and every Token-2022 extension, decoded from the mint account itself.
3. **Gives a verdict.** Whether the Xomu program would accept the mint, and how ready the community is against four goals.
4. **Sizes the egg.** How many tokens hatch one Xomu at today's price, how much burns per hatch, and the hatch fee in dollars.
5. **Checks your wallet.** Connect a Solana wallet to see how many eggs the tokens you hold would hatch.
6. **Shows trending tokens.** CoinGecko's trending Solana pools, one click to scout each.

![The species preview on xomu.xyz/scout](docs/species.jpg)

## Run it

Needs Node 20 or later.

```bash
git clone https://github.com/xomu-xyz/xomu-wild-scout.git
cd xomu-wild-scout
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000 and pick Bonk, or paste any Solana token address.

It works without a key: the onchain data then comes from the keyless GeckoTerminal API, which is CoinGecko's own onchain API with a lower rate limit. For full use, put a CoinGecko key in `.env`:

| Variable | What it is |
| --- | --- |
| `COINGECKO_API_KEY` | Your CoinGecko API key |
| `COINGECKO_PLAN` | `pro` for paid plans (Analyst, Lite, Pro), `demo` for a free Demo key |
| `SOLANA_RPC` | A Solana mainnet RPC; the public one is rate limited |
| `PORT` | Defaults to 3000 |

The key never reaches the browser: the page calls this server, and the server calls CoinGecko.

```bash
npm test          # 16 tests, no network needed
npm run typecheck
```

## How CoinGecko API is used

All market and community data comes from CoinGecko's onchain endpoints on the `solana` network. See [`src/scout.ts`](src/scout.ts).

| Endpoint | Used for |
| --- | --- |
| `/onchain/networks/solana/tokens/{address}?include=top_pools` | Price, market cap, FDV, liquidity, 24h volume, and the top pools with their 24h buys, sells, unique traders, price change and creation date |
| `/onchain/networks/solana/tokens/{address}/info` | Name, logo, links, categories, holder count and how much the top 10 wallets hold |
| `/onchain/networks/solana/trending_pools?include=base_token` | The trending list on the home screen |
| `/simple/price?ids=solana&vs_currencies=usd` | The SOL price, to show the hatch fee in dollars |

From that data Wild Scout works out:

- **Community readiness:** holders (goal 2,000), liquidity (goal $50K), unique traders in 24h across the top pools (goal 200) and days since the first pool (goal 30). All four met is "Ready", two or three is "Close", fewer is "Early".
- **The egg:** tokens worth about $5 at the current price, rounded to a number people can say (1, 2 or 5 times a power of ten).
- **The burn:** tokens burned per hatch and per 1,000 hatches, in tokens and dollars.

Answers are cached for a minute per token and two minutes for the trending list, so a shared link does not spend the quota. CoinGecko's attribution is shown at the bottom of the page.

## How Solana is used

- **The mint account, over RPC** (`getAccountInfo`). Wild Scout decodes the SPL Token and Token-2022 mint layouts itself, including the Token-2022 extension list. These are the rules the Xomu program enforces when a Wild species is created: no freeze authority, and no extension other than metadata and groups, so no transfer fee, transfer hook, permanent delegate, pausable or confidential transfers. A mint that breaks them gets a plain-English reason for each.
- **The holder's wallet.** Connecting a wallet (Phantom or any wallet that injects `window.solana`) reads the holder's balance of that token (`getTokenAccountsByOwner`) and turns it into eggs.
- **The Xomu program** on devnet is where Wild species live today: [$tWILD](https://xomu.xyz/coins) is a test token with its own Wildling species. Wild coins open on mainnet with Xomu's mainnet launch.

![A mint the program would refuse](docs/refused.jpg)

## Built for the Long Tail hackathon

Xomu existed before this hackathon. Everything in this repo, and the `/scout` page and `/api/scout` routes in the Xomu app, were built from 1 December 2026:

- the CoinGecko client and report builder
- the mint decoder for SPL Token and Token-2022
- the readiness goals, egg sizing and burn maths
- the wallet balance check
- this standalone app and its tests
- the `/scout` page on xomu.xyz with the species preview

What came before: the Xomu program itself, including the Wild species instruction and its mint checks, and the species art.

## Layout

```
src/scout.ts     CoinGecko client, mint decoder, report builder
src/server.ts    HTTP server: the page and /api/scout, /api/trending, /api/balance
public/          the page (plain HTML, CSS and JS)
test/            unit and server tests with fixtures
```

## License

MIT
