# Run it locally (macOS)

## 1. Make sure Node.js is installed (need v20+)

Open **Terminal** (Cmd-Space → type "Terminal" → Enter) and run:

```bash
node --version
```

- If it prints `v20.x` or higher → you're good, skip to step 2.
- If it says "command not found" or a version below 20 → install the **LTS** build from
  <https://nodejs.org> (download, open the `.pkg`, click through), then reopen Terminal and check again.

## 2. Open Terminal in the project folder

The easiest way (no typing paths):

1. In Finder, locate the `filecoin-ens-app` folder. (From the file card I shared, you can
   right-click → **Reveal in Finder**, then go up one level to the folder.)
2. In Terminal, type `cd ` (with a trailing space), then **drag the `filecoin-ens-app`
   folder onto the Terminal window** — it fills in the path. Press Enter.

You should now be "inside" the folder. Confirm with:

```bash
ls
```

You should see `package.json`, `app`, `lib`, `scripts`, etc.

## 3. Install dependencies (one time, ~1–3 min)

```bash
npm install
```

If it errors with `ERESOLVE`, retry once with:

```bash
npm install --legacy-peer-deps
```

## 4. (Optional) Offline sanity check — no wallet needed

```bash
npm run verify
```

Four `✓` lines = the core logic is sound.

## 5. Start the app

```bash
npm run dev
```

Wait for `✓ Ready` / `Local: http://localhost:3000`, then open
**http://localhost:3000** in your browser. To stop the server later: press `Ctrl-C` in Terminal.

You'll see the redesigned **connect screen** right away — that confirms it's running.

## 6. To actually use it (optional)

Clicking past "Connect" needs the **MetaMask** browser extension:

1. Install MetaMask (<https://metamask.io>).
2. Add the **Filecoin Calibration** and **Ethereum Sepolia** networks.
3. Get test funds + a Sepolia ENS name — see `E2E-CHECKLIST.md`.

## If something breaks on first boot

This scaffold has never been run, so a dependency or config hiccup is possible. Copy the
**full error text** from Terminal and send it over — most first-boot issues are a one-line fix.

Common ones:
- **Port 3000 in use** → run `npm run dev -- -p 3001` and open `http://localhost:3001`.
- **Font fetch fails** (`next/font`) → needs internet on first build; check your connection and retry.
