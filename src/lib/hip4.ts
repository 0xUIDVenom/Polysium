/** HIP-4 mirror helpers. No network, no keys, no signing. */
import { encodeFunctionData } from "viem";

export const HL_INFO = "https://api.hyperliquid.xyz/info";
/** Live PolysiumExchange on Elysium. HIP-4 approvals spend to this address only. */
export const HIP4_EXCHANGE = "0x0888f39239835bc91ec82a70f74dd6dff9a073fe" as const;
export const HIP4_SEED = 40_000_000n;
export const HIP4_CAP = 400_000_000n;
export const WAD = 10n ** 18n;
export const MIN_PRICE_WAD = 10n ** 16n;
export const MAX_PRICE_WAD = 99n * 10n ** 16n;
/** PolysiumExchange.MIN_RESERVE. A binary seed reverts Depth below this. */
export const MIN_RESERVE = 1_000_000n;
export const STATUS_OPEN = 0;
export const SETTLE_FRACTION_ONE = 1_000_000;

export const HIP4_KINDS = ["recurring-priceBinary", "binaryPrice", "priceTouch"] as const;
export type Hip4Kind = (typeof HIP4_KINDS)[number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type Hip4MirrorRecord = {
  hlOutcome: number;
  polysiumId: number | null;
  descriptionSnapshot: string;
  venue: string | null;
  kind: Hip4Kind;
  mirroredAt: string;
};

export type RawOutcome = {
  outcome: number;
  name: string;
  description: string;
  venue?: string | null;
};

/** Split `key:value|key:value` on the first colon of each pair. A pair with no colon rejects the whole string, matching Hyperliquid. */
export function parseDescription(description: string): Record<string, string> | null {
  if (description === "") return {};
  const fields: Record<string, string> = {};
  for (const part of description.split("|")) {
    const colon = part.indexOf(":");
    if (colon === -1) return null;
    const key = part.slice(0, colon);
    if (!key || Object.prototype.hasOwnProperty.call(fields, key)) return null;
    fields[key] = part.slice(colon + 1);
  }
  return fields;
}

/** Side 0 (Yes) is `#${10N}`. Side 1 is `#${10N+1}`. */
export function midKey(outcomeId: number, side: 0 | 1): string {
  return `#${outcomeId * 10 + side}`;
}

export function classifyOutcome(outcome: { name: string; description: string }): { kind: Hip4Kind; fields: Record<string, string> } | null {
  const fields = parseDescription(outcome.description);
  if (!fields) return null;
  if (outcome.name === "Recurring" && fields.class === "priceBinary" && fields.underlying === "HYPE") {
    return { kind: "recurring-priceBinary", fields };
  }
  if (outcome.name === "template:binaryPrice" && fields.perp === "HYPE") {
    return { kind: "binaryPrice", fields };
  }
  if (outcome.name === "template:priceTouch" && fields.perp === "HYPE") {
    return { kind: "priceTouch", fields };
  }
  return null;
}

type Clock = { year: number; month: number; day: number; hour: number; minute: number };

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** YYYYMMDD-HHMM in UTC. Rejects impossible calendar days, not only out-of-range digits. */
export function parseHlTime(value: string): Clock | null {
  if (!/^\d{8}-\d{4}$/.test(value)) return null;
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(value);
  if (!match) return null;
  const clock: Clock = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  };
  if (clock.month < 1 || clock.month > 12 || clock.day < 1) return null;
  if (clock.day > daysInMonth(clock.year, clock.month)) return null;
  if (clock.hour > 23 || clock.minute > 59) return null;
  const instant = new Date(Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute));
  if (
    instant.getUTCFullYear() !== clock.year ||
    instant.getUTCMonth() !== clock.month - 1 ||
    instant.getUTCDate() !== clock.day ||
    instant.getUTCHours() !== clock.hour ||
    instant.getUTCMinutes() !== clock.minute
  ) {
    return null;
  }
  return clock;
}

export function endTimeUnix(value: string): number | null {
  const clock = parseHlTime(value);
  if (!clock) return null;
  return Math.floor(Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute) / 1000);
}

function deadlineRaw(kind: Hip4Kind, fields: Record<string, string>): string | null {
  const raw = kind === "recurring-priceBinary" ? fields.expiry : fields.time;
  if (!raw || !parseHlTime(raw)) return null;
  return raw;
}

function strikeRaw(kind: Hip4Kind, fields: Record<string, string>): string | null {
  const raw = kind === "binaryPrice" ? fields.threshold : kind === "priceTouch" ? fields.target : fields.targetPrice;
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return null;
  return raw;
}

export function hip4Question(kind: Hip4Kind, fields: Record<string, string>): string | null {
  const asset = kind === "recurring-priceBinary" ? fields.underlying : fields.perp;
  const strike = strikeRaw(kind, fields);
  const when = deadlineRaw(kind, fields);
  const clock = when ? parseHlTime(when) : null;
  if (!asset || !strike || !clock) return null;
  const time = `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`;
  const date = `${MONTHS[clock.month - 1]} ${clock.day}, ${clock.year}`;
  if (kind === "priceTouch") return `Will ${asset} touch $${strike} by ${time} UTC on ${date}?`;
  return `Will ${asset} be at or above $${strike} at ${time} UTC on ${date}?`;
}

export function mirrorRules(description: string, hlOutcome: number): string {
  return `${description} Mirrors Hyperliquid HIP-4 outcome #${hlOutcome}. YES iff the HL outcome settles to settleFraction 1.`;
}

const RULES_MARKER = " Mirrors Hyperliquid HIP-4 outcome #";

/** The description copied into marketRules. Null when the rules were not written by this mirror. */
export function descriptionFromRules(rules: string): string | null {
  const index = rules.indexOf(RULES_MARKER);
  if (index <= 0) return null;
  return rules.slice(0, index);
}

export function resolutionSource(hlOutcome: number): string {
  return `POST ${HL_INFO} {"type":"settledOutcome","outcome":${hlOutcome}}`;
}

/** Decimal string to 1e18 wad. More than 18 fractional digits round half up. */
export function decimalToWad(raw: string): bigint | null {
  const text = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, frac = ""] = text.split(".");
  const head = (frac + "0".repeat(18)).slice(0, 18);
  let wad = BigInt(whole) * WAD + BigInt(head || "0");
  if (frac.length > 18 && frac[18] !== undefined && frac[18] >= "5") wad += 1n;
  return wad;
}

/**
 * Reserves a binary createMarket would write. Null when the contract reverts
 * BadPrice or Depth. Floor division matches MulDiv.mulDiv for these sizes.
 */
export function binarySeedReserves(opening: bigint, seed = HIP4_SEED): { yes: bigint; no: bigint } | null {
  if (opening < MIN_PRICE_WAD || opening > MAX_PRICE_WAD) return null;
  const noPrice = WAD - opening;
  if (noPrice < MIN_PRICE_WAD) return null;
  const low = opening < noPrice ? opening : noPrice;
  const yes = (seed * low) / opening;
  const no = (seed * low) / noPrice;
  if (yes < MIN_RESERVE || no < MIN_RESERVE || yes > seed || no > seed) return null;
  return { yes, no };
}

function lowestOpening(): bigint {
  let lo = MIN_PRICE_WAD;
  let hi = WAD / 2n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (binarySeedReserves(mid)) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}

function highestOpening(): bigint {
  let lo = WAD / 2n;
  let hi = MAX_PRICE_WAD;
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    if (binarySeedReserves(mid)) lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}

/** Tightest Yes price a $40 binary seed can open. About 2.44% to 97.56%. */
export const OPENING_MIN_WAD = lowestOpening();
export const OPENING_MAX_WAD = highestOpening();

/** Yes mid clamped into the range createMarket accepts for this seed. */
export function openingPriceWad(yesMid: string): bigint | null {
  const wad = decimalToWad(yesMid);
  if (wad === null) return null;
  if (wad < OPENING_MIN_WAD) return OPENING_MIN_WAD;
  if (wad > OPENING_MAX_WAD) return OPENING_MAX_WAD;
  return wad;
}

/** True when the raw Yes mid is outside the seed range, so clamping would misprice it. */
export function farOtmMid(yesMid: string): boolean {
  const wad = decimalToWad(yesMid);
  if (wad === null) return false;
  return wad < OPENING_MIN_WAD || wad > OPENING_MAX_WAD;
}

export function mirrorCreateEnabled(kind: Hip4Kind): boolean {
  return kind === "recurring-priceBinary" || kind === "binaryPrice";
}

const erc20ApproveAbi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

/** USDC approve whose spender is HIP4_EXCHANGE. Callers cannot pass a different spender. */
export function seedApproveCalldata(): `0x${string}` {
  return encodeFunctionData({
    abi: erc20ApproveAbi,
    functionName: "approve",
    args: [HIP4_EXCHANGE, HIP4_SEED],
  });
}

/** Nearest cent. 0.74 -> 74. */
export function midCents(yesMid: string): number | null {
  const wad = decimalToWad(yesMid);
  if (wad === null) return null;
  return Number((wad * 100n + WAD / 2n) / WAD);
}

export type CreateMarketParams = {
  hlOutcome: number;
  kind: Hip4Kind;
  venue: string | null;
  description: string;
  question: string;
  marketRules: string;
  resolutionSource: string;
  endTime: number;
  openingPriceWad: string;
  outcomes: ["Yes", "No"];
  scalar: false;
  seed: string;
  cap: string;
  category: "crypto";
  tag: "HYPE";
  appUrl: string | null;
  /** Raw Yes mid sits outside the seed range. Do not open it at the clamped price. */
  farOtm: boolean;
};

export function createMarketParams(outcome: RawOutcome, yesMid: string | undefined): CreateMarketParams | null {
  const classified = classifyOutcome(outcome);
  if (!classified) return null;
  const question = hip4Question(classified.kind, classified.fields);
  const when = deadlineRaw(classified.kind, classified.fields);
  const end = when ? endTimeUnix(when) : null;
  const price = yesMid === undefined ? null : openingPriceWad(yesMid);
  if (!question || end === null || price === null) return null;
  const venue = outcome.venue ?? null;
  return {
    hlOutcome: outcome.outcome,
    kind: classified.kind,
    venue,
    description: outcome.description,
    question,
    marketRules: mirrorRules(outcome.description, outcome.outcome),
    resolutionSource: resolutionSource(outcome.outcome),
    endTime: end,
    openingPriceWad: price.toString(),
    outcomes: ["Yes", "No"],
    scalar: false,
    seed: HIP4_SEED.toString(),
    cap: HIP4_CAP.toString(),
    category: "crypto",
    tag: "HYPE",
    appUrl: hyperliquidOutcomeUrl({ kind: classified.kind, venue, fields: classified.fields }),
    farOtm: yesMid !== undefined && farOtmMid(yesMid),
  };
}

export function mirrorSchedule(kind: Hip4Kind, description: string): { question: string; endTime: number } | null {
  const fields = parseDescription(description);
  if (!fields) return null;
  const question = hip4Question(kind, fields);
  const when = kind === "recurring-priceBinary" ? fields.expiry : fields.time;
  const endTime = when ? endTimeUnix(when) : null;
  if (!question || endTime === null) return null;
  return { question, endTime };
}

export type TaggedMarket = { id: number; question: string; endTime: number; status: number };

/** Same question and end time already on the exchange. Create must not add another. */
export function duplicateMarket(rows: TaggedMarket[], question: string, endTime: number): TaggedMarket | null {
  return rows.find((row) => row.id >= 0 && row.question === question && row.endTime === endTime) ?? null;
}

/**
 * A summary(id) read may enable settle, void, settleScalar, or closeMarket only
 * when it is the targeted market: same id, same question, same end time, still open.
 */
export function confirmMirrorRead(input: {
  read: TaggedMarket;
  targetId: number;
  question: string;
  endTime: number;
  blockTime: number;
  action: "resolve" | "close";
}): boolean {
  if (input.read.id !== input.targetId) return false;
  if (input.read.question !== input.question) return false;
  if (input.read.endTime !== input.endTime) return false;
  if (input.read.status !== STATUS_OPEN) return false;
  if (input.action === "close") return input.blockTime < input.read.endTime;
  return input.blockTime >= input.read.endTime;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function utcPhrase(value: string): string | null {
  const clock = parseHlTime(value);
  if (!clock) return null;
  const suffix = clock.hour >= 12 ? "PM" : "AM";
  const hour = clock.hour % 12 || 12;
  const minute = String(clock.minute).padStart(2, "0");
  return `${MONTHS[clock.month - 1]} ${clock.day} at ${hour}:${minute} ${suffix} UTC`;
}

function recurringDateSlug(value: string): string | null {
  const clock = parseHlTime(value);
  if (!clock) return null;
  const month = MONTHS[clock.month - 1].toLowerCase();
  const day = String(clock.day).padStart(2, "0");
  const hm = `${String(clock.hour).padStart(2, "0")}${String(clock.minute).padStart(2, "0")}`;
  return `${month}-${day}-${hm}`;
}

/**
 * Hyperliquid's outcome URL, from app.hyperliquid.xyz `gO` / `wO` / `Pk`
 * (bundle index-D2cidLTB, config-DlXJQAsZ) and indexed pages such as
 * `/outcomes/hype-above-62196-yes-dec-08-0600` and
 * `/outcomes/out:hype-touches-100-by-dec-1-at-1200-am-utc-yes`.
 * Returns null when the kind is not one of those verified shapes.
 */
export function hyperliquidOutcomeUrl(input: { kind: Hip4Kind; venue: string | null; fields: Record<string, string> }): string | null {
  let body: string | null = null;
  if (input.kind === "recurring-priceBinary") {
    const date = input.fields.expiry ? recurringDateSlug(input.fields.expiry) : null;
    if (!input.fields.underlying || !input.fields.targetPrice || !date) return null;
    body = slugify(`${input.fields.underlying} above ${input.fields.targetPrice}-Yes-${date}`);
  } else if (input.kind === "binaryPrice") {
    const time = input.fields.time ? utcPhrase(input.fields.time) : null;
    if (!input.fields.perp || !input.fields.threshold || !time) return null;
    body = slugify(`${input.fields.perp} above ${input.fields.threshold} on ${time}?-Yes`);
  } else if (input.kind === "priceTouch") {
    const time = input.fields.time ? utcPhrase(input.fields.time) : null;
    if (!input.fields.perp || !input.fields.target || !time) return null;
    body = slugify(`${input.fields.perp} touches ${input.fields.target} by ${time}-Yes`);
  }
  if (!body) return null;
  const venue = input.venue?.trim();
  const slug = venue ? `${slugify(venue)}:${body}` : body;
  return `https://app.hyperliquid.xyz/outcomes/${slug}`;
}

export type SettlementAction =
  | { kind: "settle"; winner: 0 | 1 }
  | { kind: "settleScalar"; fraction: number }
  | { kind: "void" };

function parseDecimal(raw: string): { num: bigint; scale: bigint } | null {
  const text = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, frac = ""] = text.split(".");
  const scale = 10n ** BigInt(frac.length);
  const num = BigInt(whole) * scale + (frac === "" ? 0n : BigInt(frac));
  return { num, scale };
}

function equalsInteger(raw: string, target: bigint): boolean {
  const parsed = parseDecimal(raw);
  if (!parsed || parsed.scale === 0n) return false;
  return parsed.num === target * parsed.scale;
}

/** Scale a 0..1 decimal onto Polysium's 1_000_000 settle fraction. Null when it is not in range. */
export function scalarFraction(raw: string): number | null {
  const parsed = parseDecimal(raw);
  if (!parsed || parsed.scale === 0n) return null;
  const scaled = (parsed.num * BigInt(SETTLE_FRACTION_ONE) + parsed.scale / 2n) / parsed.scale;
  if (scaled > BigInt(SETTLE_FRACTION_ONE)) return null;
  return Number(scaled);
}

/**
 * Fraction 1 settles Yes (outcome 0). Fraction 0 settles No (outcome 1).
 * Anything else voids a binary. A scalar market uses settleScalar, because settle() reverts when scalar is set.
 */
export function mapSettlement(settleFraction: string, scalar: boolean): SettlementAction {
  if (scalar) {
    const fraction = scalarFraction(settleFraction);
    if (fraction === null) return { kind: "void" };
    return { kind: "settleScalar", fraction };
  }
  if (equalsInteger(settleFraction, 1n)) return { kind: "settle", winner: 0 };
  if (equalsInteger(settleFraction, 0n)) return { kind: "settle", winner: 1 };
  return { kind: "void" };
}

export function settledDescription(settled: unknown): string | null {
  if (!settled || typeof settled !== "object") return null;
  const spec = (settled as { spec?: { description?: unknown } }).spec;
  if (!spec || typeof spec.description !== "string") return null;
  return spec.description;
}

export function settledFraction(settled: unknown): string | null {
  if (!settled || typeof settled !== "object") return null;
  const value = (settled as { settleFraction?: unknown }).settleFraction;
  if (typeof value === "string" || typeof value === "number") return String(value);
  return null;
}

export type GuardFailure = "before-end" | "hl-unsettled" | "description-mismatch";

export function resolveGuards(input: {
  blockTime: number;
  endTime: number;
  settled: unknown;
  description: string | null;
  snapshot: string;
}): { ok: true } | { ok: false; failures: GuardFailure[] } {
  const failures: GuardFailure[] = [];
  if (!(input.blockTime >= input.endTime)) failures.push("before-end");
  if (input.settled == null) failures.push("hl-unsettled");
  if (input.description !== input.snapshot) failures.push("description-mismatch");
  return failures.length === 0 ? { ok: true } : { ok: false, failures };
}

/** priceTouch can settle on HL before endTime. closeMarket pulls our endTime forward so settle is not early. */
export function showCloseMarket(kind: string, settled: unknown): boolean {
  return kind === "priceTouch" && settled != null;
}

export function closeMarketAllowed(input: {
  kind: string;
  blockTime: number;
  endTime: number;
  settled: unknown;
  description: string | null;
  snapshot: string;
}): boolean {
  return showCloseMarket(input.kind, input.settled) && input.description === input.snapshot && input.blockTime < input.endTime;
}

export function mirrorAppUrl(record: Pick<Hip4MirrorRecord, "kind" | "venue" | "descriptionSnapshot">): string | null {
  const fields = parseDescription(record.descriptionSnapshot);
  if (!fields) return null;
  return hyperliquidOutcomeUrl({ kind: record.kind, venue: record.venue, fields });
}

export function deploymentSlug(hlOutcome: number): string {
  return `hip4-${hlOutcome}`;
}
