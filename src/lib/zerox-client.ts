/** Browser calls to the same-origin /api/zerox proxy. No API key is sent. */
export async function fetchZeroEx(
  endpoint: string,
  params: Record<string, string | undefined>,
  signal?: AbortSignal,
): Promise<{ status: number; body: unknown }> {
  const search = new URLSearchParams({ endpoint });
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const response = await fetch(`/api/zerox?${search.toString()}`, {
    signal,
    headers: { accept: "application/json" },
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = { error: "The quote service returned an unreadable response." };
  }
  return { status: response.status, body };
}
