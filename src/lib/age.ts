export const AGE_KEY = "polysium.age.v1";

export type AgeChoice = "enter" | "leave" | "ask";

export function readAgeChoice(value: string | null | undefined): AgeChoice {
  if (value === "enter" || value === "leave") return value;
  return "ask";
}

export function isTermsPath(path: string) {
  return path === "/terms" || path.startsWith("/terms/");
}
