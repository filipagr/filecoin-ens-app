import { mainnet as synapseMainnet, calibration as synapseCalibration } from "@filoz/synapse-core/chains";
import { mainnet } from "viem/chains";

/**
 * Use the SDK's chain objects directly — Synapse.create() does an identity
 * check and rejects a custom defineChain() even if the id matches.
 */
export const filecoinMainnet = synapseMainnet;
export const filecoinCalibration = synapseCalibration;

// ENS lives on Ethereum mainnet.
export { mainnet };

export const USDFC_MAINNET = "0x80B98d3aa09ffff255c3ba4A241111Ff1262F045";
export const USDFC_CALIBRATION = "0xb3042734b608a1B16e9e86B374A3f3e389B4cDf0";
