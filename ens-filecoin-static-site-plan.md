# Build Plan — Deploy a Static Site to Filecoin with an ENS Domain

A web app that lets anyone upload a static website, store it durably on Filecoin Onchain Cloud (FOC), and point their own `name.eth` at it so visitors load it through a decentralized gateway. Target network for v1: **Filecoin Calibration testnet** + **Ethereum Sepolia ENS** (test ENS).

---

## 1. The one design fact that drives everything

Filecoin Onchain Cloud addresses data by **PieceCID / CommP** (`bafkzci…`). ENS `contenthash` and browsers/gateways (eth.limo, Brave) only resolve **IPFS UnixFS CIDs** (`bafybei…`). A raw PieceCID will not render in a browser.

The Synapse SDK closes this gap: its **Filecoin Pin (IPFS add-on)** upload mode returns *both* a Filecoin PieceCID and an IPFS Root CID retrievable from standard gateways. You store the **IPFS Root CID** in ENS; Filecoin provides the durable, paid, PDP-verifiable persistence behind it.

## 2. Storage approach — recommendation

Use the **Synapse SDK directly** in your backend. The `foc-storage-mcp` is a thin MCP wrapper around this same SDK; in a web app you don't want an stdio agent process on the request path. You lose nothing by calling the SDK directly and you get a cleaner deploy. Keep the MCP as an optional internal/admin tool (e.g. "what's my storage balance?" in a console).

## 3. Architecture — three layers, three owners

**Layer 1 — Storage (server-side, app's hot wallet).**
User uploads a built static site (`index.html` + assets, or a `dist/` folder). Backend:

- `createDataset` once per site (logical container).
- `uploadFile` with CDN + IPFS-pin enabled → returns `{ pieceCid, rootCid }`.
- Pays storage in **USDFC**; uses `getBalances` / `processPayment` to keep balance funded.
- `estimateStoragePricing` to show the user a cost preview before upload.

**Layer 2 — Naming (browser-side, user's own wallet).**
The user already owns `theirname.eth`. Frontend uses viem/wagmi to call the ENS public resolver `setContenthash(node, "ipfs://<rootCid>")`. The **user signs this in their own wallet** — your app never holds their key. Show an explicit confirmation screen before the signature.

**Layer 3 — Resolution (anyone).**
Visitor opens `theirname.eth.limo` (or a contenthash-aware browser) → ENS returns the IPFS CID → gateway fetches it → Filecoin keeps it alive and provable underneath.

## 4. Component / tech stack

| Piece | Choice |
|---|---|
| Frontend | Next.js (App Router) + wagmi + viem + RainbowKit/ConnectKit |
| Wallet connect | User connects MetaMask/WalletConnect for the ENS step |
| Backend | Node service (or Next.js route handlers) using `@filoz/synapse-sdk` |
| Storage | Filecoin Onchain Cloud via Synapse SDK, Filecoin Pin (IPFS) mode |
| Payments | USDFC on Filecoin; app wallet funds the storage |
| Naming | ENS public resolver `setContenthash` |
| Gateway | eth.limo for verification; any IPFS gateway works |

## 5. End-to-end flow

1. User connects wallet, enters the ENS name they own (verify ownership via ENS registry read).
2. User uploads site files; backend zips/normalizes to a UnixFS directory.
3. Backend shows estimated USDFC cost → user confirms.
4. Backend `uploadFile` → `{ pieceCid, rootCid }`; persist mapping `ensName → {rootCid, pieceCid, datasetId}`.
5. Frontend prompts user to sign `setContenthash(node, ipfs://rootCid)` — explicit confirm.
6. App shows the live link `https://name.eth.limo` and the CIDs for verification.
7. Re-deploys repeat steps 2–5; each new version is a new CID + new contenthash tx.

## 6. Security checklist (do not skip)

- **App paying wallet:** server-side env var only, never in the client bundle or logs. Use a **dedicated low-value hot wallet**, not a personal one. Rotate if ever exposed. Store the key in a secrets manager, referenced as `YOUR_PRIVATE_KEY` in config — never commit a real value.
- **Two write operations** — USDFC storage payment, and ENS `setContenthash` — must each require **explicit user confirmation**. Never auto-sign.
- Default every other on-chain interaction to **read-only** (ownership checks, balance reads).
- **Test on Calibration + Sepolia first.** Only move to mainnet after the full flow works.
- Keep FOC balance **>30 days** funded — FOC warm storage requires 30 days paid upfront or the data lapses.
- Validate uploaded files (size caps, MIME) before paying to store them.

## 7. Known limitations / open questions

- ENS `setContenthash` is a gas-paying tx on Ethereum L1 (or an L2/offchain resolver). Budget for the user paying gas, or use ENS L2/CCIP-read resolvers to cut cost.
- IPFS gateway resolution depends on the pinned Root CID being retrievable; FOC's IPFS add-on handles this, but you may also want a backup pinning service for hot availability.
- Mutable sites: each deploy = new CID + new tx. For a stable address consider **IPNS** (point ENS at an IPNS key you update) so the ENS record doesn't change every deploy.

## 8. Suggested next steps

1. Scaffold the Next.js app + wallet connect (Sepolia) and the upload UI.
2. Wire the backend `uploadFile` against Calibration with a funded test wallet.
3. Implement the `setContenthash` signing flow and verify on `name.eth.limo`.
4. Add cost preview, balance monitoring, and re-deploy/versioning.

## Sources

- ENS — A Practical Guide to Decentralized Websites: https://ens.domains/blog/post/decentralized-websites
- Filecoin Onchain Cloud announcement: https://filecoin.io/blog/posts/introducing-filecoin-onchain-cloud-verifiable-developer-owned-infrastructure/
- Synapse SDK docs: https://docs.filecoin.cloud/developer-guides/synapse/
- Filecoin & IPFS: https://docs.filecoin.io/basics/how-storage-works/filecoin-and-ipfs
- foc-storage-mcp: https://github.com/FIL-Builders/foc-storage-mcp
