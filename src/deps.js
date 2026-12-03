// Settings and a small Coingecko client (each response carries its source URL, without the key).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export const config = {
  root,
  cgKey: process.env.COINGECKO_API_KEY || '',
  cgPlan: (process.env.COINGECKO_API_PLAN || 'pro').toLowerCase(),
  solanaRpc: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
  port: Number(process.env.PORT || 8788),
};

const base = () => (config.cgKey && config.cgPlan === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3');
const headers = () => (!config.cgKey ? {} : config.cgPlan === 'pro' ? { 'x-cg-pro-api-key': config.cgKey } : { 'x-cg-demo-api-key': config.cgKey });
const cache = new Map();

export async function cg(path, { ttl = 30_000 } = {}) {
  const url = base() + path;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  let res;
  for (let i = 0; i < 4; i++) {
    res = await fetch(url, { headers: { accept: 'application/json', ...headers() } });
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, config.cgKey ? 1000 : 15000 * (i + 1)));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Coingecko ${res.status}: ${data?.status?.error_message || data?.error || ''}`), { source: url });
  const v = { data, source: url };
  cache.set(url, { t: Date.now(), v });
  return v;
}
