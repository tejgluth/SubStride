import { describe, expect, it } from "vitest";
import { parseFileChunkResponse } from "../mobile-app/src/services/bleCodec";

describe("BLE chunk range boundary", () => {
  it("accepts a chunk that ends exactly at totalSize", () => {
    const bytes = new Uint8Array(14);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 8, true);
    view.setUint32(4, 10, true);
    view.setUint32(8, 2, true);
    bytes.set([0xaa, 0xbb], 12);
    expect([...parseFileChunkResponse(bytes).payload]).toEqual([0xaa, 0xbb]);
  });
});
