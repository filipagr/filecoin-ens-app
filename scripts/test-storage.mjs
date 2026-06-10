#!/usr/bin/env node
/**
 * Headless test for the STORAGE half (Filecoin Calibration) — no browser needed.
 *
 * It packs a local folder into a UnixFS CAR, then:
 *   - default (read-only): prints the IPFS root CID, your balances, and the
 *     estimated storage cost. Signs NOTHING, spends NOTHING.
 *   - with --execute: funds storage + uploads, after an explicit y/N confirm
 *     for the payment. Then verifies the file is retrievable from an IPFS gateway.
 *
 * SECURITY
 *   - Use a DEDICATED test wallet. Never your main wallet.
 *   - The key is read from the PRIVATE_KEY env var and is NEVER printed/logged.
 *   - Calibration testnet only. Get test funds from the faucets in E2E-CHECKLIST.md.
 *
 * Usage:
 *   PRIVATE_KEY=0x... node scripts/test-storage.mjs                 # read-only
 *   PRIVATE_KEY=0x... node scripts/test-storage.mjs ./scripts/sample-site
 *   PRIVATE_KEY=0x... node scripts/test-storage.mjs ./my-site --execute
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { Synapse, METADATA_KEYS } from "@filoz/synapse-sdk";
import { http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createDirectoryEncoderStream } from "ipfs-car";
import { CarWriter } from "@ipld/car";

const CALIBRATION = {
  id: 314159,
  name: "Filecoin Calibration",
  nativeCurrency: { name: "tFIL", symbol: "tFIL", decimals: 18 },
  rpcUrls: { default: { http: ["https://api.calibration.node.glif.io/rpc/v1"] } },
  testnet: true,
};
const GATEWAY = "https://dweb.link/ipfs/"; // public IPFS gateway for verification

function die(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

// ---- collect files from a directory (preserving relative paths) ------------
function collect(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...collect(p));
    else out.push(p);
  }
  return out;
}

// ---- pack to CAR, return { car, rootCid, totalBytes } (Node-compatible) ----
async function bundle(rootDir) {
  const paths = collect(rootDir);
  if (paths.length === 0) die(`No files found in ${rootDir}`);
  const totalBytes = paths.reduce((n, p) => n + statSync(p).size, 0);

  // Always wrap in a UnixFS directory so index.html serves at "/".
  const entries = paths.map((p) => ({
    name: relative(rootDir, p).split(sep).join("/"),
    stream: () => new Blob([readFileSync(p)]).stream(),
  }));
  if (!entries.some((e) => e.name === "index.html")) {
    die("No index.html at the site root — the gateway needs one to serve the site.");
  }
  const blockStream = createDirectoryEncoderStream(entries);

  // Collect blocks; the last is the root. Write the CAR with the known root.
  const blocks = [];
  let rootCid;
  await blockStream.pipeTo(new WritableStream({ write(b) { rootCid = b.cid; blocks.push(b); } }));

  const { writer, out } = CarWriter.create([rootCid]);
  const chunks = [];
  const collecting = (async () => { for await (const c of out) chunks.push(c); })();
  for (const b of blocks) await writer.put(b);
  await writer.close();
  await collecting;

  return { car: new Uint8Array(Buffer.concat(chunks)), rootCid: rootCid.toString(), totalBytes };
}

async function confirm(question) {
  const rl = createInterface({ input: stdin, output: stdout });
  const ans = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  rl.close();
  return ans === "y" || ans === "yes";
}

async function main() {
  const args = process.argv.slice(2);
  const execute = args.includes("--execute");
  const siteDir = args.find((a) => !a.startsWith("--")) ?? "./scripts/sample-site";

  const pk = process.env.PRIVATE_KEY;
  if (!pk || !pk.startsWith("0x")) die("Set PRIVATE_KEY (0x…) for a DEDICATED test wallet.");
  const account = privateKeyToAccount(pk);
  console.log(`Wallet: ${account.address}`); // address only — never the key

  console.log(`\nPacking ${siteDir} into a UnixFS CAR…`);
  const { car, rootCid, totalBytes } = await bundle(siteDir);
  console.log(`  IPFS root CID : ${rootCid}`);
  console.log(`  CAR size      : ${car.length} bytes (site ${totalBytes} bytes)`);

  const synapse = await Synapse.create({
    account,
    transport: http(CALIBRATION.rpcUrls.default.http[0]),
    chain: CALIBRATION,
    withCDN: true,
    source: "filecoin-ens-app-test",
  });

  console.log("\nBalances:");
  try {
    const bal = await synapse.payments.balance();
    console.log("  ", bal);
  } catch (e) { console.log("   (balance read failed:", e.message, ")"); }

  console.log("\nEstimated storage cost:");
  try {
    const costs = await synapse.storage.getUploadCosts({ dataSize: BigInt(car.length) });
    console.log("  ", costs);
  } catch (e) { console.log("   (cost estimate failed:", e.message, ")"); }

  if (!execute) {
    console.log("\nRead-only run complete. Re-run with --execute to fund + upload.");
    return;
  }

  // ---- WRITE PATH: explicit per-operation confirmation before spending ----
  console.log("\n⚠️  --execute will deposit USDFC and store data on Calibration (testnet funds).");
  if (!(await confirm("Proceed with funding + upload?"))) die("Aborted by user.");

  console.log("\nFunding storage (deposit + service approval)…");
  const { transaction } = await synapse.storage.prepare({
    dataSize: BigInt(car.length),
    extraRunwayEpochs: 30n * 2880n, // ~30 extra days of runway
  });
  if (transaction) {
    const { hash } = await transaction.execute({ onHash: (h) => console.log("  funding tx:", h) });
    console.log("  funding confirmed:", hash);
  } else {
    console.log("  already funded — no deposit needed.");
  }

  console.log("\nUploading CAR…");
  const result = await synapse.storage.upload(car, {
    metadata: {
      [METADATA_KEYS.WITH_IPFS_INDEXING]: "",
      [METADATA_KEYS.IPFS_ROOT_CID]: rootCid,
    },
    callbacks: { onStored: () => console.log("  stored; provider indexing for IPFS…") },
  });
  console.log("  PieceCID     :", result.pieceCid.toString());
  console.log("  retrievalUrl :", result.copies?.[0]?.retrievalUrl ?? "(none)");

  console.log(`\nVerifying IPFS retrieval at ${GATEWAY}${rootCid} …`);
  console.log("  (IPNI indexing can take a little while; retry if it 404s at first.)");
  try {
    const res = await fetch(`${GATEWAY}${rootCid}`, { redirect: "follow" });
    console.log(`  gateway responded ${res.status} ${res.ok ? "✓" : "(not ready yet)"}`);
  } catch (e) { console.log("  gateway fetch failed:", e.message); }

  console.log(`\n✓ Done. Put this in your ENS contenthash:  ipfs://${rootCid}`);
}

main().catch((e) => die(e.stack || e.message));
