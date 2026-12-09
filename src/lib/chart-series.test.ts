import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { padFlatSeries } from "./chart-series.ts";

describe("padFlatSeries", () => {
  it("turns one opening price into a flat line", () => {
    assert.deepEqual(padFlatSeries([46]), { points: [46, 46], flat: true, empty: false });
  });

  it("leaves a real history alone", () => {
    assert.deepEqual(padFlatSeries([40, 46]), { points: [40, 46], flat: false, empty: false });
  });

  it("marks an empty series", () => {
    assert.deepEqual(padFlatSeries([]), { points: [], flat: true, empty: true });
  });
});
