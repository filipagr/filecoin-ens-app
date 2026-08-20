"use client";

import { Synapse, METADATA_KEYS } from "@filoz/synapse-sdk";
import { custom, type Account, type Chain, type EIP1193Provider } from "viem";

/**
 * STORAGE LAYER — user pays directly. (@filoz/synapse-sdk v0.42, viem-native.)
 *
 * The user's browser wallet signs every Filecoin transaction. No private key
 * lives in this app. Flow:
 *   1. prepare()  -> one tx that deposits USDFC + approves the Warm Storage
 *                    service operator (the funding step the user confirms)
 *   2. upload()   -> stores the site's CAR bytes; provider indexes it for IPFS
 *
 * THE IPFS BRIDGE (important): the SDK addresses data by PieceCID. To get an
 * IPFS-gateway-resolvable root CID (bafybei…) for ENS, you must:
 *   (a) pack the site as a UnixFS CAR client-side  -> that yields the root CID
 *       (see lib/site-bundle.ts), and
 *   (b) upload with IPFS-indexing metadata so an IPNI-capable provider serves
 *       it over IPFS. The root CID is NOT returned by upload(); you carry it
 *       from the CAR step into both the upload metadata and the ENS record.
 */

const SOURCE = "filecoin-ens-app";
const EPOCHS_PER_DAY = 2880n; // 30s epochs

/** Build a Synapse client bound to the user's injected wallet (EIP-1193). */
export async function makeSynapse(
  provider: EIP1193Provider,
  account: Account | `0x${string}`,
  chain: Chain
) {
  return await Synapse.create({
    transport: custom(provider),
    account,
    chain: chain as any,
    withCDN: true, // route retrieval through FilBeam CDN
    source: SOURCE,
  });
}

export type SynapseClient = Awaited<ReturnType<typeof makeSynapse>>;
export type Progress = (msg: string) => void;

/** Cost preview before the user commits any USDFC. */
export async function previewCost(synapse: SynapseClient, bytes: number) {
  return synapse.storage.getUploadCosts({ dataSize: BigInt(bytes) });
}

/**
 * One-time funding: deposit USDFC + approve the service, with enough runway
 * that top-ups become rare. prepare() returns a single tx; the user signs it.
 */
export async function fundStorage(
  synapse: SynapseClient,
  bytes: number,
  months: number,
  onProgress?: Progress
): Promise<void> {
  onProgress?.("Calculating storage cost…");
  const { transaction } = await synapse.storage.prepare({
    dataSize: BigInt(bytes),
    extraRunwayEpochs: BigInt(months * 30) * EPOCHS_PER_DAY,
  });
  if (transaction) {
    onProgress?.("Confirm USDFC deposit + service approval in your wallet…");
    await transaction.execute({
      onHash: (h) => onProgress?.(`Funding tx ${h} submitted…`),
    });
  }
}

export type StoredSite = { pieceCid: string; retrievalUrl?: string };

/**
 * Upload the site's CAR bytes. `ipfsRootCid` is the UnixFS root produced by the
 * CAR step; we attach it as metadata + request IPFS indexing so the content is
 * retrievable from IPFS gateways by that CID (which is what goes into ENS).
 */
export async function uploadSite(
  synapse: SynapseClient,
  carBytes: Uint8Array,
  ipfsRootCid: string,
  onProgress?: Progress
): Promise<StoredSite> {
  onProgress?.("Uploading to Filecoin (confirm in wallet)…");
  const result = await synapse.storage.upload(carBytes, {
    metadata: {
      [METADATA_KEYS.WITH_IPFS_INDEXING]: "",
      [METADATA_KEYS.IPFS_ROOT_CID]: ipfsRootCid,
    },
    callbacks: {
      onProgress: (n: number) => onProgress?.(`Uploaded ${n} bytes…`),
      onStored: () => onProgress?.("Stored; provider indexing for IPFS…"),
    },
  });

  return {
    pieceCid: result.pieceCid.toString(),
    retrievalUrl: result.copies?.[0]?.retrievalUrl,
  };
}

/** Remaining funded runway via account balance — drive a top-up nudge. */
export async function getBalance(synapse: SynapseClient) {
  return synapse.payments.balance();
}
