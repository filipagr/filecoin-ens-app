"use client";

import { encode as encodeContentHash } from "@ensdomains/content-hash";
import { namehash } from "viem/ens";
import type { PublicClient, WalletClient } from "viem";

const ENS_SUBGRAPH_MAINNET =
  "https://api.thegraph.com/subgraphs/name/ensdomains/ens";

/** Fetch all .eth names owned or controlled by an address (Sepolia). */
export async function fetchEnsNamesForAddress(address: string): Promise<string[]> {
  const id = address.toLowerCase();
  const query = `{
    account(id: "${id}") {
      domains(first: 50, where: { parent_: { name: "eth" } }) { name }
      wrappedDomains(first: 50) { name }
    }
  }`;
  const res = await fetch(ENS_SUBGRAPH_MAINNET, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error("ENS subgraph request failed");
  const { data } = await res.json();
  const acc = data?.account;
  if (!acc) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const d of [...(acc.domains ?? []), ...(acc.wrappedDomains ?? [])]) {
    if (d.name && !seen.has(d.name)) { seen.add(d.name); names.push(d.name); }
  }
  return names.sort();
}

/**
 * NAMING LAYER — the user's own wallet, on Ethereum (Sepolia for testing).
 *
 * Encodes ipfs://<rootCid> into the ENS contenthash byte format and writes it
 * to the name's resolver via setContenthash. This is the ONE transaction that
 * must be signed by the name owner — surface an explicit confirm before it.
 */

// Same address on every network (mainnet, Sepolia, …)
const ENS_REGISTRY = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e" as const;
// ENS Public Resolver on mainnet
const PUBLIC_RESOLVER_MAINNET = "0x4976fb03C32e5B8cfe2b6cCB31c09Ba78EBaBa41" as const;
const ZERO = "0x0000000000000000000000000000000000000000";

const REGISTRY_ABI = [
  {
    name: "resolver",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "node", type: "bytes32" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    name: "setResolver",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "node", type: "bytes32" },
      { name: "resolver", type: "address" },
    ],
    outputs: [],
  },
] as const;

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
/**
 * Write the contenthash. If no resolver is set on the name, automatically
 * sets the ENS Public Resolver first (one extra tx), then sets the contenthash.
 * `onProgress` is called before each wallet prompt so the UI can update.
 */
export async function setEnsContenthash(
  publicClient: PublicClient,
  walletClient: WalletClient,
  name: string,
  target: { kind: "ipfs"; cid: string } | { kind: "ipns"; ipnsName: string },
  onProgress?: (msg: string) => void,
): Promise<`0x${string}`> {
  const node = namehash(name);
  const [account] = await walletClient.getAddresses();

  let resolver = await publicClient.readContract({
    address: ENS_REGISTRY,
    abi: REGISTRY_ABI,
    functionName: "resolver",
    args: [node],
  }) as `0x${string}`;

  if (!resolver || resolver === ZERO) {
    onProgress?.(`No resolver found for ${name} — confirm setting the Public Resolver in your wallet…`);
    const setResolverTx = await walletClient.writeContract({
      address: ENS_REGISTRY,
      abi: REGISTRY_ABI,
      functionName: "setResolver",
      args: [node, PUBLIC_RESOLVER_MAINNET],
      account,
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: setResolverTx });
    resolver = PUBLIC_RESOLVER_MAINNET;
  }

  const hash =
    target.kind === "ipfs"
      ? encodeIpfsContenthash(target.cid)
      : encodeIpnsContenthash(target.ipnsName);

  onProgress?.("Confirm the ENS contenthash update in your wallet…");
  return walletClient.writeContract({
    address: resolver,
    abi: RESOLVER_ABI,
    functionName: "setContenthash",
    args: [node, hash],
    account,
    chain: null,
  });
}
