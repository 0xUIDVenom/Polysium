const KEY = "polysium.ref";
const MONTH = 30 * 24 * 60 * 60 * 1000;

export function captureReferral(search: string) {
  if (typeof window === "undefined") return;
  const ref = new URLSearchParams(search).get("ref");
  if (!ref) return;
  const existing = window.localStorage.getItem(KEY);
  if (existing) {
    try {
      const parsed = JSON.parse(existing) as { exp?: number };
      if ((parsed.exp ?? 0) > Date.now()) return;
    } catch {
      /* replace a broken value */
    }
  }
  window.localStorage.setItem(KEY, JSON.stringify({ ref, exp: Date.now() + MONTH }));
}

export function storedReferral(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) || "null") as { ref?: string; exp?: number } | null;
    if (!parsed?.ref || (parsed.exp ?? 0) < Date.now()) return null;
    return parsed.ref;
  } catch {
    return null;
  }
}
