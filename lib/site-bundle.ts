"use client";

import { createDirectoryEncoderStream } from "ipfs-car";
import { CarWriter } from "@ipld/car";

/**
 * Pack the user's static site into a UnixFS CAR, returning the CAR bytes AND
 * the UnixFS root CID (bafybei… / bafkrei…). The root CID is what goes into the
 * upload metadata (so the provider indexes it for IPFS) and into the IPNS
 * record. Single file -> file/leaf root; folder -> directory root that serves
 * index.html at "/".
 *
 * We collect every block, take the LAST one as the root, then write the CAR
 * with @ipld/car CarWriter using the known root. (No placeholder-header patch:
 * the root CID length varies — raw leaf vs dag-pb dir — so an in-place splice
 * is unsafe. CarWriter writes a correct header for any root.)
 */

export type Bundle = { car: Uint8Array; rootCid: string; totalBytes: number };

export async function bundleSite(files: FileList): Promise<Bundle> {
  const fileArray = Array.from(files);
  const totalBytes = fileArray.reduce((n, f) => n + f.size, 0);

  // Always wrap in a UnixFS *directory* (even a single file) so the root is a
  // directory CID and the gateway serves index.html at "/" instead of
  // downloading a bare file. Requires an index.html at the root.
  const entries = fileArray.map((f) => ({
    // webkitdirectory sets webkitRelativePath ("site/index.html"); strip the
    // top folder so index.html sits at the directory root.
    name: stripTopDir((f as any).webkitRelativePath || f.name),
    stream: () => f.stream(),
  }));
  if (!entries.some((e) => e.name === "index.html")) {
    throw new Error("No index.html at the site root — the gateway needs one to serve the site.");
  }
  const blockStream = createDirectoryEncoderStream(entries);

  const blocks: { cid: any; bytes: Uint8Array }[] = [];
  let rootCid: any;
  await blockStream.pipeTo(
    new WritableStream({
      write(block) {
        rootCid = block.cid; // last block wins = root
        blocks.push(block);
      },
    })
  );

  const { writer, out } = CarWriter.create([rootCid]);
  const chunks: Uint8Array[] = [];
  const collecting = (async () => {
    for await (const c of out) chunks.push(c);
  })();
  for (const b of blocks) await writer.put(b);
  await writer.close();
  await collecting;

  return { car: concat(chunks), rootCid: rootCid.toString(), totalBytes };
}

function stripTopDir(path: string): string {
  const i = path.indexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const len = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
