# Trevio

**A dollar account for Brazilians, now with a market to invest in it.** Trevio is a mobile wallet where people keep their money in stablecoins (digital dollars, euros and reais), top up with Pix, and pay and send like in a bank app. For this hackathon we built **Mercado**: one screen to find world stocks (tokenized on Solana) and crypto, understand them in plain Portuguese, and buy them with the stablecoin balance they already have.

> Built for **Long Tail: Consumer Apps with CoinGecko Data** (Solana × CoinGecko × Superteam).

| | |
| --- | --- |
| **Demo video (≤ 3 min)** | `ADD LINK` (YouTube / Loom / X) |
| **Live app** | `ADD LINK`. Or run it locally in 2 minutes: see [Run it](#run-it) |
| **Repository** | https://github.com/vultewallet/Trevio |
| **Built during the hackathon** | Mercado (from Dec 7, 2026). See [What we built during the hackathon](#what-we-built-during-the-hackathon) |

<p align="center">
  <img src="docs/screenshots/01-mercado.png" width="200" alt="Mercado: world stocks tokenized on Solana, live prices from CoinGecko" />
  <img src="docs/screenshots/02-acao-apple.png" width="200" alt="Apple stock detail with chart and CoinGecko attribution" />
  <img src="docs/screenshots/03-seguranca-solana.png" width="200" alt="Safety check of a Solana token: mint and freeze authority, holder concentration" />
  <img src="docs/screenshots/04-comprar.png" width="200" alt="Buying Apple with the dollar (USDT) balance" />
</p>
<p align="center"><sub>Explore stocks · Stock detail · Safety check of a Solana token · Buy with your balance</sub></p>

---

## The problem

Millions of Brazilians want two things their bank makes hard: **saving in dollars** to protect against the real, and **owning a piece of companies like Apple or NVIDIA**. Today that means opening a foreign brokerage account, sending a wire, paying IOF and spread, and learning a new app in English. Crypto apps could do it, but they talk in tickers, contracts and charts that a first-time user can't read.

## What Trevio is

Trevio is a consumer wallet built for people who have never used crypto:

- **Accounts in dollars, euros and reais**, backed by stablecoins (USDT, EURC, BRL).
- **Top up with Pix**, Brazil's instant payment system: pay a QR code, get digital dollars.
- **Send and pay** to a Pix key or to a wallet address (Solana, Base, Tron), confirmed with a PIN or Face ID.
- **Mercado** (new): invest that balance in world stocks and crypto.

No seed phrases on the main screen, no gas, no jargon: amounts are always in the user's currency, and every crypto concept is explained in a sentence.

## Mercado: what it does

Mercado is the fourth tab of the app. A user who has never bought a stock can:

1. **Discover**: search crypto and stocks by name or ticker, see what's trending today, and browse **Cripto**, **Ações** (stocks), **Favoritos**, biggest gainers and losers, and volume.
2. **Understand**: open any asset and get its live price, the change for 1D / 1W / 1M / 3M / 1Y / Max, a chart to scrub with a finger, key stats (rank, market value, all-time high, supply), a plain-language description, contracts and official links.
3. **Check if it's safe**: for tokens on Solana, a **safety score out of 100** with the signals that matter before buying (honeypot, mint authority, freeze authority, verified token, top-10 holder concentration, creator share, holders). Each signal has a one-tap explanation in everyday Portuguese.
4. **Buy with the balance they already have**: tap **Comprar**, type how much to invest in dollars, euros or reais, see "you receive ≈ 0.03 AAPL" priced live, review, and confirm with the PIN or Face ID.
5. **Follow up**: save favorites and set **price alerts** ("tell me when Apple goes above US$ 350"), which fire as an in-app notification.

### World stocks, on Solana

The **Ações** list shows 23 companies (Apple, NVIDIA, Tesla, Microsoft, Alphabet, Amazon, Meta, Anthropic, SpaceX and more) as **xStocks**: tokens on Solana backed 1:1 by the real share. The user sees "Apple · AAPL" with the company's logo, not "Apple xStock · AAPLx". The token wrapper is an implementation detail; the price and the chart are the stock's.

## How CoinGecko API is used

CoinGecko is the data layer for the whole Mercado tab: every price, chart, description, trending list and safety signal comes from it.

| Endpoint | What it powers in the app |
| --- | --- |
| `GET /coins/markets` | Crypto top 100, the 23 tokenized stocks, favorites, live price + 24h change of the open asset |
| `GET /coins/{id}/market_chart` | Price chart for 1D, 1W, 1M, 3M, 1Y and Max |
| `GET /coins/{id}` | Description (in Portuguese when available), contracts per chain, official links, launch date |
| `GET /simple/price` (usd, eur, brl) | Live quote while buying, in the currency of the account the user pays from |
| `GET /search` | Search beyond the top 100 (any coin listed on CoinGecko) |
| `GET /search/trending` | "Em alta" strip: what people are searching for today |
| `GET /asset_platforms` | Chain names and logos for each contract address |
| `GET /onchain/networks/{network}/tokens/{address}/info` | **Safety tab**: GeckoTerminal security data for the token on Solana (and other chains): mint/freeze authority, honeypot, holders, top-10 concentration, creator share, GT score |

**Built to respect the API**
- Polling only while the screen is in front and the app is in the foreground: the list and the open asset refresh every 60 s, trending every 10 min, profiles every 6 h, and long chart ranges are cached up to 6 h (React Query).
- Rate-limit (HTTP 429) and offline errors get their own friendly state with a retry button, and stale data stays on screen while it refreshes.
- Search is debounced and merges local matches with remote results.

**Attribution**: CoinGecko's official logo is shown on every asset screen, under the chart, and links to the asset's CoinGecko page. A "Dados fornecidos pela CoinGecko" note sits under the stats, following the [attribution guide](https://brand.coingecko.com/resources/attribution-guide).

Code: [`src/features/market/api/market.ts`](src/features/market/api/market.ts) (endpoints), [`src/features/market/queries.ts`](src/features/market/queries.ts) (caching and polling), [`src/features/market/api/client.ts`](src/features/market/api/client.ts) (client, timeout, errors).

## How Solana is used

- **The stocks are Solana tokens.** Every stock in Mercado is an xStock, an SPL token on Solana backed 1:1 by the share. Trevio reads its price, history and contract (mint address) through CoinGecko.
- **On-chain safety data from Solana.** The Safety tab takes the token's Solana mint address from CoinGecko and queries CoinGecko's on-chain endpoint (`/onchain/networks/solana/tokens/{mint}/info`). It turns the result into a score and plain-language checks: is the **mint authority** revoked (no one can print more), is the **freeze authority** revoked (no one can freeze your tokens), how concentrated the **top 10 holders** are, the creator's share and the holder count.
- **Solana as a money rail.** In Send, the app recognises Solana wallet addresses and treats the transfer as a Solana transaction (explorer link on Solscan).

**What's next on Solana** (see [Real vs. simulated](#real-vs-simulated)): settle purchases as a USDC/USDT → xStock swap on Solana via Jupiter, executed from the user's embedded wallet, so "Comprar AAPL" ends in an AAPLx SPL token in the user's account.

## Real vs. simulated

We want judges to know exactly what they are looking at.

| Part | Status in this build |
| --- | --- |
| Market data: prices, charts, search, trending, descriptions, Solana safety data | **Real**, live from CoinGecko API |
| Mercado UI: search, filters, favorites, price alerts, buy flow, PIN / Face ID | **Real and working** (favorites and alerts are stored on the device) |
| Buy quote ("you receive ≈ 0.03 AAPL") | **Real**, live from CoinGecko `/simple/price` |
| Purchase settlement (the swap itself) | **Simulated**: the balance is debited and a receipt is created, but no on-chain swap is sent yet |
| Wallet balances, Pix deposits, sign-up | **Simulated** (mock backend): a Pix deposit "confirms" about 12 s after the QR code is created |

## What we built during the hackathon

Trevio's base app (onboarding, Home, accounts, Pix deposit and send flows) existed before the hackathon. Everything below was built **from December 7, 2026**, and is new:

- **Mercado tab** replacing the old "Gastos" tab (`src/features/market/`, `src/app/(app)/market/`, `src/app/(app)/buy/`)
- CoinGecko integration: API client, 8 endpoints, caching and polling, error and rate-limit states
- Explore list: search across all of CoinGecko, trending strip, Cripto / Ações / Favoritos / gainers / losers / volume filters
- **23 world stocks tokenized on Solana** (xStocks), with official company logos
- Asset detail: live price, chart with 6 periods and finger scrubbing, stats, description, contracts with copy, links
- **Safety tab** on Solana on-chain data: score out of 100 with plain-language signals
- **Buy with balance**: amount screen in USD / EUR / BRL, live quote, review, PIN / Face ID confirmation, receipt
- Favorites and price alerts, persisted on the device
- CoinGecko attribution with the official logo

The full history is public in the [commit log](https://github.com/vultewallet/Trevio/commits/main): every hackathon commit is dated Dec 7–10, 2026.

## Run it

**You need:** Node.js 20+ and npm. Optional: the [Expo Go](https://expo.dev/go) app on your phone.

```bash
git clone https://github.com/vultewallet/Trevio.git
cd Trevio
npm install
cp .env.example .env.local   # then add your CoinGecko API key (see below)
npx expo start
```

Then press **`w`** to open it in the browser (use your browser's mobile view, ~390 px wide), or scan the QR code with **Expo Go** on your phone.

**CoinGecko key** (`.env.local`, never committed):

```bash
EXPO_PUBLIC_COINGECKO_API_KEY=your-key
EXPO_PUBLIC_COINGECKO_API_PLAN=pro   # "pro" for Analyst/Pro keys, "demo" for Demo keys
```

Without a key the app falls back to CoinGecko's public API, which works but has a low shared rate limit.

### 3-minute walkthrough

1. **Sign up** (simulated): any name and e-mail, **any 6-digit code** to verify, a username, then create a 4-digit PIN (not a sequence like 1234).
2. **Add money**: on Home tap **Depositar** → *Dólar americano* → type an amount → *Continuar* → *Gerar QR Code Pix*. After ~12 s the deposit "confirms" and your USDT balance goes up.
3. **Mercado** tab → **Ações** → **Apple**. Scrub the chart, switch periods, open **Sobre**.
4. Search **bonk** → **Segurança**: the safety score from Solana on-chain data. Tap any ⓘ for the explanation.
5. Back on Apple, tap the **bookmark** and the **bell** (set an alert at +5%), then **Comprar AAPL**: type US$ 20, *Revisar*, *Confirmar compra*, enter your PIN. Done: receipt, and the balance is debited.

## Tech

- **Expo SDK 58** (React Native 0.88, TypeScript) with **Expo Router**: one codebase for iOS, Android and web
- **TanStack React Query** for fetching, caching and polling CoinGecko data; **Zustand** for app state; AsyncStorage for favorites and alerts
- **react-native-svg** for the chart, **Reanimated 4** for motion, **expo-local-authentication** for Face ID / Touch ID
- Trevio's own design system (`src/design-system/`), from our Figma file

```
src/
  app/(app)/(tabs)/market.tsx   Mercado tab
  app/(app)/market/[id].tsx     Asset detail
  app/(app)/buy/                Buy flow: amount → review → PIN → processing → success
  features/market/
    api/                        CoinGecko client and endpoints
    queries.ts                  React Query hooks: cache times, polling
    components/                 List, rows, chart, period pills, tabs, sheets
    components/detail/          Market, About and Safety tabs, alert sheet
    watchlist.ts                Favorites and price alerts (persisted)
    purchase.ts                 Buy-with-balance state and (mock) settlement
```

Checks: `npm run typecheck` and `npm run lint`.

## Security

- No API keys in the repository. `.env.local` is git-ignored; [`.env.example`](.env.example) lists the variables with empty values.
- `EXPO_PUBLIC_` variables are bundled into the client, which is fine for a local demo build. In production the CoinGecko calls go through Trevio's backend, which holds the key; only `src/features/market/api/client.ts` changes.

## Roadmap

- On-chain settlement: stablecoin → xStock swaps on Solana via Jupiter, from an embedded wallet
- Portfolio view: holdings, average price and P&L per stock (CoinGecko historical prices)
- Price alerts as push notifications from the backend, so they fire with the app closed
- Recurring buys ("invest R$ 100 in Apple every month")

## Team

- **Denilson Lopes** – Founder & CDO
- **Jonathan Borges** – Co-Founder & CTO

---

Market data by [CoinGecko](https://www.coingecko.com). Company names and logos belong to their owners; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Nothing in the app is investment advice.
