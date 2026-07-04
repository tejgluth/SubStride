import { describe, expect, it } from "vitest";
import { applyCalibration, computeRunMetrics, generateSimulatorSession, makeSimulatorCalibration } from "../analytics/src";
import { canShowAiExplanation } from "../analytics/src/explanations";

describe("AI explanation finite guard", () => {
  it("rejects an infinite total load score", () => {
    const session = generateSimulatorSession("normal_easy_run", { durationSeconds: 30 });
    const metrics = computeRunMetrics(applyCalibration(session.frames, makeSimulatorCalibration()), {});
    const broken = {
      ...metrics,
      totalTrainingLoad: { ...metrics.totalTrainingLoad, value: { ...metrics.totalTrainingLoad.value, score0To100: Number.POSITIVE_INFINITY } },
    };
    expect(canShowAiExplanation(broken as any)).toBe(false);
  });
});
