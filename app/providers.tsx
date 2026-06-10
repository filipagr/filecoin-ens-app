"use client";

import { WagmiProvider, createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { filecoinCalibration, sepolia } from "../lib/chains";

// Single wallet, two chains. The user signs USDFC/storage txs on Filecoin
// Calibration and the ENS setContenthash tx on Sepolia.
export const wagmiConfig = createConfig({
  chains: [filecoinCalibration, sepolia],
  connectors: [injected()],
  transports: {
    [filecoinCalibration.id]: http(),
    [sepolia.id]: http(),
  },
});

const queryClient = new QueryClient();

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
