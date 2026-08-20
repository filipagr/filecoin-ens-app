"use client";

import { WagmiProvider, createConfig, http, fallback } from "wagmi";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { filecoinMainnet, mainnet } from "../lib/chains";

// Two chains: Filecoin mainnet for storage payments, Ethereum mainnet for ENS.
export const wagmiConfig = createConfig({
  chains: [filecoinMainnet, mainnet],
  connectors: [injected()],
  transports: {
    [filecoinMainnet.id]: http(),
    [mainnet.id]: fallback([
      http("https://cloudflare-eth.com"),
      http("https://eth.llamarpc.com"),
      http("https://rpc.ankr.com/eth"),
      http("https://1rpc.io/eth"),
    ]),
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
