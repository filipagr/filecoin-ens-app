"use client";

import * as Name from "w3name";

/**
 * IPNS = a STABLE pointer that ENS points at once, and that you re-aim at the
 * latest CID on every redeploy — no new ENS transaction per update.
 *
 * Flow:
 *   first publish : createName() -> publish(name, cid) -> set ENS to ipns://<name>
 *   redeploy      : loadName(savedKey) -> publish(name, newCid)   (ENS untouched)
 *
 * THE KEY: the IPNS private key controls what the name resolves to. It is NOT a
 * wallet key, but treat it as a secret:
 *   - whoever holds it can repoint your site,
 *   - if you LOSE it you can't update the name (you'd have to set a new IPNS
 *     name in ENS — an on-chain tx). So have the user SAVE `keyRaw` somewhere
 *     safe (download it). Never commit it.
 *
 * KEEP-ALIVE: w3name publishes the record to its service AND the IPFS DHT, but
 * IPNS records have a validity window. Re-publish periodically (or on each
 * redeploy) so the name keeps resolving on gateways.
 */

export type IpnsHandle = {
  ipnsName: string; // k51q… — what goes into ENS as ipns://<ipnsName>
  keyRaw: Uint8Array; // save this to update later (Name.from)
};

/** Create a brand-new IPNS name. Returns the key bytes for the user to save. */
export async function createName(): Promise<{ name: Name.WritableName; handle: IpnsHandle }> {
  const name = await Name.create();
  return { name, handle: { ipnsName: name.toString(), keyRaw: name.key.raw } };
}

/** Reload an existing IPNS name from saved key bytes (for redeploys). */
export async function loadName(keyRaw: Uint8Array): Promise<Name.WritableName> {
  return Name.from(keyRaw);
}

/**
 * Point the IPNS name at /ipfs/<cid>. First publish uses v0; later publishes
 * resolve the current record and increment its sequence number.
 */
export async function publishCid(name: Name.WritableName, cid: string): Promise<void> {
  const value = `/ipfs/${cid.replace(/^ipfs:\/\//, "")}`;
  let revision;
  try {
    const current = await Name.resolve(name);
    revision = await Name.increment(current, value);
  } catch {
    revision = await Name.v0(name, value);
  }
  await Name.publish(revision, name.key);
}

/** Convenience for the redeploy path: load key, publish new CID. */
export async function republish(keyRaw: Uint8Array, cid: string): Promise<string> {
  const name = await loadName(keyRaw);
  await publishCid(name, cid);
  return name.toString();
}
