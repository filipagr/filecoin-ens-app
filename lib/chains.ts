import { defineChain } from "viem";
import { sepolia } from "viem/chains";

/**
 * Filecoin Calibration testnet (FEVM). This is where USDFC storage payments
 * happen. ENS lives on Ethereum (Sepolia for testing), so the user's wallet
 * operates on BOTH chains and switches between them during the flow.
 */
export const filecoinCalibration = defineChain({
  id: 314159,
  name: "Filecoin Calibration",
  nativeCurrency: { name: "tFIL", symbol: "tFIL", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://api.calibration.node.glif.io/rpc/v1"] },
  },
  blockExplorers: {
    default: { name: "Filfox", url: "https://calibration.filfox.info/en" },
  },
  testnet: true,
});

export { sepolia };

// USDFC token on Calibration. Confirm the current address in the Filecoin
// Onchain Cloud docs before mainnet/production use.
export const USDFC_CALIBRATION = "0xb3042734b608a1B16e9e86B374A3f3e389B4cDf0";
