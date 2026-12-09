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

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const DOT_TRICK = /\[\s*\.\s*\]|\(\s*\.\s*\)|\{\s*\.\s*\}|\[\s*dot\s*\]|\(\s*dot\s*\)|\s+dot\s+/gi;
const DOMAIN =
  /(?:https?:\/\/|www\.)\S+|\b(?!\d+(?:\.\d+)+\b)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*\.[a-z]{2,24}(?:\/\S*)?/gi;
/** Collapse "name . app" only when the label after the dot is a real TLD. */
const TLD =
  "com|app|io|xyz|net|org|fun|gg|co|me|finance|exchange|info|biz|dev|link|ly|cc|tv|ai|sh|top|site|online|club|live|news|pro|cash|market|click|crypto|eth|pw|tk|ml|ga|cf|gq|ws|network|trading|bet|world|page|money|trade|fi|uk|us|de";
const TLD_DOT = new RegExp(String.raw`\s*\.\s*(?=(?:${TLD})(?![a-z0-9]))`, "gi");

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

function neutralizeLinks(input: string): string {
  const text = input
    .replace(INVISIBLE, "")
    .replace(/[\u3002\uFF0E\uFE52\uFF61]/g, ".")
    .replace(/[\u2024\u02D9]/g, ".")
    .replace(/hxxps/gi, "https")
    .replace(/hxxp/gi, "http")
    .replace(DOT_TRICK, ".")
    .replace(TLD_DOT, ".");
  return text
    .replace(DOMAIN, "[link removed]")
    .replace(/\b0x[a-fA-F0-9]{40}\b/g, "[address removed]");
}

export function sanitizeText(input: string, max: number): { text: string; error?: string } {
  let text = stripControls(String(input ?? ""));
  text = text.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ");
  text = text.replace(/<[^>]*>/g, " ");
  text = text.replace(/[<>]/g, "");
  text = neutralizeLinks(text).replace(/\s+/g, " ").trim();
  if (!text) return { text: "", error: "Write something." };
  if (text.length > max) return { text: "", error: "That is too long." };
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
