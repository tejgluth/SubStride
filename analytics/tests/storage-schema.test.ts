import { describe, expect, it } from "vitest";
import { z } from "zod";
import { applyCalibration } from "../src/calibration";
import { computeRunMetrics } from "../src/metrics";
import { generateSimulatorSession, makeSimulatorCalibration } from "../src/simulator";
import { parseStored, runMetricsSchema, wrapStored } from "../src/schemas";

describe("stored schema envelopes", () => {
  it("reads legacy un-enveloped blobs instead of treating them as version mismatches", () => {
    const raw = JSON.stringify({ id: "legacy-profile", displayName: "Runner" });
    const parsed = parseStored(raw, z.object({ id: z.string(), displayName: z.string() }));

    expect(parsed.status).toBe("ok");
    expect(parsed.value?.id).toBe("legacy-profile");
  });

  it("rejects explicit incompatible envelopes", () => {
    const raw = JSON.stringify(wrapStored({ id: "old" }, 0));
    expect(parseStored(raw).status).toBe("version_mismatch");
  });

  it("rejects matching-version envelopes whose payload does not match the supplied schema", () => {
    const raw = JSON.stringify(wrapStored({ id: "bad-profile" }));
    const parsed = parseStored(raw, z.object({ id: z.string(), displayName: z.string() }));

    expect(parsed.status).toBe("corrupt");
    expect(parsed.value).toBeUndefined();
  });

  it("validates the full nested RunMetrics shape before reading persisted sessions", () => {
    const session = generateSimulatorSession("normal_easy_run", { durationSeconds: 8 });
    const calibration = makeSimulatorCalibration("SIM-LEFT", "left");
    const metrics = computeRunMetrics(applyCalibration(session.frames, calibration), {
      calibrationQuality: "pass",
      badChannelCount: 0,
    });

    expect(parseStored(JSON.stringify(wrapStored(metrics)), runMetricsSchema).status).toBe("ok");

    const malformed = {
      ...metrics,
      totalTrainingLoad: {
        ...metrics.totalTrainingLoad,
        value: {
          ...metrics.totalTrainingLoad.value,
          weights: undefined,
        },
      },
    };
    const parsed = parseStored(JSON.stringify(wrapStored(malformed)), runMetricsSchema);

    expect(parsed.status).toBe("corrupt");
  });
});
