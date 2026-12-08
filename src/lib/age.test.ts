import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isTermsPath, readAgeChoice } from "./age.ts";

describe("age gate", () => {
  it("remembers enter and leave and asks otherwise", () => {
    assert.equal(readAgeChoice("enter"), "enter");
    assert.equal(readAgeChoice("leave"), "leave");
    assert.equal(readAgeChoice(null), "ask");
    assert.equal(readAgeChoice("nope"), "ask");
  });

  it("lets the risk page through", () => {
    assert.equal(isTermsPath("/terms"), true);
    assert.equal(isTermsPath("/"), false);
  });
});
