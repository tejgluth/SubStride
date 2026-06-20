import { z } from "zod";

export const SCHEMA_VERSION = 1;

export const footSideSchema = z.enum(["left", "right", "unknown"]);
export const assignedFootSchema = z.enum(["left", "right", "unknown", "unassigned"]);
export const calibrationQualitySchema = z.enum(["pass", "warn", "fail"]);

const numericArray16 = z.array(z.number().finite()).length(16);
const vector3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const stringList = z.array(z.string());

function metricValueSchema<T extends z.ZodTypeAny>(valueSchema: T) {
  return z.object({
    value: valueSchema,
    units: z.string(),
    contributingData: stringList,
    reasonCodes: stringList,
    limitations: stringList.optional(),
    confidence: z.enum(["blocked", "low", "moderate", "high"]).optional(),
    experimental: z.boolean().optional()
  });
}

export const userProfileSchema = z.object({
  id: z.string().min(1),
  displayName: z.string().min(1),
  createdAt: z.string().datetime(),
  heightCm: z.number().positive().optional(),
  weightKg: z.number().positive().optional(),
  weeklyMileageKm: z.number().nonnegative().optional(),
  localOnly: z.boolean()
});

export const podSchema = z.object({
  id: z.string().min(1),
  serialNumber: z.string().min(1),
  nickname: z.string().optional(),
  assignedFoot: assignedFootSchema,
  firmwareVersion: z.string().min(1),
  hardwareRevision: z.string().min(1),
  lastSeenAt: z.string().datetime().optional()
});

export const shoeProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  brand: z.string().optional(),
  model: z.string().optional(),
  size: z.string().optional(),
  notes: z.string().optional(),
  createdAt: z.string().datetime()
});

export const calibrationProfileSchema = z.object({
  id: z.string().min(1),
  podId: z.string().min(1),
  foot: footSideSchema,
  shoeId: z.string().optional(),
  createdAt: z.string().datetime(),
  zoneOffsets: numericArray16,
  zoneGains: numericArray16,
  noiseStats: numericArray16,
  quality: calibrationQualitySchema,
  badChannels: z.array(
    z.object({
      zoneIndex: z.number().int().min(0).max(15),
      codes: z.array(z.string()),
      severity: calibrationQualitySchema
    })
  ),
  notes: z.string().optional()
});

export const rawFrameSchema = z.object({
  sessionId: z.string().min(1),
  podId: z.string().min(1),
  foot: footSideSchema,
  sequence: z.number().int().nonnegative(),
  timestampMs: z.number().nonnegative(),
  pressureRaw: numericArray16,
  accel: vector3,
  gyro: vector3,
  flags: z.number().int().nonnegative()
});

export const regionLoadsSchema = z.object({
  heel: z.number().finite(),
  midfoot: z.number().finite(),
  forefoot: z.number().finite(),
  toe: z.number().finite(),
  medial: z.number().finite(),
  center: z.number().finite(),
  lateral: z.number().finite()
});

export const calibratedFrameSchema = z.object({
  sessionId: z.string().min(1),
  podId: z.string().min(1),
  foot: footSideSchema,
  sequence: z.number().int().nonnegative(),
  timestampMs: z.number().nonnegative(),
  relativeLoad: numericArray16,
  totalLoad: z.number().finite(),
  regionLoads: regionLoadsSchema,
  qualityFlags: stringList,
  accel: vector3,
  gyro: vector3
});

export const sessionSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  createdAt: z.string().datetime(),
  startedAt: z.string().datetime().optional(),
  endedAt: z.string().datetime().optional(),
  source: z.enum(["real_pod", "simulator", "imported"]),
  mode: z.enum(["run", "walk", "treadmill", "test", "unknown"]),
  surface: z.string().optional(),
  workoutType: z.string().optional(),
  shoeId: z.string().optional(),
  painScore0To10: z.number().int().min(0).max(10).optional(),
  podSessionIds: z.array(z.string()),
  syncStatus: z.enum(["not_synced", "partial", "synced"])
});

export const podSessionSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  podId: z.string().min(1),
  foot: footSideSchema,
  logFileName: z.string().min(1),
  startMonotonicMs: z.number().nonnegative(),
  sampleRateEstimateHz: z.number().nonnegative(),
  packetLossEstimate: z.number().min(0).max(1),
  crcStatus: z.enum(["ok", "failed", "missing"]),
  decodedStatus: z.enum(["pending", "decoded", "failed"])
});

export const confidenceAssessmentSchema = z.object({
  level: z.enum(["blocked", "low", "moderate", "high"]),
  score: z.number().min(0).max(100),
  reasonCodes: z.array(z.string()),
  blocking: z.array(z.string()),
  baselineStatus: z.enum(["none", "preliminary", "baseline_enabled", "mature"]),
  scoreShowable: z.boolean()
});

export const stepSegmentSchema = z.object({
  startMs: z.number().finite(),
  midstanceMs: z.number().finite(),
  endMs: z.number().finite(),
  durationMs: z.number().finite().nonnegative(),
  contactTimeMs: z.number().finite().nonnegative(),
  peakLoad: z.number().finite(),
  impulseProxy: z.number().finite(),
  loadRateProxy: z.number().finite(),
  foot: footSideSchema
});

export const mechanicalLoadValueSchema = z.object({
  score0To100: z.number().finite().min(0).max(100),
  rawDose: z.number().finite(),
  dosePerMinute: z.number().finite(),
  dosePer1000Steps: z.number().finite(),
  intensity0To100: z.number().finite().min(0).max(100),
  volumeFactor: z.number().finite(),
  components: z.object({
    impact: z.number().finite(),
    loadRate: z.number().finite(),
    spikiness: z.number().finite(),
    fatigue: z.number().finite()
  })
});

export const perceivedLoadValueSchema = z.object({
  score0To100: z.number().finite().min(0).max(100).nullable(),
  rawRpeMinutes: z.number().finite().nullable(),
  rpe0To10: z.number().finite().min(0).max(10).nullable(),
  durationMinutes: z.number().finite().nonnegative()
});

export const totalTrainingLoadValueSchema = z.object({
  score0To100: z.number().finite().min(0).max(100),
  mechanicalScore0To100: z.number().finite().min(0).max(100),
  perceivedScore0To100: z.number().finite().min(0).max(100).nullable(),
  weights: z.object({
    mechanical: z.number().finite().min(0).max(1),
    perceived: z.number().finite().min(0).max(1)
  }),
  missingStreams: stringList
});

export const pressureRegionPercentagesSchema = z.object({
  heel: z.number().finite(),
  midfoot: z.number().finite(),
  forefoot: z.number().finite(),
  toe: z.number().finite(),
  medial: z.number().finite(),
  center: z.number().finite(),
  lateral: z.number().finite()
});

export const categoryScoresSchema = z.object({
  loadBalance: metricValueSchema(z.number().finite()),
  impactLoad: metricValueSchema(z.number().finite()),
  forefootMetatarsalLoad: metricValueSchema(z.number().finite()),
  heelLoad: metricValueSchema(z.number().finite()),
  archMidfootLoad: metricValueSchema(z.number().finite()),
  toeOffContribution: metricValueSchema(z.number().finite()),
  fatigueShift: metricValueSchema(z.number().finite()),
  shoeLoadScore: metricValueSchema(z.number().finite())
});

export const runMetricsSchema = z.object({
  sessionId: z.string().min(1),
  foot: z.union([footSideSchema, z.literal("both")]),
  cadence: metricValueSchema(z.number().finite()),
  contactTime: metricValueSchema(z.number().finite()),
  totalRelativeLoad: metricValueSchema(z.number().finite()),
  peakLoad: metricValueSchema(z.number().finite()),
  cumulativeLoad: metricValueSchema(z.number().finite()),
  loadRateProxy: metricValueSchema(z.number().finite()),
  medialLateralBalance: metricValueSchema(z.number().finite()),
  heelMidForeToeDistribution: metricValueSchema(z.record(z.number().finite())),
  pressureRegionPercentages: metricValueSchema(pressureRegionPercentagesSchema),
  impactLoad: metricValueSchema(z.number().finite()),
  fatigueShift: metricValueSchema(z.number().finite()),
  mechanicalLoad: metricValueSchema(mechanicalLoadValueSchema),
  perceivedLoad: metricValueSchema(perceivedLoadValueSchema),
  totalTrainingLoad: metricValueSchema(totalTrainingLoadValueSchema),
  trainingStrain: metricValueSchema(z.number().finite()),
  categoryScores: categoryScoresSchema,
  confidence: confidenceAssessmentSchema,
  asymmetry: metricValueSchema(z.number().finite()).optional(),
  steps: z.array(stepSegmentSchema)
});

export interface StoredEnvelope<T> {
  schemaVersion: number;
  payload: T;
}

export function wrapStored<T>(payload: T, schemaVersion = SCHEMA_VERSION): StoredEnvelope<T> {
  return { schemaVersion, payload };
}

export function parseStored<T>(raw: string | null | undefined, schema?: z.ZodType<T>): { value: T | undefined; status: "ok" | "empty" | "version_mismatch" | "corrupt" } {
  if (raw == null || raw === "") return { value: undefined, status: "empty" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { value: undefined, status: "corrupt" };
  }
  // early beta builds stored bare blobs with no envelope -- don't throw those away
  if (!(parsed && typeof parsed === "object" && "schemaVersion" in (parsed as object))) {
    if (schema) {
      const result = schema.safeParse(parsed);
      if (!result.success) return { value: undefined, status: "corrupt" };
      return { value: result.data, status: "ok" };
    }
    return { value: parsed as T, status: "ok" };
  }
  const envelope = parsed as StoredEnvelope<unknown>;
  if (envelope.schemaVersion !== SCHEMA_VERSION) {
    return { value: undefined, status: "version_mismatch" };
  }
  if (schema) {
    const result = schema.safeParse(envelope.payload);
    if (!result.success) return { value: undefined, status: "corrupt" };
    return { value: result.data, status: "ok" };
  }
  return { value: envelope.payload as T, status: "ok" };
}
