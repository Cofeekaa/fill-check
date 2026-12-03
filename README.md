# 🧾 Fill Check

**What did your Solana swaps really cost?**
Fill Check reads a wallet's recent swaps from Solana and compares each fill with Coingecko's market price at that minute. It totals the hidden cost of slippage, price impact and fees inside the route, and links every number to its data.

Built for the Coingecko × Superteam **Long Tail** hackathon, Trading & Financial Markets track. Built from 1 December 2026.

**Live demo: https://fill-check.onrender.com** (free instance: the first load after a quiet period takes up to a minute)

![Report](docs/screenshots/report.png)

## The problem

Traders see the network fee, but not what the fill cost them against the market. On long-tail tokens that hidden cost is often several percent per trade, far more than the fee. Wallets and explorers don't show it. Fill Check does, swap by swap, with the market price it used.

## How it works

1. Reads the wallet's recent transactions from Solana RPC.
2. Finds swaps from the wallet's own balance changes: one token out, one token in. Native SOL and wrapped SOL count as SOL; the network fee is taken out.
3. Prices both sides at the swap's block time with Coingecko:
   - listed coins: Coingecko's aggregated market chart when it has a point within 10 minutes of the swap (5-minute data for the last day);
   - otherwise, and for long-tail tokens (needs a key): minute OHLCV of the token's deepest Solana pool.
4. Hidden cost = USD value sold − USD value received. Positive means the fill was worse than market.
5. Totals volume, hidden cost and its share of volume, and lists the worst fills.

## Setup

Requires Node.js 20 or newer. No npm packages needed.

```bash
git clone <this repo> && cd fill-check
cp .env.example .env     # add your Coingecko API key; a faster Solana RPC URL is recommended
node web/server.js       # open http://localhost:8788, paste a wallet or connect Phantom
node src/cli.js <wallet address> 10          # same report in the terminal
node src/cli.js <wallet address> 10 --json   # raw data
```

The public Solana RPC limits `getTransaction` heavily. For more than a few swaps, use a free RPC endpoint from Helius or QuickNode in `SOLANA_RPC_URL`.

## How Coingecko API is used

- `/onchain/networks/solana/tokens/{address}/pools`: finds the token's deepest pool.
- `/onchain/networks/solana/pools/{pool}/ohlcv/minute`: market price at the minute of the swap (close of the nearest candle).
- `/onchain/networks/solana/tokens/{address}`: symbol of long-tail tokens.
- `/coins/solana/contract/{address}` and `/coins/{id}/market_chart/range`: aggregated price of listed coins.

Each row links the exact Coingecko requests behind its numbers. Data is shown with "Data by Coingecko API" attribution.

## How Solana is used

- Reads the wallet's transaction history and parsed balance changes from Solana RPC (`getSignaturesForAddress`, `getTransaction`).
- Connects a Phantom wallet to fill in the address.
- Every row links to the transaction on Solscan.

## Limits

- Multi-hop swaps through the wallet's own intermediate tokens and swaps that also move other tokens (for example claiming rewards in the same transaction) are skipped, not guessed.
- Prices are candle closes, so very fast markets can add noise of a fraction of a percent.

Data by [Coingecko API](https://www.coingecko.com/en/api).
