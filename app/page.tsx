"use client";

import { useState, useEffect } from "react";
import {
  useAccount,
  useConnect,
  useDisconnect,
  useSwitchChain,
  usePublicClient,
  useWalletClient,
} from "wagmi";
import { filecoinMainnet, mainnet } from "../lib/chains";
import { makeSynapse, fundStorage, uploadSite, previewCost } from "../lib/synapse";
import { bundleSite } from "../lib/site-bundle";
import { setEnsContenthash, fetchEnsNamesForAddress } from "../lib/ens";
import { createName, loadName, publishCid, republish } from "../lib/ipns";
import type { EIP1193Provider } from "viem";
import { ManageView } from "./ManageView";

const MONTHS_RUNWAY = 12;
type StepState = "pending" | "active" | "done" | "error";

export default function Home() {
  const { address, isConnected, chainId, connector } = useAccount();
  const { connect, connectors, error: connectError } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync } = useSwitchChain();
  const { data: walletClient } = useWalletClient();
  const ethPublic = usePublicClient({ chainId: mainnet.id });

  const [files, setFiles] = useState<FileList | null>(null);
  const [ensName, setEnsName] = useState("");
  const [rootCid, setRootCid] = useState("");
  const [pieceCid, setPieceCid] = useState("");
  const [ipnsName, setIpnsName] = useState("");
  const [ipnsKey, setIpnsKey] = useState<Uint8Array | null>(null);
  const [ensTx, setEnsTx] = useState("");
  const [status, setStatus] = useState("");
  const [isErr, setIsErr] = useState(false);
  const [connectErr, setConnectErr] = useState("");
  const [showWalletPicker, setShowWalletPicker] = useState(false);
  const [activeTab, setActiveTab] = useState<"deploy" | "manage">("deploy");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [ensNames, setEnsNames] = useState<string[]>([]);
  const [ensNamesLoading, setEnsNamesLoading] = useState(false);
  const [busyStep, setBusyStep] = useState(0);
  const [costEstimate, setCostEstimate] = useState<{ deposit: string; perMonth: string } | null>(null);
  const [costLoading, setCostLoading] = useState(false);

  type SubStep = { label: string; detail: string; state: "idle" | "active" | "done" | "error" };
  const STORE_SUBSTEPS: SubStep[] = [
    { label: "Pack files", detail: "Bundles your site into a CAR archive — no wallet needed.", state: "idle" },
    { label: "Fund storage", detail: "One USDFC transaction — deposits funds and authorises the storage service.", state: "idle" },
    { label: "Upload to Filecoin", detail: "Sends the CAR to the storage provider and registers it for IPFS retrieval.", state: "idle" },
  ];
  const [substeps, setSubsteps] = useState<SubStep[]>(STORE_SUBSTEPS);
  const setSubstep = (i: number, state: SubStep["state"]) =>
    setSubsteps((prev) => prev.map((s, j) => j === i ? { ...s, state } : s));

  useEffect(() => {
    if (!address) { setEnsNames([]); return; }
    setEnsNamesLoading(true);
    fetchEnsNamesForAddress(address)
      .then(setEnsNames).catch(() => setEnsNames([]))
      .finally(() => setEnsNamesLoading(false));
  }, [address]);

  useEffect(() => {
    if (!files || !connector || !address || chainId !== filecoinMainnet.id) {
      setCostEstimate(null); return;
    }
    setCostLoading(true); setCostEstimate(null);
    const totalBytes = Array.from(files).reduce((s, f) => s + f.size, 0);
    (async () => {
      try {
        const provider = (await connector.getProvider()) as EIP1193Provider;
        const synapse = await makeSynapse(provider, address, filecoinMainnet);
        const cost = await previewCost(synapse, totalBytes);
        const fmt = (n: bigint) => (Number(n) / 1e18).toFixed(4);
        setCostEstimate({ deposit: fmt(cost.depositNeeded), perMonth: fmt(cost.rate.perMonth) });
      } catch { setCostEstimate(null); }
      finally { setCostLoading(false); }
    })();
  }, [files, address, connector, chainId]);

  const log = (m: string) => { setStatus(m); setIsErr(false); };
  const fail = (e: any) => { setStatus(`${e?.message ?? e}`); setIsErr(true); };
  const busy = busyStep !== 0;

  function copy(text: string) { navigator.clipboard?.writeText(text); }

  function downloadKey(keyRaw: Uint8Array, name: string) {
    const url = URL.createObjectURL(new Blob([keyRaw as BlobPart], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${name}.ipns.key`; a.click();
    URL.revokeObjectURL(url);
  }

  async function handleStore() {
    if (!files || !connector) return;
    setBusyStep(2); setSubsteps(STORE_SUBSTEPS);
    try {
      if (chainId !== filecoinMainnet.id) {
        log("Switching to Filecoin mainnet…");
        await switchChainAsync({ chainId: filecoinMainnet.id });
      }
      setSubstep(0, "active");
      const { car, rootCid: cid, totalBytes } = await bundleSite(files);
      setRootCid(cid); setSubstep(0, "done");
      setSubstep(1, "active");
      const provider = (await connector.getProvider()) as EIP1193Provider;
      const synapse = await makeSynapse(provider, address!, filecoinMainnet);
      await fundStorage(synapse, totalBytes, MONTHS_RUNWAY);
      setSubstep(1, "done");
      setSubstep(2, "active");
      const res = await uploadSite(synapse, car, cid);
      setPieceCid(res.pieceCid); setSubstep(2, "done");
      log("Stored on Filecoin and indexed for IPFS.");
    } catch (e) {
      setSubsteps((prev) => prev.map((s) => s.state === "active" ? { ...s, state: "error" } : s));
      fail(e);
    } finally { setBusyStep(0); }
  }

  async function handlePublishIpns() {
    if (!rootCid) return;
    setBusyStep(3);
    try {
      if (ipnsKey) {
        log("Re-pointing your IPNS name at the new version…");
        const name = await republish(ipnsKey, rootCid);
        setIpnsName(name);
        log("IPNS updated.");
      } else {
        log("Creating an IPNS name and publishing…");
        const { name, handle } = await createName();
        await publishCid(name, rootCid);
        setIpnsKey(handle.keyRaw); setIpnsName(handle.ipnsName);
        downloadKey(handle.keyRaw, handle.ipnsName.slice(0, 12));
        log("Published. Key file downloaded — keep it to redeploy later.");
      }
    } catch (e) { fail(e); }
    finally { setBusyStep(0); }
  }

  async function handleImportKey(file: File) {
    try {
      const raw = new Uint8Array(await file.arrayBuffer());
      const name = await loadName(raw);
      setIpnsKey(raw); setIpnsName(name.toString());
      log(`IPNS key loaded — upload new files, then republish.`);
    } catch (e) { fail(e); }
  }

  async function handleSetEns() {
    if (!ipnsName || !ensName || !walletClient || !ethPublic || !address) return;
    setBusyStep(4);
    try {
      if (chainId !== mainnet.id) {
        log("Switching to Ethereum mainnet…");
        await switchChainAsync({ chainId: mainnet.id });
      }
      const tx = await setEnsContenthash(ethPublic as any, walletClient, ensName, {
        kind: "ipns", ipnsName,
      }, log);
      setEnsTx(tx);
      log(`${ensName} now points at your site.`);
    } catch (e) { fail(e); }
    finally { setBusyStep(0); }
  }

  const s1: StepState = (files || ipnsKey) ? "done" : "active";
  const s2: StepState = busyStep === 2 ? "active" : rootCid ? "done" : files ? "active" : "pending";
  const s3: StepState = busyStep === 3 ? "active" : (ipnsName && rootCid) ? "done" : rootCid ? "active" : "pending";
  const s4: StepState = busyStep === 4 ? "active" : ensTx ? "done" : (ipnsName && rootCid) ? "active" : "pending";

  const netLabel =
    chainId === filecoinMainnet.id ? "Filecoin" :
    chainId === mainnet.id ? "Ethereum" :
    `Chain ${chainId}`;
  const netOk = chainId === filecoinMainnet.id || chainId === mainnet.id;

  function ConnectButton() {
    return (
      <div style={{ position: "relative", display: "inline-block" }}>
        <button className="btn btn-primary" style={{ fontSize: 13 }}
          onClick={() => {
            if (typeof window.ethereum === "undefined") {
              setConnectErr("No wallet detected. Install MetaMask or Brave Wallet.");
              return;
            }
            if (connectors.length > 1) setShowWalletPicker((v) => !v);
            else connect({ connector: connectors[0] });
          }}>
          Connect wallet
        </button>
        {showWalletPicker && (
          <div style={{
            position: "absolute", right: 0, top: "calc(100% + 6px)",
            display: "flex", flexDirection: "column", gap: 3,
            background: "var(--surface-2)", border: "1px solid var(--border-mid)",
            borderRadius: 10, padding: 6, zIndex: 10, minWidth: 160,
            boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
          }}>
            {connectors.map((c) => (
              <button key={c.uid} className="btn"
                style={{ width: "100%", textAlign: "left", fontSize: 13 }}
                onClick={() => { setShowWalletPicker(false); connect({ connector: c }); }}>
                {c.name}
              </button>
            ))}
          </div>
        )}
        {(connectErr || connectError) && (
          <p style={{ color: "var(--red)", fontSize: 12, marginTop: 6, whiteSpace: "nowrap" }}>
            {connectErr || connectError?.message?.split(/\.\s*Details:/)[0]}
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="topbar">
        <div className="brand">
          <div className="brand-mark">⨎</div>
          <h1>Onchain Publish</h1>
        </div>

        {mounted && isConnected ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {!netOk && (
              <button className="net-badge"
                onClick={() => switchChainAsync({ chainId: filecoinMainnet.id })}>
                Switch network
              </button>
            )}
            <div className="pill">
              <span className={`disc${netOk ? "" : " warn"}`} />
              <span>{netLabel}</span>
              <span className="sep">·</span>
              <span className="addr">{address?.slice(0, 6)}…{address?.slice(-4)}</span>
              <span className="pill-x" onClick={() => disconnect()}>✕</span>
            </div>
          </div>
        ) : (
          <ConnectButton />
        )}
      </div>

      <p className="page-sub">
        Store a static site on Filecoin, get a stable IPNS name, point your ENS domain at it once.
        Redeploys are one click — no new ENS transaction.
      </p>

      {/* ── Tab bar ── */}
      <div style={{ display: "flex", gap: 2, marginBottom: 28, borderBottom: "1px solid var(--border)", paddingBottom: 0 }}>
        {(["deploy", "manage"] as const).map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)} style={{
            appearance: "none", background: "none", border: "none", cursor: "pointer",
            padding: "8px 16px", fontSize: 13.5, fontWeight: 500, font: "inherit",
            color: activeTab === tab ? "var(--text)" : "var(--text-3)",
            borderBottom: activeTab === tab ? "2px solid var(--accent)" : "2px solid transparent",
            marginBottom: -1, transition: "color .15s",
          }}>
            {tab === "deploy" ? "Deploy" : "Manage storage"}
          </button>
        ))}
      </div>

      {activeTab === "manage" ? (
        <ManageView connector={connector} />
      ) : (<>
      <div className="steps">

        {/* ── Step 1 ── */}
        <Step n={1} state={s1} busy={false}>
          <div className="card">
            <div className="card-title">Choose your site</div>
            <p className="card-sub">A single index.html or a full folder — served from /</p>

            <label className={`drop-zone${files ? " has-files" : ""}`}>
              <input type="file" multiple onChange={(e) => setFiles(e.target.files)} />
              {files ? (
                <>
                  <span className="dz-icon">✓</span>
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{files.length} file{files.length !== 1 ? "s" : ""} selected</span>
                  <span className="dz-count">{Array.from(files).map(f => f.name).slice(0, 2).join(", ")}{files.length > 2 ? ` +${files.length - 2} more` : ""}</span>
                </>
              ) : (
                <>
                  <span className="dz-icon">↑</span>
                  <span style={{ fontSize: 13 }}>Click to choose files</span>
                </>
              )}
            </label>

            <div className="or-row">redeploying?</div>

            <div className="key-row">
              <span className="key-label">Load your IPNS key to update an existing site</span>
              <label className="file-btn">
                <input type="file" onChange={(e) => e.target.files?.[0] && handleImportKey(e.target.files[0])} />
                {ipnsKey ? "Replace key" : "Load .ipns.key"}
              </label>
            </div>

            {ipnsKey && ipnsName && (
              <div className="redeploy-chip">
                <span className="rch-label">Redeploy</span>
                <span className="rch-val">{ipnsName.slice(0, 16)}…</span>
                <span className="rch-x" title="Clear" onClick={() => { setIpnsKey(null); setIpnsName(""); }}>✕</span>
              </div>
            )}
          </div>
        </Step>

        {/* ── Step 2 ── */}
        <Step n={2} state={s2} busy={busyStep === 2}>
          <div className="card">
            <div className="card-title">Pay &amp; store on Filecoin</div>
            <p className="card-sub">
              {files && !costEstimate && !costLoading && chainId !== filecoinMainnet.id
                ? "Switch to Filecoin mainnet to see a cost estimate before paying."
                : "Three steps — only the second requires a wallet signature."}
            </p>

            {costLoading && (
              <div className="cost-row">
                <span className="spin" style={{ borderTopColor: "var(--text-3)", borderColor: "var(--border-mid)" }} />
                <span className="cost-label">Estimating cost…</span>
              </div>
            )}
            {costEstimate && (
              <div className="cost-row">
                <span className="cost-label">Estimated cost</span>
                <span className="cost-val">{costEstimate.deposit} USDFC</span>
                <span className="cost-sep">·</span>
                <span className="cost-val">{costEstimate.perMonth} USDFC / mo</span>
              </div>
            )}

            <div className="substeps">
              {substeps.map((s, i) => (
                <div key={i} className={`substep ${s.state}`}>
                  <div className="substep-node">
                    {s.state === "done" ? "✓" : s.state === "error" ? "✕" : s.state === "active"
                      ? <span className="spin" style={{ width: 9, height: 9, borderWidth: 1.5 }} />
                      : i + 1}
                  </div>
                  <div>
                    <div className="substep-title">{s.label}</div>
                    <div className="substep-detail">{s.detail}</div>
                  </div>
                </div>
              ))}
            </div>

            <button className="btn btn-primary" disabled={!files || busy} onClick={handleStore}>
              {busyStep === 2 && <span className="spin" />}
              {busyStep === 2 ? "Working…" : "Pay & store"}
            </button>

            {rootCid && <Chip ok label="ipfs" val={rootCid} onCopy={() => copy(rootCid)} />}
            {pieceCid && <Chip label="piece" val={pieceCid} onCopy={() => copy(pieceCid)} />}
          </div>
        </Step>

        {/* ── Step 3 ── */}
        <Step n={3} state={s3} busy={busyStep === 3}>
          <div className="card">
            <div className="card-title">
              {ipnsKey ? "Republish your IPNS name" : "Create an IPNS name"}
            </div>
            <p className="card-sub">
              {ipnsKey
                ? "Updates your existing IPNS name to point at this new version. No wallet needed."
                : <>
                    IPNS is a stable address that you can update over time — think of it as a pointer.
                    Your ENS name will point at this IPNS address, and each time you redeploy you just move the pointer.
                    No new ENS transaction, no new ENS fees. No wallet needed for this step.
                    <br /><br />
                    A <strong style={{ color: "var(--text)", fontWeight: 500 }}>.ipns.key file</strong> will download automatically — save it somewhere safe. There is no way to recover it, and without it you cannot update your site in the future.
                  </>}
            </p>
            <button className="btn" disabled={!rootCid || busy} onClick={handlePublishIpns}>
              {busyStep === 3 && <span className="spin" />}
              {ipnsKey ? "Republish" : "Create & publish"}
            </button>
            {ipnsName && rootCid && <Chip ok label="ipns" val={ipnsName} onCopy={() => copy(ipnsName)} />}
          </div>
        </Step>

        {/* ── Step 4 ── */}
        <Step n={4} state={s4} busy={busyStep === 4}>
          <div className="card">
            <div className="card-title">
              Point your ENS name at it
              <span className="one-time">one time</span>
            </div>
            <p className="card-sub">
              {ipnsKey
                ? "ENS already points at your IPNS name — redeploys just update the IPNS pointer, no new transaction."
                : "Sets your ENS contenthash to ipns://… Once done, all future redeploys only touch IPNS."}
            </p>
            <div className="row">
              {ensNamesLoading ? (
                <span style={{ fontSize: 12.5, color: "var(--text-3)", display: "flex", alignItems: "center", gap: 6 }}>
                  <span className="spin" style={{ borderTopColor: "var(--text-3)", borderColor: "var(--border)" }} />
                  Loading your ENS names…
                </span>
              ) : ensNames.length > 0 ? (
                <select className="input" value={ensName} onChange={(e) => setEnsName(e.target.value)}>
                  <option value="">Pick a name…</option>
                  {ensNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              ) : (
                <input
                  className="input"
                  placeholder={mounted && isConnected ? "No .eth names found — type manually" : "yourname.eth"}
                  value={ensName}
                  onChange={(e) => setEnsName(e.target.value)}
                />
              )}
              <button className="btn btn-primary" disabled={!ipnsName || !ensName || busy} onClick={handleSetEns}>
                {busyStep === 4 && <span className="spin" />}
                Set ENS
              </button>
            </div>
            {ensTx && (
              <Chip ok label="tx" val={ensTx} onCopy={() => copy(ensTx)}
                extra={<a href={`https://${ensName}.limo`} target="_blank" rel="noreferrer">open {ensName}.limo →</a>}
              />
            )}
          </div>
        </Step>

      </div>

      {status && (
        <div className={`toast${isErr ? " err" : ""}`}>
          {busy && !isErr ? <span className="spin" /> : <span className="toast-dot" />}
          {status}
        </div>
      )}
      </>)}
    </>
  );
}

function Step({ n, state, busy, children }: { n: number; state: StepState; busy: boolean; children: React.ReactNode }) {
  return (
    <div className={`step ${state}`}>
      <div className="rail">
        <div className="node">
          {busy ? <span className="spin" style={{ width: 11, height: 11 }} /> : state === "done" ? "✓" : n}
        </div>
        <div className="line" />
      </div>
      <div style={{ paddingBottom: 10 }}>{children}</div>
    </div>
  );
}

function Chip({ label, val, onCopy, ok, extra }: { label: string; val: string; onCopy: () => void; ok?: boolean; extra?: React.ReactNode }) {
  return (
    <div className={`chip${ok ? " ok" : ""}`}>
      <span className="c-label">{label}</span>
      <span className="c-val">{val}</span>
      <span className="c-copy" title="Copy" onClick={onCopy}>⧉</span>
      {extra && <span className="c-extra">{extra}</span>}
    </div>
  );
}
