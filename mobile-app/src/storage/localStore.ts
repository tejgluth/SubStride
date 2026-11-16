import AsyncStorage from "@react-native-async-storage/async-storage";
import type { CalibrationProfile, Pod, Session, ShoeProfile, UserProfile } from "@substride/analytics";
import {
  calibrationProfileSchema,
  calibratedFrameSchema,
  parseStored,
  podSchema,
  runMetricsSchema,
  sessionSchema,
  shoeProfileSchema,
  userProfileSchema,
  wrapStored,
} from "@substride/analytics";
import { z } from "zod";
import type { BetaPod, BetaSessionContext, BetaSessionRecord, BetaSetupState } from "../domain/betaAppModel";

type LocalKeys = "profile" | "pods" | "shoes" | "calibrations" | "sessions" | "sessionHistory" | "sessionContext" | "setup";

const prefix = "substride.local.";
const betaPodSchema = podSchema.extend({
  connection: z.enum(["connected", "available", "disconnected"]),
  batteryPercent: z.number().finite().min(0).max(100).optional(),
  rssi: z.number().finite().optional(),
  lastSyncAt: z.string().datetime().optional(),
});
const sessionContextSchema = z.object({
  surface: z.enum(["treadmill", "road", "trail", "track", "grass", "mixed"]),
  workoutType: z.enum(["easy_run", "long_run", "tempo", "intervals", "recovery", "walk", "test"]),
  shoeId: z.string().optional(),
  painScore0To10: z.number().int().min(0).max(10),
  perceivedEffort0To10: z.number().int().min(0).max(10),
  notes: z.string().optional(),
});
const runSummaryContentSchema = z.object({
  summary: z.string(),
  keyTakeaways: z.array(z.string()),
  suggestions: z.array(z.string()),
  reliabilityNote: z.string().optional(),
});
const betaSessionRecordSchema = z.object({
  session: sessionSchema,
  label: z.string(),
  scenario: z.string(),
  metrics: runMetricsSchema,
  frames: z.array(calibratedFrameSchema).optional(),
  context: sessionContextSchema,
  baselineStatus: z.enum(["preliminary", "baseline_enabled", "mature"]),
  expectedPatterns: z.array(z.string()),
  aiSummary: z.object({
    requestKey: z.string(),
    promptVersion: z.string(),
    generatedAt: z.string().datetime(),
    source: z.enum(["local", "cloud"]),
    content: runSummaryContentSchema,
  }).optional(),
});
const setupSchema = z.object({
  onboardingComplete: z.boolean(),
  firstRunGuideDismissed: z.boolean(),
  firstRunCompletedAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime(),
});
const schemas = {
  profile: userProfileSchema,
  pods: z.array(betaPodSchema),
  shoes: z.array(shoeProfileSchema),
  calibrations: z.array(calibrationProfileSchema),
  sessions: z.array(sessionSchema),
  sessionHistory: z.array(betaSessionRecordSchema),
  sessionContext: sessionContextSchema,
  setup: setupSchema,
} satisfies Record<LocalKeys, z.ZodTypeAny>;

export const localStore = {
  async getProfile(): Promise<UserProfile | undefined> {
    return read<UserProfile>("profile");
  },
  async saveProfile(profile: UserProfile): Promise<void> {
    return write("profile", profile);
  },
  async listPods(): Promise<BetaPod[]> {
    return read<BetaPod[]>("pods").then((value) => value ?? []);
  },
  async savePods(pods: BetaPod[] | Pod[]): Promise<void> {
    return write("pods", pods);
  },
  async listShoes(): Promise<ShoeProfile[]> {
    return read<ShoeProfile[]>("shoes").then((value) => value ?? []);
  },
  async saveShoes(shoes: ShoeProfile[]): Promise<void> {
    return write("shoes", shoes);
  },
  async listCalibrations(): Promise<CalibrationProfile[]> {
    return read<CalibrationProfile[]>("calibrations").then((value) => value ?? []);
  },
  async saveCalibrations(calibrations: CalibrationProfile[]): Promise<void> {
    return write("calibrations", calibrations);
  },
  async listSessions(): Promise<Session[]> {
    return read<Session[]>("sessions").then((value) => value ?? []);
  },
  async saveSessions(sessions: Session[]): Promise<void> {
    return write("sessions", sessions);
  },
  async listSessionHistory(): Promise<BetaSessionRecord[]> {
    return read<BetaSessionRecord[]>("sessionHistory").then((value) => value ?? []);
  },
  async saveSessionHistory(sessionHistory: BetaSessionRecord[]): Promise<void> {
    return write("sessionHistory", sessionHistory);
  },
  async getSessionContext(): Promise<BetaSessionContext | undefined> {
    return read<BetaSessionContext>("sessionContext");
  },
  async saveSessionContext(sessionContext: BetaSessionContext): Promise<void> {
    return write("sessionContext", sessionContext);
  },
  async getSetup(): Promise<BetaSetupState | undefined> {
    return read<BetaSetupState>("setup");
  },
  async saveSetup(setup: BetaSetupState): Promise<void> {
    return write("setup", setup);
  },
  async clearAll(): Promise<void> {
    await AsyncStorage.multiRemove([
      prefix + "profile",
      prefix + "pods",
      prefix + "shoes",
      prefix + "calibrations",
      prefix + "sessions",
      prefix + "sessionHistory",
      prefix + "sessionContext",
      prefix + "setup",
    ]);
  }
};

async function read<T>(key: LocalKeys): Promise<T | undefined> {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(prefix + key);
  } catch {
    return undefined;
  }
  const { value, status } = parseStored<T>(raw, schemas[key] as unknown as z.ZodType<T>);
  if (status === "corrupt" || status === "version_mismatch") {
    // stash it so we can look at it later instead of just losing it
    try {
      if (raw) await AsyncStorage.setItem(`${prefix}${key}.corrupt.${Date.now()}`, raw);
    } catch {}
    return undefined;
  }
  return value as T | undefined;
}

async function write<T>(key: LocalKeys, value: T): Promise<void> {
  await AsyncStorage.setItem(prefix + key, JSON.stringify(wrapStored(value)));
}
