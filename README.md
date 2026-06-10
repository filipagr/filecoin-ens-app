# Static site → Filecoin Onchain Cloud + ENS (user-pays)

A starter web app: a user uploads a static site, pays to store it on **Filecoin Onchain Cloud** with their **own wallet** (USDFC), and points their **ENS** name at it via a stable **IPNS** name. Visitors load it at `name.eth.limo`. Redeploys update the IPNS pointer — no new ENS transaction per update.

Network targets for v1: **Filecoin Calibration** (storage/USDFC) + **Ethereum Sepolia** (ENS).

## Why two networks, one wallet

USDFC and Filecoin storage live on the Filecoin network; ENS lives on Ethereum. The user's single wallet signs on both — it switches to Calibration to pay/store, then to Sepolia to set the ENS `contenthash`. The app holds no keys.

## The CID bridge (the key idea)

Filecoin addresses data by **PieceCID** (`bafkzci…`), but ENS/browsers resolve **IPFS UnixFS CIDs** (`bafybei…`). These are different CIDs and `upload()` only returns the PieceCID. So the IPFS root CID is produced **client-side** when we pack the site:

1. `lib/site-bundle.ts` packs the site into a **UnixFS CAR** — that step yields the `bafybei…` root CID.
2. `lib/synapse.ts` uploads the CAR with IPFS-indexing metadata (`withIPFSIndexing` + `ipfsRootCID`), so an IPNI-capable provider serves the content over IPFS gateways by that root CID.

Filecoin provides durable, PDP-verifiable persistence; the IPFS index makes it gateway-resolvable.

## Mutable sites: ENS → IPNS → CID

A raw CID changes on every edit, so pointing ENS straight at a CID means a new on-chain `setContenthash` (and gas) per update. Instead we put a stable **IPNS** name in ENS once:

- `lib/ipns.ts` (via `w3name`) creates an IPNS name and publishes a signed record `ipns://<name> → /ipfs/<cid>`. w3name publishes to its service **and the IPFS DHT**, so DHT gateways like eth.limo resolve it.
- ENS `contenthash` is set to `ipns://<name>` **one time** (`lib/ens.ts` encodes the `ipns-ns` codec).
- **Redeploy** = re-store on Filecoin (new CID) → republish the IPNS record to the new CID. ENS is untouched.

Resolution chain: `name.eth` → ENS contenthash (`ipns://…`) → IPNS record → current `/ipfs/<cid>` → Filecoin.

**The IPNS key controls the name.** It is not a wallet key, but whoever holds it can repoint the site, and losing it means you can't update the name (you'd have to set a new IPNS name in ENS — an on-chain tx). The app downloads the key on first publish; the user must save it and re-load it for future redeploys. Never commit it.

## Payment model

Storage is **recurring** (streamed per 30s epoch, ~$2.50/TiB/month), not pay-once. The app funds ~12 months of runway up front (`MONTHS_RUNWAY` in `app/page.tsx`) so the user only revisits funding roughly yearly. FOC requires ≥30 days funded or storage lapses.

## Run it

```bash
pnpm install        # or npm install
pnpm verify         # offline sanity check (no wallet/network) — recommended first
pnpm dev
```

**First publish:** connect wallet → choose site → "Pay & store" (confirm Filecoin txs) → "Create IPNS name & publish" (saves a key file — keep it) → enter `yourname.eth` → "Set ENS → IPNS" (confirm one Sepolia tx) → open `yourname.eth.limo`.

**Redeploy:** load your saved IPNS key → "Pay & store" the new version → "Republish to my IPNS name". Done — no ENS step.

Get testnet funds: tFIL + USDFC from the Calibration faucet; a Sepolia ENS name from the ENS app on Sepolia (see `E2E-CHECKLIST.md`).

## File map

- `lib/chains.ts` — Calibration + Sepolia chain defs, USDFC address.
- `app/providers.tsx` — wagmi config, both chains, injected connector.
- `lib/synapse.ts` — **storage**: init Synapse with the user's wallet, fund (`prepare`/`execute`), `upload` with IPFS-indexing metadata.
- `lib/site-bundle.ts` — pack the file/folder into a UnixFS **CAR** and return the IPFS root CID (`bafybei…`).
- `lib/ipns.ts` — **stable pointer**: create / load an IPNS name and publish `ipns://name → /ipfs/cid` (w3name).
- `lib/ens.ts` — **naming**: encode `ipfs://`/`ipns://` → contenthash, `setContenthash`.
- `app/page.tsx` — the 4-step flow with network switching + explicit confirms.

## Verified against `@filoz/synapse-sdk` v0.42

The storage layer uses the real, current API (checked against the published type definitions):

- **Init (viem-native):** `Synapse.create({ transport: custom(provider), account, chain, withCDN, source })`. No ethers, no private key — the user's injected EIP-1193 provider is the signer.
- **Funding:** `synapse.storage.prepare({ dataSize, extraRunwayEpochs })` returns `{ costs, transaction }`; `transaction.execute()` performs the USDFC deposit + service approval in one user-signed step. (`synapse.payments` exposes `deposit` / `approveService` / `depositWithPermitAndApproveOperator` for finer control.)
- **Upload:** `synapse.storage.upload(carBytes, { metadata, callbacks })` → `UploadResult { pieceCid, copies[].retrievalUrl, … }`. IPFS indexing is requested via `METADATA_KEYS.WITH_IPFS_INDEXING` + `METADATA_KEYS.IPFS_ROOT_CID`.

### Verified offline ✓

These pieces were checked headlessly (pack → round-trip → encode) and pass:

- CAR packing wraps the site in a UnixFS **directory** (`bafybei…`) containing `index.html`, and the CAR's header root matches the packed root. Built with `@ipld/car` `CarWriter` (no fragile header patching). An `index.html` at the root is required — `bundleSite` throws otherwise.
- ENS contenthash encoding: `ipfs` → `0xe301…`, `ipns` → `0xe501…`, and the IPNS value round-trips through decode. (Note: `@ensdomains/content-hash` v3 uses codec name `"ipns"`, not the old `"ipns-ns"`.)
- IPNS name generation produces a `k51q…` name + a 64-byte key to save.

### Still confirm against live testnet

1. **USDFC address** in `lib/chains.ts` for your target network (check the FOC contract-addresses page).
2. **IPNI/IPFS provider selection** — confirm that passing the IPFS-indexing metadata reliably routes to a provider with `ipniIpfs` support (or pin `providerIds`), so the root CID is actually retrievable from IPFS gateways. (Needs a real upload — see `E2E-CHECKLIST.md`.)
3. **w3name service** is reachable and the published IPNS name resolves on a public gateway before you wire ENS.
4. **Session keys (optional UX win):** the SDK supports `sessionKey` in `Synapse.create` to avoid re-prompting on every action — consider adding for smoother repeat uploads.

## Security notes (kept deliberately strict)

- **No wallet private keys in the app.** Every chain transaction is signed by the user's wallet. Never add a wallet `PRIVATE_KEY` to the frontend.
- **The IPNS key is a secret.** It controls what the ENS name resolves to. The app downloads it once for the user to store safely; never log it, never commit it, and treat its loss/theft seriously (theft = site can be repointed; loss = no more updates without a new on-chain ENS tx).
- **Two payable/write operations** — the USDFC funding tx(s) and the one-time ENS `setContenthash` — each surface as an explicit wallet confirmation. Do not auto-sign or batch them silently. (IPNS publish/republish is off-chain and signs no wallet tx.)
- Validate uploaded file size/type before funding storage.
- Test fully on Calibration + Sepolia before mainnet. On mainnet, re-verify the USDFC address and warm-storage parameters.

## Optional: keep the foc-storage-mcp

The `@fil-b/foc-storage-mcp` wraps this same SDK. It's useful as an internal admin/ops console ("what's my balance?", "list datasets") driven by an AI client — but it uses a server `PRIVATE_KEY`, so keep it out of the user-facing, user-pays path.
