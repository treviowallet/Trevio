# Vulte

**A global account in digital dollars, now with world stocks inside.** Vulte is a mobile account where anyone can hold money in stablecoins (digital dollars, euros and reais), add funds, send and pay like in a bank app, without knowing anything about crypto. For this hackathon we built **Stocks**: one place to discover world stocks (tokenized on Solana) and crypto, understand them in plain language, and buy them with the balance already in the account.

> Built for **Long Tail: Consumer Apps with CoinGecko Data** (Solana × CoinGecko × Superteam).

| | |
| --- | --- |
| **Demo video (≤ 3 min)** | https://youtube.com/shorts/tkVG-vwm7GE |
| **Try it** | Run it locally in 2 minutes in your browser or with Expo Go: see [Run it](#run-it). A public build is coming soon. |
| **Repository** | https://github.com/vultewallet/Vulte |
| **Built during the hackathon** | Stocks (from Dec 7, 2026). See [What we built during the hackathon](#what-we-built-during-the-hackathon) |

<p align="center">
  <img src="docs/screenshots/01-stocks.png" width="200" alt="Stocks: world stocks tokenized on Solana, with live prices from CoinGecko" />
  <img src="docs/screenshots/02-apple-stock.png" width="200" alt="Apple stock detail with price chart and CoinGecko attribution" />
  <img src="docs/screenshots/03-solana-safety-check.png" width="200" alt="Safety check of a Solana token: mint and freeze authority, holder concentration" />
  <img src="docs/screenshots/04-buy.png" width="200" alt="Buying Apple with the digital dollar (USDT) balance" />
</p>
<p align="center"><sub>Explore stocks · Stock detail · Safety check of a Solana token · Buy with your balance</sub></p>

<sub>The app's interface is in Brazilian Portuguese, our first launch market. See the [glossary](#glossary-app-labels-in-english) for what each label means.</sub>

---

## The problem

Most people in the world earn and save in a currency that loses value, and they want two things their local bank makes hard: **holding dollars** and **owning a piece of companies like Apple or NVIDIA**. Today that means opening a foreign brokerage account, sending an international wire, paying currency conversion fees and spreads, and learning an app built for someone else. Crypto apps could do it, but they talk in tickers, contracts and charts that a first-time user can't read.

## What Vulte is

Vulte is a **global account** built for people who have never used crypto:

- **Balances in dollars, euros and reais**, backed by stablecoins (USDT, EURC and BRL).
- **Add money with local payment rails.** We launch in Brazil with Pix, the country's instant payment system: pay a QR code and receive digital dollars in seconds.
- **Send and pay** to a local payment key or to a wallet address (Solana, Base, Tron), confirmed with a PIN or Face ID.
- **Stocks** (new): invest the balance in world stocks and crypto.

No seed phrases on the main screen, no gas fees, no jargon: amounts always show in the user's currency, and every crypto concept is explained in one sentence.

## Stocks: what it does

Stocks is a tab of the app (the globe icon). A person who has never bought a stock can:

1. **Discover**: search stocks and crypto by name or ticker, see what's trending today, and filter by **Crypto**, **Stocks**, **Favorites**, **Top gainers**, **Top losers** and **Volume**.
2. **Understand**: open any asset to see its live price, the change over 1 day, 1 week, 1 month, 3 months, 1 year or all time, a chart you can scrub with a finger, key stats (rank, market value, all-time high, supply), a plain-language description, contract addresses and official links.
3. **Check if it's safe**: for tokens on Solana, a **safety score out of 100** with the signals that matter before buying (honeypot, mint authority, freeze authority, verified token, top-10 holder concentration, creator share, number of holders). Each signal has a one-tap explanation in everyday language.
4. **Buy with the balance they already have**: tap **Buy**, type how much to invest in dollars, euros or reais, see "you receive ≈ 0.03 AAPL" priced live, review, and confirm with the PIN or Face ID.
5. **Follow up**: save favorites and set **price alerts** ("tell me when Apple goes above US$ 350"), which show up as an in-app notification.

### World stocks, on Solana

The **Stocks** filter lists 23 companies (Apple, NVIDIA, Tesla, Microsoft, Alphabet, Amazon, Meta, Anthropic, SpaceX and more) as **xStocks**: tokens on Solana backed 1:1 by the real share. The user sees "Apple · AAPL" with the company's logo, not "Apple xStock · AAPLx". The token wrapper is an implementation detail; the price and the chart are the stock's.

## How CoinGecko API is used

CoinGecko is the data layer of the whole Stocks tab: every price, chart, description, trending list and safety signal comes from it.

| Endpoint | What it powers in the app |
| --- | --- |
| `GET /coins/markets` | Crypto top 100, the 23 tokenized stocks, favorites, live price and 24h change of the open asset |
| `GET /coins/{id}/market_chart` | Price chart for 1 day, 1 week, 1 month, 3 months, 1 year and all time |
| `GET /coins/{id}` | Description (localized when available), contracts per chain, official links, launch date |
| `GET /simple/price` (usd, eur, brl) | Live quote while buying, in the currency of the balance the user pays from |
| `GET /search` | Search beyond the top 100 (any coin listed on CoinGecko) |
| `GET /search/trending` | "Trending" strip: what people are searching for today |
| `GET /asset_platforms` | Chain names and logos for each contract address |
| `GET /onchain/networks/{network}/tokens/{address}/info` | **Safety tab**: GeckoTerminal security data for the token on Solana (and other chains): mint and freeze authority, honeypot, holders, top-10 concentration, creator share, GT score |

**Built to respect the API**
- Data refreshes only while the screen is open and the app is in the foreground: the list and the open asset every 60 s, trending every 10 min, asset profiles every 6 h, and long chart ranges are cached for up to 6 h (React Query).
- Rate-limit (HTTP 429) and offline errors get their own friendly screen with a retry button, and the last data stays visible while it refreshes.
- Search waits until the user stops typing and merges local matches with remote results.

**Attribution**: CoinGecko's official logo appears on every asset screen, under the chart, and links to that asset's page on CoinGecko. A "Data provided by CoinGecko" note sits under the stats, following the [attribution guide](https://brand.coingecko.com/resources/attribution-guide).

Code: [`src/features/market/api/market.ts`](src/features/market/api/market.ts) (endpoints), [`src/features/market/queries.ts`](src/features/market/queries.ts) (caching and refresh), [`src/features/market/api/client.ts`](src/features/market/api/client.ts) (client, timeout, errors).

## How Solana is used

- **The stocks are Solana tokens.** Every stock in the app is an xStock, an SPL token on Solana backed 1:1 by the share. Vulte reads its price, history and contract (mint address) through CoinGecko.
- **On-chain safety data from Solana.** The Safety tab takes the token's Solana mint address from CoinGecko and queries CoinGecko's on-chain endpoint (`/onchain/networks/solana/tokens/{mint}/info`). It turns the result into a score and plain-language checks: is the **mint authority** revoked (no one can create more tokens), is the **freeze authority** revoked (no one can freeze your tokens), how concentrated the **top 10 holders** are, the creator's share and the number of holders.
- **Solana as a money rail.** When sending money, the app recognizes Solana wallet addresses and treats the transfer as a Solana transaction, with a link to it on the Solscan explorer.

**What's next on Solana** (see [Real vs. simulated](#real-vs-simulated)): settle each purchase as a USDC/USDT → xStock swap on Solana via Jupiter, from the user's embedded wallet, so buying Apple ends with an AAPLx SPL token in the user's account.

## Real vs. simulated

We want judges to know exactly what they are looking at.

| Part | Status in this build |
| --- | --- |
| Market data: prices, charts, search, trending, descriptions, Solana safety data | **Real**, live from CoinGecko API |
| Stocks interface: search, filters, favorites, price alerts, buy flow, PIN / Face ID | **Real and working** (favorites and alerts are saved on the device) |
| Buy quote ("you receive ≈ 0.03 AAPL") | **Real**, live from CoinGecko `/simple/price` |
| Purchase settlement (the swap itself) | **Simulated**: the balance is debited and a receipt is created, but no on-chain swap is sent yet |
| Account balances, deposits, sign-up | **Simulated** (mock backend): a Pix deposit "confirms" about 12 s after its QR code is created |

## What we built during the hackathon

Vulte's base app (sign-up, Home, balances, deposit and send flows) existed before the hackathon. Everything below was built **from December 7, 2026**, and is new:

- **Stocks tab**, replacing the old spending tab (`src/features/market/`, `src/app/(app)/market/`, `src/app/(app)/buy/`)
- CoinGecko integration: API client, 8 endpoints, caching and refresh, error and rate-limit screens
- Explore list: search across all of CoinGecko, trending strip, Crypto / Stocks / Favorites / Top gainers / Top losers / Volume filters
- **23 world stocks tokenized on Solana** (xStocks), with official company logos
- Asset detail: live price, chart with 6 periods and finger scrubbing, stats, description, contracts with copy, links
- **Safety tab** on Solana on-chain data: score out of 100 with plain-language signals
- **Buy with balance**: amount screen in USD / EUR / BRL, live quote, review, PIN / Face ID confirmation, receipt
- Favorites and price alerts, saved on the device
- CoinGecko attribution with the official logo

The full history is public in the [commit log](https://github.com/vultewallet/Vulte/commits/main): every hackathon commit is dated from Dec 7, 2026.

## Run it

**You need:** Node.js 20+ and npm. Optional: the [Expo Go](https://expo.dev/go) app on your phone.

```bash
git clone https://github.com/vultewallet/Vulte.git
cd Vulte
npm install
cp .env.example .env.local   # then add your CoinGecko API key (see below)
npx expo start
```

Then press **`w`** to open it in the browser (use your browser's mobile view, about 390 px wide), or scan the QR code with **Expo Go** on your phone.

**CoinGecko key** (`.env.local`, never committed):

```bash
EXPO_PUBLIC_COINGECKO_API_KEY=your-key
EXPO_PUBLIC_COINGECKO_API_PLAN=pro   # "pro" for Analyst/Pro keys, "demo" for Demo keys
```

Without a key the app falls back to CoinGecko's public API, which works but has a low shared rate limit.

### 3-minute walkthrough

Labels in quotes are what you'll see on screen; the [glossary](#glossary-app-labels-in-english) translates all of them.

1. **Sign up** (simulated): any name and e-mail, **any 6-digit code** to verify, a username, then create a 4-digit PIN (not a sequence like 1234).
2. **Add money**: on Home tap **Deposit** ("Depositar") → **US dollar** ("Dólar americano") → type an amount → **Continue** ("Continuar") → **Generate Pix QR code** ("Gerar QR Code Pix"). After about 12 s the deposit "confirms" and your dollar balance goes up.
3. Open the **Stocks tab** (globe icon) → **Stocks** filter ("Ações") → **Apple**. Scrub the chart, switch periods, open **About** ("Sobre").
4. Search **bonk** → **Safety** ("Segurança"): the safety score from Solana on-chain data. Tap any ⓘ for the explanation.
5. Back on Apple, tap the **bookmark** and the **bell** (set an alert at +5%), then **Buy AAPL** ("Comprar AAPL"): type US$ 20 → **Review** ("Revisar") → **Confirm purchase** ("Confirmar compra") → enter your PIN. Done: you get a receipt and the balance is debited.

### Glossary: app labels in English

| On screen (Portuguese) | In English | What it means |
| --- | --- | --- |
| Início | Home | Balances and recent activity |
| Stocks | Stocks | The tab (globe icon) to discover and buy world stocks and crypto |
| Depositar | Deposit | Add money to the account |
| Dólar americano | US dollar | The digital dollar balance (USDT) |
| Continuar | Continue | Go to the next step |
| Gerar QR Code Pix | Generate Pix QR code | Creates the QR code you pay with Pix, Brazil's instant payment system |
| Buscar criptomoedas e ações | Search crypto and stocks | Search by name or ticker |
| Em alta | Trending | What people are searching for today on CoinGecko |
| Explorar | Explore | The full list of assets |
| Cripto / Ações / Favoritos | Crypto / Stocks / Favorites | List filters |
| Maiores altas / Maiores quedas / Volume | Top gainers / Top losers / Volume | Sort by 24h change or trading volume |
| 1D · 1S · 1M · 3M · 1A · MAX | 1D · 1W · 1M · 3M · 1Y · Max | Chart period |
| Últimas 24 horas | Last 24 hours | Price change for the selected period |
| Visão geral / Sobre / Segurança | Overview / About / Safety | Tabs on the asset screen: key stats, description and links, safety check |
| Ranking · Recorde histórico · Em circulação | Rank · All-time high · Circulating supply | Key stats, next to the market value |
| Autoridade de emissão / de congelamento | Mint / Freeze authority | Whether someone can still create more tokens or freeze holders' tokens |
| Concentração nos 10 maiores | Top-10 holder concentration | Share of the supply held by the 10 largest wallets |
| Participação do criador | Creator share | Share of the supply held by the token's creator |
| Comprar | Buy | Start a purchase with your balance |
| Quanto você quer investir? | How much do you want to invest? | Amount to spend, in your balance's currency |
| Você recebe ≈ | You receive ≈ | Estimated amount of the asset, at the live price |
| Saldo disponível | Available balance | What you can spend |
| Revisar / Confirmar compra | Review / Confirm purchase | Check the details, then confirm with your PIN or Face ID |
| Alerta de preço / Criar alerta | Price alert / Create alert | Get notified when the price reaches a target |

## Tech

- **Expo SDK 58** (React Native 0.88, TypeScript) with **Expo Router**: one codebase for iOS, Android and web
- **TanStack React Query** for fetching, caching and refreshing CoinGecko data; **Zustand** for app state; AsyncStorage for favorites and alerts
- **react-native-svg** for the chart, **Reanimated 4** for motion, **expo-local-authentication** for Face ID / Touch ID
- Vulte's own design system (`src/design-system/`), from our Figma file

```
src/
  app/(app)/(tabs)/market.tsx   Stocks tab
  app/(app)/market/[id].tsx     Asset detail
  app/(app)/buy/                Buy flow: amount → review → PIN → processing → success
  features/market/
    api/                        CoinGecko client and endpoints
    queries.ts                  React Query hooks: cache times, refresh
    components/                 List, rows, chart, period pills, tabs, sheets
    components/detail/          Market, About and Safety tabs, price alert sheet
    watchlist.ts                Favorites and price alerts (saved on the device)
    purchase.ts                 Buy-with-balance state and (simulated) settlement
```

Checks: `npm run typecheck` and `npm run lint`.

## Security

- No API keys in the repository. `.env.local` is git-ignored; [`.env.example`](.env.example) lists the variables with empty values.
- `EXPO_PUBLIC_` variables are bundled into the app, which is fine for a local demo build. In production the CoinGecko calls go through Vulte's backend, which holds the key; only `src/features/market/api/client.ts` changes.

## Roadmap

- On-chain settlement: stablecoin → xStock swaps on Solana via Jupiter, from an embedded wallet
- Portfolio view: holdings, average price and profit/loss per stock (CoinGecko historical prices)
- Price alerts as push notifications from the backend, so they arrive with the app closed
- Recurring buys ("invest US$ 20 in Apple every month")
- More local payment rails beyond Pix, for new countries

## Team

- **Denilson Lopes**, Founder & CDO
- **Jonathan Borges**, Co-Founder & CTO

## License

**Copyright © 2026 Vulte. All rights reserved.**

This is proprietary software, not open source. The code is public only so judges and organizers can review it: you may read it and run it locally to evaluate the project, but you may not copy, modify, redistribute, deploy or reuse any part of it, or use the Vulte name and brand, without written permission from the team. See [LICENSE](LICENSE) for the full terms.

---

Market data by [CoinGecko](https://www.coingecko.com). Company names and logos belong to their owners; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Nothing in the app is investment advice.
