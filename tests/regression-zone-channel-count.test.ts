import { describe, expect, it } from "vitest";
import { reorderChannelsByZone } from "../analytics/src/zoneMap";

describe("zone channel count validation", () => {
  it("rejects a payload with extra pressure channels", () => {
    expect(() => reorderChannelsByZone(new Array(17).fill(0))).toThrow(/Expected 16 pressure channels/);
  });
});
