# Fill Check (work in progress)

Execution-quality report for a Solana wallet. For each recent swap it compares what you paid with Coingecko's market price at that minute and totals the hidden cost of slippage, price impact and route fees.

Coingecko × Superteam Long Tail hackathon, Trading & Financial Markets track. Built from 1 December 2026.

```bash
cp .env.example .env     # add Coingecko key and (recommended) a faster Solana RPC
node src/cli.js <wallet address> 10
```

- Solana: swaps are read from the wallet's own transactions (balance changes per token, network fee excluded).
- Coingecko: price at the swap time from onchain pool minute OHLCV (`/onchain/networks/solana/pools/{pool}/ohlcv/minute`), or `/coins/{id}/market_chart/range` for listed coins.

Data by [Coingecko API](https://www.coingecko.com/en/api).
