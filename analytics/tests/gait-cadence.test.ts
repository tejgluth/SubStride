import { describe, expect, it } from "vitest";
import { detectGaitEvents, segmentSteps } from "../src/gait";
import { computeRunMetrics } from "../src/metrics";
import type { CalibratedFrame } from "../src/types";

/**
 * Build single-foot calibrated frames at a target per-foot cadence and contact fraction so gait
 * detection can be checked across regimes (walking, easy run, fast run) without leaning on the
 * simulator's fixed cadence. Stance load is a half-sine; swing is a small baseline.
 */
function syntheticFoot(options: {
  cadencePerFoot: number; // steps/min for THIS foot
  contactFraction: number; // 0-1 of the step period spent in contact
  durationSeconds: number;
  sampleRateHz?: number;
  peak?: number;
  startSequence?: number;
  startMs?: number;
}): CalibratedFrame[] {
  const sampleRateHz = options.sampleRateHz ?? 100;
  const peak = options.peak ?? 1200;
  const stepPeriodMs = 60000 / options.cadencePerFoot;
  const contactMs = stepPeriodMs * options.contactFraction;
  const frameCount = Math.floor(sampleRateHz * options.durationSeconds);
  const startSeq = options.startSequence ?? 0;
  const startMs = options.startMs ?? 0;
  const frames: CalibratedFrame[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const timestampMs = startMs + Math.round((i / sampleRateHz) * 1000);
    const phaseMs = (timestampMs - startMs) % stepPeriodMs;
    const inContact = phaseMs < contactMs;
    const progress = inContact ? phaseMs / contactMs : 0;
    const load = inContact ? peak * Math.sin(Math.PI * progress) : 8;
    const relativeLoad = new Array(16).fill(load / 16);
    frames.push({
      sessionId: "synthetic",
      podId: "pod",
      foot: "right",
      sequence: startSeq + i,
      timestampMs,
      relativeLoad,
      totalLoad: load,
      regionLoads: { heel: load * 0.3, midfoot: load * 0.2, forefoot: load * 0.35, toe: load * 0.15, medial: load * 0.5, center: load * 0.2, lateral: load * 0.3 },
      qualityFlags: [],
      accel: [0, 0, 1 + 0.1 * load / peak],
      gyro: [0, 0, 0],
    });
  }
  return frames;
}

function stepCount(frames: CalibratedFrame[]): number {
  return segmentSteps(frames).length;
}

describe("gait detection across cadence regimes", () => {
  it("detects walking (low cadence, long contact) without missing steps", () => {
    const frames = syntheticFoot({ cadencePerFoot: 55, contactFraction: 0.62, durationSeconds: 20 });
    const expected = (55 / 60) * 20; // ~18 steps
    const detected = stepCount(frames);
    expect(detected).toBeGreaterThanOrEqual(expected - 2);
    expect(detected).toBeLessThanOrEqual(expected + 2);
  });

  it("detects fast running (high cadence, short contact) without merging steps", () => {
    const frames = syntheticFoot({ cadencePerFoot: 98, contactFraction: 0.33, durationSeconds: 20 });
    const expected = (98 / 60) * 20; // ~32 steps
    const detected = stepCount(frames);
    expect(detected).toBeGreaterThanOrEqual(expected - 3);
    expect(detected).toBeLessThanOrEqual(expected + 3);
  });

  it("reports a SHORTER ground contact time for faster running than for walking", () => {
    const walk = syntheticFoot({ cadencePerFoot: 55, contactFraction: 0.62, durationSeconds: 20 });
    const fast = syntheticFoot({ cadencePerFoot: 98, contactFraction: 0.33, durationSeconds: 20 });
    const walkContact = computeRunMetrics(walk).contactTime.value as number;
    const fastContact = computeRunMetrics(fast).contactTime.value as number;
    expect(walkContact).toBeGreaterThan(fastContact);
    // sanity: walking stance ~ 0.62 * (60000/55) ≈ 680 ms; fast ~ 0.33 * (60000/98) ≈ 200 ms
    expect(walkContact).toBeGreaterThan(450);
    expect(fastContact).toBeLessThan(320);
  });

  it("single-foot cadence reflects per-foot step rate (not doubled, not halved)", () => {
    const frames = syntheticFoot({ cadencePerFoot: 84, contactFraction: 0.4, durationSeconds: 30 });
    const cadence = computeRunMetrics(frames).cadence.value as number;
    expect(cadence).toBeGreaterThan(78);
    expect(cadence).toBeLessThan(90);
  });

  it("handles a run -> walk transition: keeps detecting through the slow-down", () => {
    const run = syntheticFoot({ cadencePerFoot: 90, contactFraction: 0.36, durationSeconds: 12 });
    const lastRun = run[run.length - 1];
    const walk = syntheticFoot({
      cadencePerFoot: 52,
      contactFraction: 0.62,
      durationSeconds: 12,
      startSequence: lastRun.sequence + 1,
      startMs: lastRun.timestampMs + 10,
    });
    const combined = [...run, ...walk];
    const runSteps = stepCount(run);
    const combinedSteps = stepCount(combined);
    // The walk segment must contribute additional steps, not silently drop out.
    expect(combinedSteps).toBeGreaterThan(runSteps + 6);
  });

  it("does not invent steps from pure low-level noise (no real stance)", () => {
    const sampleRateHz = 100;
    const frames: CalibratedFrame[] = Array.from({ length: 600 }, (_, i) => {
      const load = 6 + 3 * Math.sin(i / 3); // jitter well under any stance threshold
      return {
        sessionId: "noise", podId: "pod", foot: "right" as const,
        sequence: i, timestampMs: Math.round((i / sampleRateHz) * 1000),
        relativeLoad: new Array(16).fill(load / 16), totalLoad: load,
        regionLoads: { heel: load, midfoot: 0, forefoot: 0, toe: 0, medial: load, center: 0, lateral: 0 },
        qualityFlags: [], accel: [0, 0, 1] as [number, number, number], gyro: [0, 0, 0] as [number, number, number],
      };
    });
    expect(detectGaitEvents(frames).filter((e) => e.type === "foot_strike").length).toBe(0);
  });
});
