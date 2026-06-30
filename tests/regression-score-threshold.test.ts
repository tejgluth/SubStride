import { describe, expect, it } from "vitest";
import { scoreCategory } from "../analytics/src";

describe("scoreCategory threshold boundaries", () => {
  it("treats 35 as moderate rather than low", () => {
    expect(scoreCategory(35)).toBe("moderate");
  });
});
