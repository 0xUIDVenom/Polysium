/**
 * Official Hyperliquid and Kinetiq marks are trademarks.
 * Set VITE_USE_PARTNER_LOGOS=false to swap them for monograms.
 */
export const USE_PARTNER_LOGOS =
  String(import.meta.env.VITE_USE_PARTNER_LOGOS ?? "false").toLowerCase() === "true";
