export function plain(text: string, max: number) {
  return text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function commentMessage(marketId: string, parentId: string, body: string) {
  return `Polysium comment\nmarket:${marketId}\nparent:${parentId}\nbody:${body}`;
}

export function profileMessage(name: string, bio: string) {
  return `Polysium profile\nname:${name}\nbio:${bio}`;
}

export function followMessage(followee: string, follow: boolean) {
  return `Polysium follow\naddress:${followee.toLowerCase()}\nfollow:${follow ? "1" : "0"}`;
}

export function shareOnX(text: string, url: string) {
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  window.open(intent, "_blank", "noopener,noreferrer");
}
