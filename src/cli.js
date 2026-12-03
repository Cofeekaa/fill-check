#!/usr/bin/env node
// Usage: node src/cli.js <wallet address> [limit] [--json]
import { buildReport } from './report.js';

const [wallet, limitArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!wallet) { console.error('Usage: node src/cli.js <wallet> [limit] [--json]'); process.exit(1); }
const r = await buildReport(wallet, { limit: Number(limitArg) || 10, onProgress: (m) => process.stderr.write(m + '\n') });
if (process.argv.includes('--json')) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }
const f = (x, d = 2) => (x == null ? 'n/a' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d }));
console.log(`\nExecution-quality report for ${wallet}`);
for (const s of r.swaps) {
  const when = new Date(s.time * 1000).toISOString().replace('T', ' ').slice(0, 16);
  console.log(`${when}  ${f(s.sold.amount, 6)} ${s.soldSymbol} → ${f(s.bought.amount, 6)} ${s.boughtSymbol}  ` +
    (s.priced ? `cost $${f(s.costUsd)} (${f(s.costPct, 3)}%)` : 'not priced'));
}
const S = r.summary;
console.log(`\nSwaps: ${S.swapsFound} (priced ${S.swapsPriced}). Volume $${f(S.volumeUsd)}. Hidden cost $${f(S.hiddenCostUsd)} = ${f(S.hiddenCostPct, 3)}%. Network fees ${f(S.networkFeesSol, 6)} SOL.`);
console.log(r.method + '\n' + r.attribution);
