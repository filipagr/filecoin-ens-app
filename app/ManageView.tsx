"use client";

import { useState, useEffect, useCallback } from "react";
import { useAccount, useSwitchChain } from "wagmi";
import type { EIP1193Provider } from "viem";
import { filecoinMainnet } from "../lib/chains";
import { makeSynapse, type SynapseClient } from "../lib/synapse";
import {
  loadDashboard, topUp, withdrawFunds, terminateDataset,
  type DashboardData, type DatasetInfo,
} from "../lib/manage";

function fmtId(id: bigint) {
  const s = id.toString();
  return s.length > 8 ? `…${s.slice(-6)}` : s;
}

function RunwayBar({ days }: { days: number | null }) {
  if (days === null) return <span style={{ color: "var(--text-3)", fontSize: 12 }}>No active storage</span>;
  const pct = Math.min(100, (days / 365) * 100);
  const color = days < 14 ? "var(--red)" : days < 30 ? "var(--amber)" : "var(--green)";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
        <span style={{ color }}>{days} days remaining</span>
        <span style={{ color: "var(--text-3)" }}>/ 365 day scale</span>
      </div>
      <div style={{ height: 4, borderRadius: 2, background: "var(--surface-3)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 2, transition: "width .4s" }} />
      </div>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div style={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "var(--r-lg)", padding: "14px 16px" }}>
      <div style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em", color: "var(--text)" }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: "var(--text-3)", marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

function DatasetRow({
  ds, onTerminate, terminating,
}: {
  ds: DatasetInfo;
  onTerminate: (id: bigint) => void;
  terminating: boolean;
}) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 12,
      padding: "12px 16px", borderBottom: "1px solid var(--border)",
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5, color: "var(--text)" }}>
            Dataset {fmtId(ds.dataSetId)}
          </span>
          <span style={{
            fontSize: 11, fontWeight: 500, padding: "2px 7px", borderRadius: 4,
            background: ds.isTerminated ? "var(--red-dim)" : ds.isLive ? "var(--green-dim)" : "var(--surface-3)",
            color: ds.isTerminated ? "var(--red)" : ds.isLive ? "var(--green)" : "var(--text-3)",
            border: `1px solid ${ds.isTerminated ? "var(--red-border)" : ds.isLive ? "var(--green-border)" : "var(--border)"}`,
          }}>
            {ds.isTerminated ? "Terminated" : ds.isLive ? "Active" : "Inactive"}
          </span>
        </div>
        <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 3 }}>
          {ds.pieceCount} piece{ds.pieceCount !== 1 ? "s" : ""}
          {ds.source && ds.source !== "filecoin-ens-app" && ` · ${ds.source}`}
        </div>
      </div>

      {!ds.isTerminated && (
        confirming ? (
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "var(--text-2)" }}>Terminate and delete all files?</span>
            <button className="btn" style={{ fontSize: 12, padding: "5px 10px", color: "var(--red)", borderColor: "var(--red-border)" }}
              disabled={terminating}
              onClick={() => { onTerminate(ds.dataSetId); setConfirming(false); }}>
              {terminating ? "…" : "Yes, terminate"}
            </button>
            <button className="btn btn-ghost" style={{ fontSize: 12 }} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        ) : (
          <button className="btn btn-ghost" style={{ fontSize: 12, color: "var(--text-3)" }}
            onClick={() => setConfirming(true)}>
            Terminate
          </button>
        )
      )}
    </div>
  );
}

function InlineForm({
  title, hint, label, placeholder, max, onSubmit, busy,
}: {
  title: string; hint: string; label: string; placeholder: string;
  max?: string; onSubmit: (val: string) => void; busy: boolean;
}) {
  const [val, setVal] = useState("");
  return (
    <div style={{
      background: "var(--surface-2)", border: "1px solid var(--border-mid)",
      borderRadius: "var(--r-lg)", padding: "16px 18px", marginTop: 12,
    }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 12.5, color: "var(--text-2)", marginBottom: 12 }}>{hint}</div>
      <div className="row">
        <div style={{ position: "relative", flex: 1 }}>
          <input
            className="input" type="number" min="0" step="0.01"
            placeholder={placeholder} value={val}
            onChange={(e) => setVal(e.target.value)}
            style={{ paddingRight: max ? 52 : 12 }}
          />
          {max && (
            <button
              style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", fontSize: 11, color: "var(--accent-2)", background: "none", border: "none", cursor: "pointer", padding: "2px 4px" }}
              onClick={() => setVal(max)}>
              MAX
            </button>
          )}
        </div>
        <span style={{ fontSize: 12.5, color: "var(--text-3)", whiteSpace: "nowrap" }}>USDFC</span>
        <button className="btn btn-primary" disabled={!val || Number(val) <= 0 || busy}
          onClick={() => { onSubmit(val); setVal(""); }}>
          {busy ? <span className="spin" /> : null}{label}
        </button>
      </div>
    </div>
  );
}

export function ManageView({ connector }: { connector: any }) {
  const { address, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();

  const [synapse, setSynapse] = useState<SynapseClient | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showTopUp, setShowTopUp] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [busyAction, setBusyAction] = useState<"topup" | "withdraw" | `terminate-${string}` | null>(null);
  const [txHash, setTxHash] = useState("");

  const onFilecoin = chainId === filecoinMainnet.id;

  const initSynapse = useCallback(async () => {
    if (!connector || !address || !onFilecoin) return null;
    try {
      const provider = (await connector.getProvider()) as EIP1193Provider;
      return await makeSynapse(provider, address, filecoinMainnet);
    } catch { return null; }
  }, [connector, address, onFilecoin]);

  const reload = useCallback(async () => {
    setLoading(true); setError(""); setTxHash("");
    try {
      const s = await initSynapse();
      if (!s) return;
      setSynapse(s);
      setDashboard(await loadDashboard(s));
    } catch (e: any) {
      setError(e?.message ?? "Failed to load dashboard");
    } finally { setLoading(false); }
  }, [initSynapse]);

  useEffect(() => { if (onFilecoin && address) reload(); }, [address, chainId]);

  async function handleTopUp(amount: string) {
    if (!synapse) return;
    setBusyAction("topup");
    try {
      const hash = await topUp(synapse, amount);
      setTxHash(hash); setShowTopUp(false);
      await reload();
    } catch (e: any) { setError(e?.message ?? "Top-up failed"); }
    finally { setBusyAction(null); }
  }

  async function handleWithdraw(amount: string) {
    if (!synapse) return;
    setBusyAction("withdraw");
    try {
      const hash = await withdrawFunds(synapse, amount);
      setTxHash(hash); setShowWithdraw(false);
      await reload();
    } catch (e: any) { setError(e?.message ?? "Withdrawal failed"); }
    finally { setBusyAction(null); }
  }

  async function handleTerminate(dataSetId: bigint) {
    if (!synapse) return;
    const key = `terminate-${dataSetId}` as const;
    setBusyAction(key);
    try {
      const hash = await terminateDataset(synapse, dataSetId);
      setTxHash(hash);
      await reload();
    } catch (e: any) { setError(e?.message ?? "Termination failed"); }
    finally { setBusyAction(null); }
  }

  if (!onFilecoin) {
    return (
      <div style={{ textAlign: "center", padding: "60px 0" }}>
        <p style={{ color: "var(--text-2)", fontSize: 13.5, marginBottom: 16 }}>
          Switch to Filecoin mainnet to manage your storage.
        </p>
        <button className="btn btn-primary" onClick={() => switchChainAsync({ chainId: filecoinMainnet.id })}>
          Switch to Filecoin
        </button>
      </div>
    );
  }

  if (loading && !dashboard) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "48px 0", color: "var(--text-3)", fontSize: 13 }}>
        <span className="spin" style={{ borderTopColor: "var(--text-3)", borderColor: "var(--border)" }} />
        Loading your storage account…
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

      {/* ── Account stats ── */}
      {dashboard && (
        <>
          {/* Runway warning */}
          {dashboard.runwayDays !== null && dashboard.runwayDays < 30 && (
            <div style={{
              display: "flex", gap: 10, alignItems: "flex-start",
              background: dashboard.runwayDays < 14 ? "var(--red-dim)" : "rgba(245,158,11,0.08)",
              border: `1px solid ${dashboard.runwayDays < 14 ? "var(--red-border)" : "rgba(245,158,11,0.3)"}`,
              borderRadius: "var(--r-lg)", padding: "12px 16px", fontSize: 13,
            }}>
              <span style={{ fontSize: 16, lineHeight: 1 }}>{dashboard.runwayDays < 14 ? "⚠" : "!"}</span>
              <div>
                <strong style={{ color: dashboard.runwayDays < 14 ? "var(--red)" : "var(--amber)", fontWeight: 600 }}>
                  {dashboard.runwayDays < 14 ? "Storage expiring soon" : "Low runway"}
                </strong>
                <span style={{ color: "var(--text-2)", marginLeft: 6 }}>
                  Your sites will go offline in {dashboard.runwayDays} days. Top up to keep them live.
                </span>
              </div>
            </div>
          )}

          {/* Stat cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
            <StatCard label="Total deposited" value={`${dashboard.funds} USDFC`} />
            <StatCard label="Available to withdraw" value={`${dashboard.available} USDFC`} />
            <StatCard label="Locked in storage" value={`${dashboard.locked} USDFC`} />
            <StatCard label="Burn rate" value={`${dashboard.ratePerMonth} USDFC`} sub="per month" />
          </div>

          {/* Runway bar */}
          <div style={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "var(--r-lg)", padding: "14px 16px" }}>
            <div style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>Storage runway</div>
            <RunwayBar days={dashboard.runwayDays} />
          </div>

          {/* Action buttons */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-primary" onClick={() => { setShowTopUp((v) => !v); setShowWithdraw(false); }}>
              {showTopUp ? "Cancel" : "Top up storage"}
            </button>
            <button className="btn" onClick={() => { setShowWithdraw((v) => !v); setShowTopUp(false); }}
              disabled={parseFloat(dashboard.available) <= 0}>
              {showWithdraw ? "Cancel" : "Withdraw USDFC"}
            </button>
            <button className="btn btn-ghost" onClick={reload} disabled={loading}>
              {loading ? <span className="spin" style={{ borderTopColor: "var(--text-3)", borderColor: "var(--border)" }} /> : "↻"} Refresh
            </button>
          </div>

          {showTopUp && (
            <InlineForm
              title="Top up storage"
              hint="Adds USDFC to your payments account, extending your storage runway. Your wallet must be on Filecoin mainnet."
              label="Deposit"
              placeholder="e.g. 10.00"
              onSubmit={handleTopUp}
              busy={busyAction === "topup"}
            />
          )}

          {showWithdraw && (
            <InlineForm
              title="Withdraw USDFC"
              hint="Withdraws unlocked funds back to your wallet. Locked funds (held in active storage deals) cannot be withdrawn until those deals are terminated and settled."
              label="Withdraw"
              placeholder="e.g. 5.00"
              max={dashboard.available}
              onSubmit={handleWithdraw}
              busy={busyAction === "withdraw"}
            />
          )}

          {/* Dataset list */}
          <div>
            <div style={{ fontSize: 12, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 10 }}>
              Storage datasets · {dashboard.datasets.length}
            </div>
            {dashboard.datasets.length === 0 ? (
              <div style={{ color: "var(--text-3)", fontSize: 13, padding: "20px 0" }}>No datasets found.</div>
            ) : (
              <div style={{ border: "1px solid var(--border)", borderRadius: "var(--r-lg)", overflow: "hidden" }}>
                {dashboard.datasets.map((ds) => (
                  <DatasetRow
                    key={ds.dataSetId.toString()}
                    ds={ds}
                    onTerminate={handleTerminate}
                    terminating={busyAction === `terminate-${ds.dataSetId}`}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Terminate note */}
          {dashboard.datasets.some(d => !d.isTerminated) && (
            <p style={{ fontSize: 12, color: "var(--text-3)", lineHeight: 1.6 }}>
              Terminating a dataset removes all stored files and stops payments to the storage provider.
              Locked funds are released after settlement (up to ~30 days) and can then be withdrawn.
              Your ENS name will continue to resolve but the content will become unreachable.
            </p>
          )}
        </>
      )}

      {/* Status messages */}
      {error && (
        <div className="toast err">
          <span className="toast-dot" />
          {error}
        </div>
      )}
      {txHash && (
        <div className="toast">
          <span className="toast-dot" />
          Transaction submitted · <span style={{ fontFamily: "monospace", fontSize: 12 }}>{txHash.slice(0, 10)}…{txHash.slice(-6)}</span>
        </div>
      )}
    </div>
  );
}
