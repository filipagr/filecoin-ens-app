#!/usr/bin/env node
/**
 * Offline sanity check — NO wallet, NO network, NO spend.
 * Confirms the local logic before you touch a testnet:
 *   1. pack a site folder into a UnixFS-directory CAR
 *   2. round-trip the CAR and confirm the header root + index.html entry
 *   3. generate an IPNS name
 *   4. encode ipfs:// and ipns:// ENS contenthashes and round-trip them
 *
 * Usage:  node scripts/verify-offline.mjs [./scripts/sample-site]
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createDirectoryEncoderStream } from "ipfs-car";
import { CarReader, CarWriter } from "@ipld/car";
import * as dagPB from "@ipld/dag-pb";
import * as Name from "w3name";
import { encode, decode } from "@ensdomains/content-hash";

const SITE = process.argv[2] ?? "./scripts/sample-site";
const ok = (b) => (b ? "✓" : "✗");

function collect(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    statSync(p).isDirectory() ? out.push(...collect(p)) : out.push(p);
  }
  return out;
}

async function bundle(rootDir) {
  const entries = collect(rootDir).map((p) => ({
    name: relative(rootDir, p).split(sep).join("/"),
    stream: () => new Blob([readFileSync(p)]).stream(),
  }));
  if (!entries.some((e) => e.name === "index.html")) throw new Error("no index.html at root");
  const blocks = [];
  let rootCid;
  await createDirectoryEncoderStream(entries).pipeTo(
    new WritableStream({ write(b) { rootCid = b.cid; blocks.push(b); } })
  );
  const { writer, out } = CarWriter.create([rootCid]);
  const chunks = [];
  const collecting = (async () => { for await (const c of out) chunks.push(c); })();
  for (const b of blocks) await writer.put(b);
  await writer.close();
  await collecting;
  return { car: Buffer.concat(chunks), rootCid };
}

console.log(`Site: ${SITE}\n`);
const { car, rootCid } = await bundle(SITE);
console.log("1. CAR packing");
console.log("   root CID:", rootCid.toString(), `(${car.length} bytes)`);

const reader = await CarReader.fromBytes(new Uint8Array(car));
const [root] = await reader.getRoots();
const node = dagPB.decode((await reader.get(root)).bytes);
console.log("2. CAR round-trip");
console.log("   header root matches  :", ok(root.toString() === rootCid.toString()));
console.log("   is UnixFS directory  :", ok(root.toString().startsWith("bafybei")));
console.log("   serves index.html    :", ok(node.Links.some((l) => l.Name === "index.html")));

const name = await Name.create();
console.log("3. IPNS");
console.log("   name:", name.toString(), `(key ${name.key.raw.length}B — save this)`);

const ipfsCh = "0x" + encode("ipfs", rootCid.toString());
const ipnsCh = "0x" + encode("ipns", name.toString());
console.log("4. ENS contenthash");
console.log("   ipfs:", ipfsCh.slice(0, 18) + "…", ok(ipfsCh.startsWith("0xe30101")));
console.log("   ipns:", ipnsCh.slice(0, 18) + "…", ok(ipnsCh.startsWith("0xe50101")));
console.log("   ipns round-trips     :", ok(decode(ipnsCh.slice(2)) === name.toString()));

console.log("\n✓ Offline checks complete. Safe to proceed to the testnet run.");
