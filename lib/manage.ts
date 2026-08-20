"use client";

import { parseUnits } from "viem";
import type { SynapseClient } from "./synapse";

const EPOCHS_PER_DAY = 2880;
const MAX_U256 = BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff");

export function fmt18(n: bigint, decimals = 4): string {
  return (Number(n) / 1e18).toFixed(decimals);
}

export type DatasetInfo = {
  dataSetId: bigint;
  isLive: boolean;
  isTerminated: boolean;
  pieceCount: number;
  source?: string;
};

export type DashboardData = {
  funds: string;        // total deposited USDFC
  available: string;    // withdrawable now
  locked: string;       // committed to payment rails
  ratePerMonth: string; // USDFC/month burn rate
  runwayDays: number | null; // null = no active storage / infinite
  datasets: DatasetInfo[];
};

export async function loadDashboard(synapse: SynapseClient): Promise<DashboardData> {
  const [summary, datasets] = await Promise.all([
    synapse.payments.accountSummary(),
    synapse.storage.findDataSets().catch(() => [] as Awaited<ReturnType<typeof synapse.storage.findDataSets>>),
  ]);

  let runwayDays: number | null = null;
  if (summary.lockupRatePerEpoch > 0n && summary.runwayInEpochs < MAX_U256) {
    runwayDays = Math.floor(Number(summary.runwayInEpochs) / EPOCHS_PER_DAY);
  }

  return {
    funds: fmt18(summary.funds),
    available: fmt18(summary.availableFunds),
    locked: fmt18(summary.totalLockup),
    ratePerMonth: fmt18(summary.lockupRatePerMonth),
    runwayDays,
    datasets: datasets.map((ds) => ({
      dataSetId: ds.dataSetId,
      isLive: ds.isLive ?? false,
      isTerminated: (ds as any).pdpEndEpoch != null && (ds as any).pdpEndEpoch > 0n,
      pieceCount: Number((ds as any).activePieceCount ?? 0n),
      source: (ds as any).metadata?.source,
    })),
  };
}

export async function topUp(synapse: SynapseClient, amountUsdfc: string): Promise<`0x${string}`> {
  const amount = parseUnits(amountUsdfc, 18);
  return synapse.payments.deposit({ amount }) as Promise<`0x${string}`>;
}

export async function withdrawFunds(synapse: SynapseClient, amountUsdfc: string): Promise<`0x${string}`> {
  const amount = parseUnits(amountUsdfc, 18);
  return synapse.payments.withdraw({ amount }) as Promise<`0x${string}`>;
}

export async function terminateDataset(synapse: SynapseClient, dataSetId: bigint): Promise<`0x${string}`> {
  return synapse.storage.terminateDataSet({ dataSetId }) as Promise<`0x${string}`>;
}
