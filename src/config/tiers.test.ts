import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { launchOpenNote, launchOpenNoteMobile, plannedKntqCount, type LaunchMarket } from "./tiers.ts";

function hype(id: string): LaunchMarket {
  return { id, title: `Will HYPE be at or above a strike? ${id}`, tag: "HYPE", category: "crypto" };
}

function kntq(id: string): LaunchMarket {
  return { id, title: `Will KNTQ trade above a strike? ${id}`, tag: "KNTQ", category: "elysium" };
}

describe("launchOpenNote", () => {
  it("counts the HYPE markets that are listed and leaves planned KNTQ for later", () => {
    const note = launchOpenNote([hype("hype-ge-60-dec22"), hype("hype-ge-58-dec31")], 2);
    assert.equal(note, "2 HYPE markets open. KNTQ coming.");
  });

  it("includes KNTQ markets once they are listed", () => {
    const note = launchOpenNote(
      [hype("hype-a"), hype("hype-b"), kntq("kntq-above-020-dec31"), kntq("kntq-above-015-dec31")],
      2,
    );
    assert.equal(note, "2 HYPE and 2 KNTQ markets open.");
  });

  it("does not count a market that is not on the launch board", () => {
    const note = launchOpenNote(
      [hype("hype-a"), { id: "btc-100k", title: "Will BTC hit $100k?", tag: "Crypto", category: "crypto" }],
      0,
    );
    assert.equal(note, "1 HYPE market open.");
  });

  it("says nothing when the board has no launch markets", () => {
    assert.equal(launchOpenNote([], 2), "");
  });
});

describe("launchOpenNoteMobile", () => {
  it("uses a short label that does not clip the desktop sentence", () => {
    assert.equal(launchOpenNoteMobile([hype("hype-a"), hype("hype-b")], 2), "2 HYPE live");
    assert.equal(
      launchOpenNoteMobile([hype("hype-a"), hype("hype-b"), kntq("kntq-a"), kntq("kntq-b")], 2),
      "2 HYPE · 2 KNTQ live",
    );
    assert.equal(launchOpenNoteMobile([], 2), "");
  });
});

describe("plannedKntqCount", () => {
  it("counts KNTQ rows in the deployment file and ignores HYPE rows", () => {
    assert.equal(
      plannedKntqCount([
        { id: "hype-ge-60-dec22", question: "Will HYPE be at or above $60?" },
        { id: "kntq-above-020-dec31", question: "Will KNTQ trade above $0.20?" },
        { id: "kntq-above-015-dec31", question: "Will KNTQ trade above $0.15?" },
      ]),
      2,
    );
  });
});
