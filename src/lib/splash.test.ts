import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAdminPath, splashLocked } from "./splash.ts";

describe("splashLocked", () => {
  it("is off unless the flag is exactly true", () => {
    assert.equal(splashLocked(undefined, "/"), false);
    assert.equal(splashLocked("", "/"), false);
    assert.equal(splashLocked("false", "/"), false);
    assert.equal(splashLocked("TRUE", "/"), false);
  });

  it("locks public pages and leaves admin open", () => {
    assert.equal(splashLocked("true", "/"), true);
    assert.equal(splashLocked("true", "/market/hype-ge-60-dec22"), true);
    assert.equal(splashLocked("true", "/admin"), false);
    assert.equal(splashLocked("true", "/admin/deploy"), false);
    assert.equal(splashLocked("true", "/admin/deploy/extra"), false);
  });

  it("does not treat a lookalike path as admin", () => {
    assert.equal(isAdminPath("/administrator"), false);
    assert.equal(splashLocked("true", "/administrator"), true);
  });
});
