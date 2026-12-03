// Execution-quality report: for a wallet's recent Solana swaps, compare each
// fill with Coingecko's market price at that moment and total the hidden cost.
import { config, cg } from './deps.js';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(method, params, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(config.solanaRpc, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (res.status === 429) { await sleep(1500 * (i + 1)); continue; }
    const j = await res.json();
    if (j.error) {
      if (i < tries - 1 && /rate|too many/i.test(j.error.message)) { await sleep(1500 * (i + 1)); continue; }
      throw new Error(`Solana RPC ${method}: ${j.error.message}`);
    }
    return j.result;
  }
  throw new Error(`Solana RPC ${method}: rate limited`);
}

/**
 * Turns one parsed transaction into a swap (what the wallet gave and got),
 * from the wallet's own balance changes. Returns null for non-swaps.
 */
export function extractSwap(tx, wallet) {
  if (!tx || tx.meta?.err) return null;
  const m = tx.meta;
  const delta = new Map(); // mint -> { amount change (ui), decimals }
  const add = (mint, ui, dec) => {
    const d = delta.get(mint) || { amount: 0, decimals: dec };
    d.amount += ui; delta.set(mint, d);
  };
  for (const b of m.preTokenBalances || []) if (b.owner === wallet) add(b.mint, -Number(b.uiTokenAmount.uiAmountString || 0), b.uiTokenAmount.decimals);
  for (const b of m.postTokenBalances || []) if (b.owner === wallet) add(b.mint, Number(b.uiTokenAmount.uiAmountString || 0), b.uiTokenAmount.decimals);

  // Native SOL change of the wallet, excluding the network fee if the wallet paid it.
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey));
  const wi = keys.indexOf(wallet);
  if (wi >= 0) {
    let lamports = m.postBalances[wi] - m.preBalances[wi];
    if (wi === 0) lamports += m.fee;
    const sol = lamports / 1e9;
    // Ignore dust (rent for token accounts, priority tips) below 0.001 SOL.
    if (Math.abs(sol) > 0.001) add(SOL_MINT, sol, 9);
  }

  const moved = [...delta.entries()].filter(([, d]) => Math.abs(d.amount) > 1e-12);
  // Merge wSOL + native SOL legs (same mint key already).
  const out = moved.filter(([, d]) => d.amount < 0);
  const inn = moved.filter(([, d]) => d.amount > 0);
  if (out.length !== 1 || inn.length !== 1) return null;

  const programs = (tx.transaction.message.instructions || []).map((i) => i.programId).filter(Boolean);
  return {
    signature: tx.transaction.signatures[0],
    time: tx.blockTime,
    sold: { mint: out[0][0], amount: -out[0][1].amount },
    bought: { mint: inn[0][0], amount: inn[0][1].amount },
    feeSol: m.fee / 1e9,
    programs,
  };
}

const idCache = new Map();
async function coinId(mint) {
  if (idCache.has(mint)) return idCache.get(mint);
  try {
    const r = await cg(`/coins/solana/contract/${mint}`, { ttl: 86_400_000 });
    idCache.set(mint, { id: r.data.id, symbol: r.data.symbol?.toUpperCase(), source: r.source });
  } catch { idCache.set(mint, null); }
  if (!idCache.get(mint) && config.cgKey) {
    // Long-tail tokens are not listed coins: take the symbol from onchain data.
    try {
      const r = await cg(`/onchain/networks/solana/tokens/${mint}`, { ttl: 86_400_000 });
      const a = r.data?.data?.attributes;
      if (a) idCache.set(mint, { id: null, symbol: a.symbol, source: r.source });
    } catch { /* keep null */ }
  }
  const c = idCache.get(mint);
  if (c && mint === SOL_MINT) c.symbol = 'SOL';
  return c;
}

/**
 * Coingecko USD price closest to a unix time.
 * Listed coins (SOL, USDC, JUP...): aggregated market chart across all venues.
 * Long-tail tokens that are not listed: minute OHLCV of the token's deepest Solana pool.
 */
async function priceAt(mint, unix) {
  const c = await coinId(mint);
  // Aggregated chart: 5-minute points for the last day, hourly before that. A point
  // more than 10 minutes from the swap is too coarse to measure slippage, so with a
  // key the pool's minute candle is preferred and the chart point is only a fallback.
  let chart = null;
  if (c?.id) {
    try {
      const r = await cg(`/coins/${c.id}/market_chart/range?vs_currency=usd&from=${unix - 3600}&to=${unix + 3600}`, { ttl: 3_600_000 });
      const pts = r.data?.prices || [];
      if (pts.length) {
        const best = pts.reduce((a, b) => (Math.abs(b[0] / 1000 - unix) < Math.abs(a[0] / 1000 - unix) ? b : a));
        chart = { usd: best[1], at: Math.round(best[0] / 1000), source: r.source, kind: 'aggregated market chart' };
        if (Math.abs(chart.at - unix) <= 600) return chart;
      }
    } catch { /* fall back below */ }
  }
  if (!config.cgKey) return chart;
  try {
    const pools = await cg(`/onchain/networks/solana/tokens/${mint}/pools?page=1`, { ttl: 600_000 });
    const pool = (pools.data?.data || []).sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))[0];
    if (!pool) return chart;
    const baseIsToken = pool.relationships?.base_token?.data?.id === `solana_${mint}`;
    const r = await cg(`/onchain/networks/solana/pools/${pool.attributes.address}/ohlcv/minute?aggregate=1&before_timestamp=${unix + 60}&limit=3&currency=usd&token=${baseIsToken ? 'base' : 'quote'}`, { ttl: 3_600_000 });
    const list = r.data?.data?.attributes?.ohlcv_list || [];
    if (!list.length) return chart;
    const best = list.reduce((a, b) => (Math.abs(b[0] - unix) < Math.abs(a[0] - unix) ? b : a));
    return { usd: Number(best[4]), at: best[0], source: r.source, kind: 'pool minute close' };
  } catch {
    return chart;
  }
}

export async function buildReport(wallet, { limit = 25, onProgress = () => {} } = {}) {
  const sigs = await rpc('getSignaturesForAddress', [wallet, { limit: Math.min(limit * 3, 100) }]);
  const swaps = [];
  for (const s of sigs) {
    if (swaps.length >= limit) break;
    if (s.err) continue;
    const tx = await rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]);
    const sw = extractSwap(tx, wallet);
    if (sw) swaps.push(sw);
    onProgress(`scanned ${s.signature.slice(0, 8)}… swaps found: ${swaps.length}`);
    await sleep(1200);
  }

  const rows = [];
  for (const sw of swaps) {
    const [ps, pb] = [await priceAt(sw.sold.mint, sw.time), await priceAt(sw.bought.mint, sw.time)];
    const soldInfo = await coinId(sw.sold.mint);
    const boughtInfo = await coinId(sw.bought.mint);
    const row = {
      ...sw,
      soldSymbol: soldInfo?.symbol || sw.sold.mint.slice(0, 4) + '…',
      boughtSymbol: boughtInfo?.symbol || sw.bought.mint.slice(0, 4) + '…',
      priced: Boolean(ps && pb),
    };
    if (row.priced) {
      row.soldUsd = sw.sold.amount * ps.usd;
      row.boughtUsd = sw.bought.amount * pb.usd;
      row.costUsd = row.soldUsd - row.boughtUsd; // positive = paid above market
      row.costPct = (row.costUsd / row.soldUsd) * 100;
      row.marketPriceBought = pb.usd;
      row.fillPriceBought = row.soldUsd / sw.bought.amount;
      row.priceKind = pb.kind;
      row.sources = [ps.source, pb.source, `https://solscan.io/tx/${sw.signature}`];
    } else {
      row.sources = [`https://solscan.io/tx/${sw.signature}`];
    }
    rows.push(row);
    onProgress(`priced ${rows.length}/${swaps.length}`);
  }

  const priced = rows.filter((r) => r.priced);
  const volume = priced.reduce((a, r) => a + r.soldUsd, 0);
  const cost = priced.reduce((a, r) => a + r.costUsd, 0);
  const worst = [...priced].sort((a, b) => b.costPct - a.costPct).slice(0, 3);
  return {
    wallet,
    generatedAt: new Date().toISOString(),
    swaps: rows,
    summary: {
      swapsFound: rows.length,
      swapsPriced: priced.length,
      volumeUsd: volume,
      hiddenCostUsd: cost,
      hiddenCostPct: volume ? (cost / volume) * 100 : null,
      networkFeesSol: rows.reduce((a, r) => a + r.feeSol, 0),
      worst: worst.map((r) => ({ signature: r.signature, costPct: r.costPct, costUsd: r.costUsd })),
    },
    method: 'Hidden cost = USD value sold − USD value received, both at Coingecko market price at the swap time. Positive means you paid above market (slippage, price impact, fees inside the route).',
    attribution: 'Data by Coingecko API',
  };
}
