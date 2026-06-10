"use client";

import { useState } from "react";
import {
  useAccount,
  useConnect,
  useDisconnect,
  useSwitchChain,
  usePublicClient,
  useWalletClient,
} from "wagmi";
import { filecoinCalibration, sepolia } from "../lib/chains";
import { makeSynapse, fundStorage, uploadSite } from "../lib/synapse";
import { bundleSite } from "../lib/site-bundle";
import { setEnsContenthash } from "../lib/ens";
import { createName, loadName, publishCid, republish } from "../lib/ipns";
import type { EIP1193Provider } from "viem";

const MONTHS_RUNWAY = 12;

type StepState = "pending" | "active" | "done" | "error";

export default function Home() {
  const { address, isConnected, chainId, connector } = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync } = useSwitchChain();
  const { data: walletClient } = useWalletClient();
  const ethPublic = usePublicClient({ chainId: sepolia.id });

  const [files, setFiles] = useState<FileList | null>(null);
  const [fileLabel, setFileLabel] = useState("");
  const [ensName, setEnsName] = useState("");
  const [rootCid, setRootCid] = useState("");
  const [pieceCid, setPieceCid] = useState("");
  const [ipnsName, setIpnsName] = useState("");
  const [ipnsKey, setIpnsKey] = useState<Uint8Array | null>(null);
  const [ensTx, setEnsTx] = useState("");
  const [status, setStatus] = useState("");
  const [isErr, setIsErr] = useState(false);
  const [busyStep, setBusyStep] = useState(0); // 0 = idle

  const log = (m: string) => { setStatus(m); setIsErr(false); };
  const fail = (e: any) => { setStatus(`Error: ${e?.message ?? e}`); setIsErr(true); };
  const busy = busyStep !== 0;

  function copy(text: string) {
    navigator.clipboard?.writeText(text);
  }

  function downloadKey(keyRaw: Uint8Array, name: string) {
    const url = URL.createObjectURL(new Blob([keyRaw], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.ipns.key`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleStore() {
    if (!files || !connector) return;
    setBusyStep(2);
    try {
      if (chainId !== filecoinCalibration.id) {
        log("Switch to Filecoin Calibration to pay for storage…");
        await switchChainAsync({ chainId: filecoinCalibration.id });
      }
      log("Packing site into a UnixFS CAR…");
      const { car, rootCid: cid, totalBytes } = await bundleSite(files);
      setRootCid(cid);
      const provider = (await connector.getProvider()) as EIP1193Provider;
      const synapse = await makeSynapse(provider, address!, filecoinCalibration);
      await fundStorage(synapse, totalBytes, MONTHS_RUNWAY, log);
      const res = await uploadSite(synapse, car, cid, log);
      setPieceCid(res.pieceCid);
      log("Stored on Filecoin and indexed for IPFS.");
    } catch (e) {
      fail(e);
    } finally {
      setBusyStep(0);
    }
  }

  async function handlePublishIpns() {
    if (!rootCid) return;
    setBusyStep(3);
    try {
      if (ipnsKey) {
        log("Re-pointing your IPNS name at the new version…");
        const name = await republish(ipnsKey, rootCid);
        setIpnsName(name);
        log("IPNS updated. ENS already points here — nothing else to do.");
      } else {
        log("Creating an IPNS name and publishing…");
        const { name, handle } = await createName();
        await publishCid(name, rootCid);
        setIpnsKey(handle.keyRaw);
        setIpnsName(handle.ipnsName);
        downloadKey(handle.keyRaw, handle.ipnsName.slice(0, 12));
        log("Published. Key downloaded — keep it safe to update later.");
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusyStep(0);
    }
  }

  async function handleImportKey(file: File) {
    try {
      const raw = new Uint8Array(await file.arrayBuffer());
      const name = await loadName(raw);
      setIpnsKey(raw);
      setIpnsName(name.toString());
      log(`Loaded IPNS name ${name.toString().slice(0, 14)}… — store, then republish to update it.`);
    } catch (e) {
      fail(e);
    }
  }

  async function handleSetEns() {
    if (!ipnsName || !ensName || !walletClient || !ethPublic) return;
    setBusyStep(4);
    try {
      if (chainId !== sepolia.id) {
        log("Switch to Ethereum (Sepolia) to update your ENS name…");
        await switchChainAsync({ chainId: sepolia.id });
      }
      log("Confirm the ENS contenthash update in your wallet…");
      const tx = await setEnsContenthash(ethPublic as any, walletClient, ensName, {
        kind: "ipns",
        ipnsName,
      });
      setEnsTx(tx);
      log(`ENS set to ipns://${ipnsName.slice(0, 12)}…`);
    } catch (e) {
      fail(e);
    } finally {
      setBusyStep(0);
    }
  }

  // ---- derived step states ----
  const s1: StepState = files ? "done" : "active";
  const s2: StepState = busyStep === 2 ? "active" : rootCid ? "done" : files ? "active" : "pending";
  const s3: StepState = busyStep === 3 ? "active" : ipnsName ? "done" : rootCid ? "active" : "pending";
  const s4: StepState = busyStep === 4 ? "active" : ensTx ? "done" : ipnsName ? "active" : "pending";

  if (!isConnected) {
    return (
      <div className="connect">
        <div className="brand"><span className="brand-mark">⨎</span></div>
        <h1>Publish to Filecoin + ENS</h1>
        <p className="subtitle" style={{ margin: "10px auto 28px" }}>
          Store a static site on Filecoin Onchain Cloud and serve it from your ENS name.
          You pay storage directly — the app holds no keys.
        </p>
        {connectors.map((c) => (
          <button key={c.uid} className="btn btn-primary" onClick={() => connect({ connector: c })}>
            Connect {c.name}
          </button>
        ))}
      </div>
    );
  }

  const netName = chainId === filecoinCalibration.id ? "Calibration" : chainId === sepolia.id ? "Sepolia" : `chain ${chainId}`;

  return (
    <>
      <div className="topbar">
        <div>
          <div className="brand"><span className="brand-mark">⨎</span><h1>Publish to Filecoin + ENS</h1></div>
        </div>
        <span className="pill">
          <span className={`dot ${chainId === filecoinCalibration.id || chainId === sepolia.id ? "" : "warn"}`} />
          {netName}
          <span className="mono">· {address?.slice(0, 6)}…{address?.slice(-4)}</span>
          <span style={{ cursor: "pointer", color: "var(--text-faint)" }} onClick={() => disconnect()}>✕</span>
        </span>
      </div>
      <p className="subtitle">
        Upload a static site, pay to store it on Filecoin, point a stable IPNS name at it,
        and set your ENS name once. Redeploys just republish — no new ENS transaction.
      </p>

      <div className="steps">
        <Step n={1} state={s1} busy={false}>
          <div className="card">
            <h3>Choose your static site</h3>
            <p className="hint">A single index.html, or a whole folder (served at “/”).</p>
            <div className="row">
              <label className="file">
                <input type="file" multiple onChange={(e) => { setFiles(e.target.files); setFileLabel(e.target.files?.length ? `${e.target.files.length} file(s)` : ""); }} />
                <span>Choose files</span>
              </label>
              {fileLabel && <span className="hint" style={{ margin: 0 }}>{fileLabel}</span>}
            </div>
            <p className="hint" style={{ marginTop: 12 }}>
              Updating an existing site? Load its IPNS key{ipnsName && <span className="badge">redeploy mode</span>}:
              {" "}
              <label className="file" style={{ marginTop: 8 }}>
                <input type="file" onChange={(e) => e.target.files?.[0] && handleImportKey(e.target.files[0])} />
                <span>Load .ipns.key</span>
              </label>
            </p>
          </div>
        </Step>

        <Step n={2} state={s2} busy={busyStep === 2}>
          <div className="card">
            <h3>Pay &amp; store on Filecoin</h3>
            <p className="hint">Funds ~{MONTHS_RUNWAY} months of USDFC storage, then uploads. You confirm each transaction in your wallet.</p>
            <button className="btn btn-primary" disabled={!files || busy} onClick={handleStore}>
              {busyStep === 2 && <span className="spin" />}{busyStep === 2 ? "Working…" : "Pay & store"}
            </button>
            {rootCid && <Chip ok label="IPFS root" val={rootCid} onCopy={() => copy(rootCid)} />}
            {pieceCid && <Chip label="PieceCID" val={pieceCid} onCopy={() => copy(pieceCid)} />}
          </div>
        </Step>

        <Step n={3} state={s3} busy={busyStep === 3}>
          <div className="card">
            <h3>Publish to your IPNS name</h3>
            <p className="hint">Points your stable IPNS name at this version. No wallet transaction. New sites get a key file — save it.</p>
            <button className="btn" disabled={!rootCid || busy} onClick={handlePublishIpns}>
              {busyStep === 3 && <span className="spin" />}{ipnsKey ? "Republish to my IPNS name" : "Create IPNS name & publish"}
            </button>
            {ipnsName && <Chip ok label="ipns://" val={ipnsName} onCopy={() => copy(ipnsName)} />}
          </div>
        </Step>

        <Step n={4} state={s4} busy={busyStep === 4}>
          <div className="card">
            <h3>Point your ENS name at it <span className="hint" style={{ fontWeight: 400 }}>· one time</span></h3>
            <p className="hint">Only needed the first time. After this, redeploys stop at step 3.</p>
            <div className="row">
              <input className="input" placeholder="yourname.eth" value={ensName} onChange={(e) => setEnsName(e.target.value)} />
              <button className="btn btn-primary" disabled={!ipnsName || !ensName || busy} onClick={handleSetEns}>
                {busyStep === 4 && <span className="spin" />}Set ENS → IPNS
              </button>
            </div>
            {ensTx && (
              <Chip ok label="tx" val={ensTx} extra={
                <a href={`https://${ensName}.limo`} target="_blank" rel="noreferrer">open {ensName}.limo →</a>
              } onCopy={() => copy(ensTx)} />
            )}
          </div>
        </Step>
      </div>

      {status && <div className={`toast ${isErr ? "err" : ""}`}>{busy && !isErr && <span className="spin" />}{status}</div>}
    </>
  );
}

function Step({ n, state, busy, children }: { n: number; state: StepState; busy: boolean; children: React.ReactNode }) {
  return (
    <div className={`step ${state}`}>
      <div className="rail">
        <div className="node">{busy ? <span className="spin" /> : state === "done" ? "✓" : n}</div>
        <div className="line" />
      </div>
      <div style={{ paddingBottom: 14 }}>{children}</div>
    </div>
  );
}

function Chip({ label, val, onCopy, ok, extra }: { label: string; val: string; onCopy: () => void; ok?: boolean; extra?: React.ReactNode }) {
  return (
    <div className={`chip ${ok ? "ok" : ""}`}>
      <span className="label">{label}</span>
      <span className="val">{val}</span>
      <span className="copy" title="Copy" onClick={onCopy}>⧉</span>
      {extra && <span style={{ marginLeft: 6 }}>{extra}</span>}
    </div>
  );
}
