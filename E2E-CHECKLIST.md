# End-to-end test checklist (Calibration + Sepolia)

Test the two halves separately, then together. The **storage half** can be tested headlessly with `scripts/test-storage.mjs`; the **ENS half** is a browser flow.

> Use a **dedicated test wallet**, never your main one. Everything here is testnet.

---

## 0 · Prerequisites

- [ ] Node ≥ 20 and `pnpm install` (or `npm install`) done in the project.
- [ ] A throwaway wallet (private key for the script; same address imported into MetaMask for the browser flow).
- [ ] **tFIL** (gas on Filecoin): https://faucet.calibnet.chainsafe-fil.io — paste your `0x…` address, ~5 tFIL / 12h.
- [ ] **USDFC** (storage payment): https://forest-explorer.chainsafe.dev/faucet/calibnet_usdfc — or mint against tFIL collateral at the USDFC testnet app.
- [ ] **Sepolia ETH** (gas for ENS): any Sepolia faucet (Alchemy / Infura / pk910 PoW faucet).
- [ ] A **Sepolia ENS name** you control: register one at https://app.ens.domains while MetaMask is on the Sepolia network, and make sure it has the **Public Resolver** set.

---

## 1 · Offline sanity check (no wallet, no spend)

```bash
npm run verify
```

- [ ] All four sections print `✓` (CAR packs as a directory with index.html, contenthashes encode as `0xe301…`/`0xe501…` and round-trip). If anything is `✗`, stop and fix before spending testnet funds.

## 2 · Storage half (headless, automated)

Read-only first — signs nothing, spends nothing:

```bash
PRIVATE_KEY=0xYOUR_TEST_KEY node scripts/test-storage.mjs ./scripts/sample-site
```

- [ ] Prints your wallet **address** (and never the key).
- [ ] Prints an **IPFS root CID** (`bafybei…`) and the CAR size.
- [ ] Prints non-zero **balances** and a sane **cost estimate**. If balances are zero, fund USDFC (step 0) and retry.

Then the write path (prompts for an explicit y/N before spending):

```bash
PRIVATE_KEY=0xYOUR_TEST_KEY node scripts/test-storage.mjs ./scripts/sample-site --execute
```

- [ ] Funding tx hash printed and confirmed.
- [ ] Upload returns a **PieceCID** and a **retrievalUrl**.
- [ ] Gateway check at `https://dweb.link/ipfs/<rootCid>` eventually returns **200** and serves the sample page. (IPNI indexing can lag — retry the URL in a browser after a minute.)

✅ If the page loads at the gateway by its root CID, the Filecoin→IPFS bridge works. Copy `ipfs://<rootCid>` for the ENS step.

---

## 3 · ENS half (browser)

```bash
pnpm dev   # http://localhost:3000
```

- [ ] Connect the test wallet.
- [ ] Step 1: choose `scripts/sample-site/index.html` (or select the folder).
- [ ] Step 2 "Pay & store": wallet prompts to switch to **Calibration**, then to confirm the funding tx and the upload. UI shows the IPFS root CID + PieceCID.
- [ ] Step 3 "Create IPNS name & publish": a `.ipns.key` file downloads — **save it**. UI shows `ipns://k51q…`.
- [ ] Confirm the IPNS name resolves: open `https://dweb.link/ipns/<k51q…>` — the sample page loads. (May lag a minute while the record propagates.)
- [ ] Step 4: enter `yourname.eth`, click "Set ENS → IPNS": wallet prompts to switch to **Sepolia**, then to confirm `setContenthash`. Tx hash shown.

### Redeploy (the payoff)

- [ ] Edit `index.html`, reload the app, **load the saved `.ipns.key`** in step 1.
- [ ] "Pay & store" the new version, then "Republish to my IPNS name". **No ENS step.**
- [ ] After propagation, `https://<yourname>.eth.limo` shows the new content — ENS unchanged.

---

## 4 · Verify resolution

- [ ] On Sepolia, the ENS app shows your name's **content hash** = `ipns://k51q…`.
- [ ] Open `https://<yourname>.eth.limo` — the sample page loads.
      (eth.limo serves Sepolia names too. To isolate a problem: resolve the IPNS name at `https://dweb.link/ipns/<k51q…>`; if that works but eth.limo doesn't, it's an ENS/resolver issue, not IPNS.)

---

## Troubleshooting

- **Gateway 404 on the root CID** → IPNI indexing not finished, or the provider chosen lacks IPFS indexing. Wait and retry; if persistent, pin `providerIds` to an `ipniIpfs`-capable provider in `lib/synapse.ts`.
- **"insufficient funds" / approval errors** → top up USDFC; the funding step both deposits and approves the service operator.
- **`setContenthash` reverts** → the connected wallet isn't the name's controller, or no resolver is set. Set the Public Resolver in the ENS app first.
- **IPNS name 404s on the gateway** → record still propagating (retry), or you didn't load the right key. Records also expire — republish periodically / on each redeploy to keep it alive.
- **Redeploy shows old content** → confirm you loaded the saved `.ipns.key` (not created a new name) and clicked "Republish"; then allow propagation. Gateways also cache — try a fresh gateway URL.
- **Lost the IPNS key** → you can't update that name. Create a new one and set ENS to the new `ipns://…` (one more on-chain tx).
- **CAR doesn't resolve as a site** → confirm `index.html` is at the CAR root (the bundler strips the top folder); test the CAR on a gateway before wiring ENS/IPNS.
