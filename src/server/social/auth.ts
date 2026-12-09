import { createHash, randomBytes } from "node:crypto";
import { getAddress, isAddress, verifyMessage } from "viem";

export const OWNER = "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd";
export const SESSION_COOKIE = "polysium_session";
/** Short-lived cookie that must come back with the nonce. Stops a relayed signature. */
export const PRESESSION_COOKIE = "polysium_pre";
export const CHAIN_ID = 99901;
export const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
export const NONCE_MS = 10 * 60 * 1000;
export const EXPLORER_ADDRESS = "https://elysium.kinetiq.xyz/explorer/address/";

export function sameAddress(a: string, b: string): boolean {
  if (!isAddress(a) || !isAddress(b)) return false;
  return getAddress(a) === getAddress(b);
}

export function explorerAddress(address: string): string {
  const checksum = isAddress(address) ? getAddress(address) : address;
  return `${EXPLORER_ADDRESS}${checksum}`;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newNonce(): string {
  return randomBytes(16).toString("hex");
}

export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

/** EIP-4361 (Sign-In with Ethereum). `domain` and `uri` are the request host. */
export function buildSignInMessage(input: {
  domain: string;
  address: string;
  uri: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  chainId?: number;
}): string {
  const chainId = input.chainId ?? CHAIN_ID;
  return [
    `${input.domain} wants you to sign in with your Ethereum account:`,
    input.address,
    "",
    "Sign in to Polysium.",
    "",
    `URI: ${input.uri}`,
    "Version: 1",
    `Chain ID: ${chainId}`,
    `Nonce: ${input.nonce}`,
    `Issued At: ${input.issuedAt}`,
    `Expiration Time: ${input.expirationTime}`,
  ].join("\n");
}

export type SignInFields = {
  domain: string;
  address: string;
  uri: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  chainId: number;
};

export function parseSignInMessage(message: string): SignInFields | null {
  const lines = message.split("\n");
  const domain = lines[0]?.replace(/ wants you to sign in with your Ethereum account:$/, "") ?? "";
  const address = lines[1] ?? "";
  const nonce = message.match(/^Nonce: ([a-f0-9]{32})$/m)?.[1] ?? "";
  const issuedAt = message.match(/^Issued At: (.+)$/m)?.[1] ?? "";
  const expirationTime = message.match(/^Expiration Time: (.+)$/m)?.[1] ?? "";
  const uri = message.match(/^URI: (\S+)$/m)?.[1] ?? "";
  const chain = message.match(/^Chain ID: (\d+)$/m)?.[1] ?? "";
  if (!domain || !isAddress(address) || !nonce || !issuedAt || !expirationTime || !uri || !chain)
    return null;
  if (!lines[0]?.endsWith(" wants you to sign in with your Ethereum account:")) return null;
  return { domain, address, uri, nonce, issuedAt, expirationTime, chainId: Number(chain) };
}

/** Reject a sign-in that was not issued for this host, chain, and time window. */
export function signInBindingError(
  parsed: SignInFields,
  host: string,
  nowMs: number,
): string | null {
  if (parsed.domain !== host) return "Sign-in was issued for a different site.";
  let uriHost = "";
  try {
    uriHost = new URL(parsed.uri).host;
  } catch {
    return "Sign the Polysium message.";
  }
  if (uriHost !== host) return "Sign-in was issued for a different site.";
  if (parsed.chainId !== CHAIN_ID) return "Sign the Polysium message.";
  const issued = Date.parse(parsed.issuedAt);
  const expires = Date.parse(parsed.expirationTime);
  if (!Number.isFinite(issued) || !Number.isFinite(expires))
    return "That sign-in expired. Try again.";
  if (
    issued > nowMs + 60_000 ||
    expires <= nowMs ||
    expires <= issued ||
    expires - issued > NONCE_MS
  ) {
    return "That sign-in expired. Try again.";
  }
  return null;
}

export function buildAdminMessage(input: {
  kind: "comment" | "call";
  id: string;
  hide: boolean;
  nonce: string;
}): string {
  return [
    "Polysium admin hide",
    `kind:${input.kind}`,
    `id:${input.id}`,
    `hide:${input.hide ? "1" : "0"}`,
    `nonce:${input.nonce}`,
  ].join("\n");
}

export function parseAdminMessage(message: string): {
  kind: "comment" | "call";
  id: string;
  hide: boolean;
  nonce: string;
} | null {
  const kind = message.match(/^kind:(comment|call)$/m)?.[1];
  const id = message.match(/^id:([a-z0-9_]+)$/m)?.[1] ?? "";
  const hide = message.match(/^hide:([01])$/m)?.[1];
  const nonce = message.match(/^nonce:([a-f0-9]{32})$/m)?.[1] ?? "";
  if ((kind !== "comment" && kind !== "call") || !id || (hide !== "0" && hide !== "1") || !nonce)
    return null;
  if (!message.startsWith("Polysium admin hide\n")) return null;
  return { kind, id, hide: hide === "1", nonce };
}

export async function signatureMatches(
  address: string,
  message: string,
  signature: string,
): Promise<boolean> {
  if (!isAddress(address) || !/^0x[0-9a-fA-F]+$/.test(signature)) return false;
  try {
    return await verifyMessage({
      address: getAddress(address),
      message,
      signature: signature as `0x${string}`,
    });
  } catch {
    return false;
  }
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return null;
}

/**
 * Rate-limit address. Vercel-only: Vercel overwrites `x-real-ip` and puts the
 * client first in `x-forwarded-for`. Off Vercel those headers are spoofable,
 * so this returns "unknown" and the limit is shared.
 */
export function clientIp(request: Request, env: NodeJS.ProcessEnv = process.env): string {
  if (!env.VERCEL) return "unknown";
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const candidate = real || forwarded;
  if (/^[0-9a-fA-F:.]+$/.test(candidate) && candidate.length <= 64) return candidate;
  return "unknown";
}

export function preSessionCookie(token: string, maxAgeSec: number, secure: boolean): string {
  const parts = [
    `${PRESESSION_COOKIE}=${token}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Strict",
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function sessionCookie(token: string, maxAgeSec: number, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
