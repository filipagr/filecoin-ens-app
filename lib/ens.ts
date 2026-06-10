"use client";

import { encode as encodeContentHash } from "@ensdomains/content-hash";
import { namehash } from "viem/ens";
import type { PublicClient, WalletClient } from "viem";

/**
 * NAMING LAYER — the user's own wallet, on Ethereum (Sepolia for testing).
 *
 * Encodes ipfs://<rootCid> into the ENS contenthash byte format and writes it
 * to the name's resolver via setContenthash. This is the ONE transaction that
 * must be signed by the name owner — surface an explicit confirm before it.
 */

const RESOLVER_ABI = [
  {
    name: "setContenthash",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "node", type: "bytes32" },
      { name: "hash", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

/** ipfs root CID -> 0x-prefixed ENS contenthash bytes (codec "ipfs" -> 0xe301…). */
export function encodeIpfsContenthash(rootCid: string): `0x${string}` {
  // content-hash expects the bare CID (no ipfs:// prefix).
  const cid = rootCid.replace(/^ipfs:\/\//, "");
  return ("0x" + encodeContentHash("ipfs", cid)) as `0x${string}`;
}

/** IPNS name (k51q…) -> 0x-prefixed ENS contenthash bytes (codec "ipns" -> 0xe501…). */
export function encodeIpnsContenthash(ipnsName: string): `0x${string}` {
  // @ensdomains/content-hash v3 uses codec name "ipns" (the old "ipns-ns"
  // produces a malformed hash). Pass the bare k51q… name.
  const name = ipnsName.replace(/^ipns:\/\//, "");
  return ("0x" + encodeContentHash("ipns", name)) as `0x${string}`;
}

/**
 * Confirm the connected wallet actually controls the name before asking it to
 * sign. Returns the resolver address (needed for the write).
 * NOTE: full ownership logic must account for the NameWrapper; this is the
 * minimal check — the resolver must be set. The setContenthash tx will revert
 * if the signer isn't authorized, which is a safe backstop.
 */
export async function getResolverForName(
  publicClient: PublicClient,
  name: string
): Promise<`0x${string}`> {
  const resolver = await publicClient.getEnsResolver({ name });
  if (!resolver) {
    throw new Error(
      `No resolver set for ${name}. Set the Public Resolver on the name first (ENS app).`
    );
  }
  return resolver;
}

/**
 * Write the contenthash. User signs. Returns the tx hash.
 * `target` is either an IPFS CID or an IPNS name (k51q…) — with IPNS you only
 * call this ONCE; redeploys just republish the IPNS record (no ENS tx).
 */
export async function setEnsContenthash(
  publicClient: PublicClient,
  walletClient: WalletClient,
  name: string,
  target: { kind: "ipfs"; cid: string } | { kind: "ipns"; ipnsName: string }
): Promise<`0x${string}`> {
  const resolver = await getResolverForName(publicClient, name);
  const node = namehash(name);
  const hash =
    target.kind === "ipfs"
      ? encodeIpfsContenthash(target.cid)
      : encodeIpnsContenthash(target.ipnsName);

  const [account] = await walletClient.getAddresses();
  return walletClient.writeContract({
    address: resolver,
    abi: RESOLVER_ABI,
    functionName: "setContenthash",
    args: [node, hash],
    account,
    chain: walletClient.chain,
  });
}
