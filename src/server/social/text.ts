const PROFANITY = [
  "shit",
  "fuck",
  "fucking",
  "bitch",
  "asshole",
  "cunt",
  "nigger",
  "nigga",
  "faggot",
  "retard",
];

const LINK =
  /\b(?:(?:https?:\/\/|www\.)[^\s]+|[a-z0-9-]+\.(?:com|net|org|xyz|io|gg|finance|app|cash|link|me|co|info|biz)(?:\/[^\s]*)?)/gi;

export function hasProfanity(text: string): boolean {
  const lowered = text.toLowerCase();
  return PROFANITY.some((word) => new RegExp(`\\b${word}\\b`, "i").test(lowered));
}

/** Strip tags and active links. Returns a plain-text string or a rejection. */
function stripControls(input: string): string {
  let out = "";
  for (const char of input) {
    const code = char.charCodeAt(0);
    if (code === 9 || code === 10 || code === 13 || code >= 32) out += char;
  }
  return out;
}

export function sanitizeText(input: string, max: number): { text: string; error?: string } {
  let text = stripControls(String(input ?? ""));
  text = text.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ");
  text = text.replace(/<[^>]*>/g, " ");
  text = text.replace(/[<>]/g, "");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return { text: "", error: "Write something." };
  if (text.length > max) return { text: "", error: "That is too long." };
  text = text.replace(LINK, "[link removed]").replace(/\s+/g, " ").trim();
  if (!text || text === "[link removed]")
    return { text: "", error: "Write something besides a link." };
  if (hasProfanity(text)) return { text: "", error: "That wording can't be posted." };
  return { text };
}

export function cleanKey(input: string, max = 80): string {
  const text = String(input ?? "")
    .trim()
    .slice(0, max);
  if (!/^[a-zA-Z0-9:_.-]{1,80}$/.test(text)) return "";
  return text;
}
