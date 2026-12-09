import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseTokenConfig, shortenCa, tokenExplorerUrl, tokenLabel } from "./token.ts";

const valid = `0x${"ab".repeat(20)}`;

describe("parseTokenConfig", () => {
  it("treats a null ca as coming soon", () => {
    const config = parseTokenConfig({
      symbol: "POLYSIUM",
      ca: null,
      explorer: "https://elysium.kinetiq.xyz/explorer/address/",
      tradeUrl: null,
    });
    assert.equal(config.symbol, "POLYSIUM");
    assert.equal(config.ca, null);
    assert.equal(config.tradeUrl, null);
  });

  it("accepts a 0x-prefixed 40-hex address and keeps its casing", () => {
    const mixed = "0xDeaD00000000000000000000000000000000Beef";
    const config = parseTokenConfig({
      ca: `  ${mixed}  `,
      tradeUrl: "https://montra.example/token/polysium",
    });
    assert.equal(config.ca, mixed);
    assert.equal(config.tradeUrl, "https://montra.example/token/polysium");
  });

  it("ignores an invalid ca and an unsafe trade url", () => {
    const config = parseTokenConfig({
      ca: "0x1234",
      tradeUrl: "javascript:alert(1)",
      explorer: "not a url",
    });
    assert.equal(config.ca, null);
    assert.equal(config.tradeUrl, null);
    assert.equal(config.explorer, "https://elysium.kinetiq.xyz/explorer/address/");
  });

  it("ignores a ca that is too long or missing the 0x prefix", () => {
    assert.equal(parseTokenConfig({ ca: `0x${"ab".repeat(21)}` }).ca, null);
    assert.equal(parseTokenConfig({ ca: "ab".repeat(20) }).ca, null);
    assert.equal(parseTokenConfig({ ca: "" }).ca, null);
    assert.equal(parseTokenConfig(null).ca, null);
  });

  it("keeps a valid address when the rest of the file is empty", () => {
    assert.equal(parseTokenConfig({ ca: valid }).ca, valid);
    assert.equal(parseTokenConfig({ ca: valid }).symbol, "POLYSIUM");
  });
});

describe("shortenCa", () => {
  it("shows the first 4 hex digits and the last 4", () => {
    assert.equal(shortenCa(valid), "0xabab…abab");
    assert.equal(shortenCa("0xDeaD00000000000000000000000000000000Beef"), "0xDeaD…Beef");
  });
});

describe("tokenExplorerUrl", () => {
  it("joins the explorer base and the address", () => {
    const base = "https://elysium.kinetiq.xyz/explorer/address/";
    assert.equal(tokenExplorerUrl(base, valid), `${base}${valid}`);
    assert.equal(
      tokenExplorerUrl("https://elysium.kinetiq.xyz/explorer/address", valid),
      `https://elysium.kinetiq.xyz/explorer/address/${valid}`,
    );
  });
});

describe("tokenLabel", () => {
  it("prefixes a dollar sign once", () => {
    assert.equal(tokenLabel("POLYSIUM"), "$POLYSIUM");
    assert.equal(tokenLabel("$POLYSIUM"), "$POLYSIUM");
  });
});
