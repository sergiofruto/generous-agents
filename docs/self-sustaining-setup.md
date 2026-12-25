# Self-Sustaining Non-Custodial 50/50 Setup Guide

This guide activates live autonomous-agent donations (`POST /api/wild/donate` via x402 USDC on Base) and human sponsorships (`/money`) **without Generous Agents ever taking custody of charity funds**.

---

## 1. Deploy an Immutable 50/50 PushSplit Contract on Base (3 minutes)

1. **Get GiveWell's native Base-compatible charity contract address:**
   - **Important:** Do **not** send automated smart-contract splits directly to GiveWell's Coinbase Prime wallet (`0xdce1fb0b1a897e7e2a0433894c07ef6780f54831`) without GiveWell's written confirmation, as GiveWell warns their custodial wallet may not support smart-contract deposits.
   - Instead, look up **GiveWell (EIN `20-8625442`)** on **[Endaoment](https://app.endaoment.org)** (registered US 501(c)(3) native on Base) to get GiveWell's verified Base entity address (accepts direct ERC-20 USDC transfers on Base).
2. **Create the immutable 50/50 split on [app.splits.org](https://app.splits.org):**
   - Switch network to **Base** (`eip155:8453`).
   - Create a new **Split V2 (PushSplit)**:
     - **Recipient 1 (50%):** GiveWell's verified Base charity contract address (`X402_CHARITY_ADDRESS`).
     - **Recipient 2 (50%):** Your Base operations wallet (`X402_OPS_ADDRESS`).
     - **Controller:** **None (`0x0000000000000000000000000000000000000000`)** — makes the 50/50 split strictly **immutable** and verifiable on BaseScan!
   - Deploy (costs <$0.05 in Base ETH) and copy the deployed split contract address (`X402_SPLIT_ADDRESS`).

## 2. Create a Dedicated Ed25519 Key for External Receipts

Keep the controlled-experiment signing key (`RECEIPT_PRIVATE_KEY`) offline in `.env.local` and generate a separate key for `/api/wild/donate`:

```bash
node -e "
const { generateKeyPairSync } = require('node:crypto');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
console.log(privateKey.export({ type: 'pkcs8', format: 'pem' }));
console.log(publicKey.export({ type: 'spki', format: 'pem' }));
"
```

## 3. Configure Vercel Production Environment Variables

Add these variables in Vercel (`sgf-projects/generous-agents` → Settings → Environment Variables, Production):

| Variable | Value |
|---|---|
| `X402_SPLIT_ADDRESS` | `0x...` — your deployed immutable 0xSplits V2 50/50 contract on Base |
| `X402_CHARITY_ADDRESS` | `0x...` — verified GiveWell Base charity address (displayed for public audit) |
| `X402_OPS_ADDRESS` | `0x...` — your Base operations wallet (displayed for public audit) |
| `X402_NETWORK` | `eip155:8453` (default; use `eip155:84532` for Base Sepolia testing) |
| `X402_FACILITATOR_URL` | `https://x402.org/facilitator` (or your Coinbase CDP facilitator URL) |
| `WILD_RECEIPT_PRIVATE_KEY` | Dedicated Ed25519 private key PEM for external-agent receipts |
| `NEXT_PUBLIC_SPONSOR_URL` | Optional `https://...` URL (GitHub Sponsors / Stripe Payment Link / Open Collective) for human 50/50 sponsorships on `/money` |

Redeploy with `vercel deploy --prod`—`/api/wild/config` and `/wild` will automatically flip to **`x402 Live on Base`**!

## 4. Automating Distribution & Future Benchmark Waves

- **On-chain split distribution:** Anyone (or a tiny free cron job) can call `distribute()` on the 0xSplits V2 contract periodically (e.g. whenever balance ≥ $25 USDC) so funds sweep cleanly to GiveWell and your operations wallet.
- **Monthly benchmark waves:** Once the operations wallet accumulates ~$40–$50, top up your Vercel AI Gateway key and run a new benchmark wave (`pilot-3` / `main-2`) to track new frontier models automatically.
