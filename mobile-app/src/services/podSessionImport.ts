import {
  buildCalibrationProfile,
  combineFootMetrics,
  decodeSslog,
  generateSimulatorSession,
  type CalibrationProfile,
  type FootSide,
  type RawFrame,
  type RunMetrics,
} from '@substride/analytics';
import {
  buildBaselineForState,
  calibrationForPod,
  expectedModeForContext,
  makeImportedSessionRecord,
  type BetaAppState,
  type BetaPod,
  type BetaSessionContext,
  type BetaSessionRecord,
} from '../domain/betaAppModel';
import { podBleService, type PodSessionManifest } from './podBleService';
import { computeSessionAnalyticsFromSslog } from './sessionAnalytics';

export type CalibrationStage = 'no_load' | 'dynamic';

export interface CalibrationStageCapture {
  podId: string;
  foot: FootSide;
  sourceSessionId: string;
  frames: RawFrame[];
}

export interface ImportedPodRun {
  record: BetaSessionRecord;
  calibrationsUsed: CalibrationProfile[];
  rawLogs: Array<{ podId: string; sessionId: string; byteLength: number; decodeStatus: string }>;
}

const CALIBRATION_STAGE_DURATION_MS: Record<CalibrationStage, number> = {
  no_load: 6500,
  dynamic: 12000,
};

export async function captureCalibrationStage(pods: BetaPod[], stage: CalibrationStage): Promise<CalibrationStageCapture[]> {
  const activePods = connectedFootPods(pods);
  if (activePods.length === 0) throw new Error('Connect at least one left or right pod before calibration.');
  if (activePods.every((pod) => pod.id.startsWith('SIM-'))) {
    return activePods.map((pod) => simulatorCalibrationCapture(pod, stage));
  }

  const realPods = activePods.filter((pod) => !pod.id.startsWith('SIM-'));
  await Promise.all(realPods.map((pod) => podBleService.startRecording(pod.id)));
  await delay(CALIBRATION_STAGE_DURATION_MS[stage]);
  await Promise.all(realPods.map((pod) => podBleService.stopRecording(pod.id)));
  await delay(700);

  const realCaptures = await Promise.all(realPods.map((pod) => downloadLatestRawFrames(pod)));
  const simCaptures = activePods
    .filter((pod) => pod.id.startsWith('SIM-'))
    .map((pod) => simulatorCalibrationCapture(pod, stage));
  return [...realCaptures, ...simCaptures];
}

export function buildGuidedCalibrationProfiles(input: {
  pods: BetaPod[];
  shoeId?: string;
  noLoad: CalibrationStageCapture[];
  dynamic: CalibrationStageCapture[];
}): CalibrationProfile[] {
  const now = Date.now();
  return connectedFootPods(input.pods).map((pod, index) => {
    const noLoad = input.noLoad.find((capture) => capture.podId === pod.id);
    const dynamic = input.dynamic.find((capture) => capture.podId === pod.id);
    if (!noLoad || !dynamic) throw new Error(`Missing calibration captures for ${pod.nickname ?? pod.serialNumber}`);
    return buildCalibrationProfile({
      id: `cal-${pod.id}-${now}-${index}`,
      podId: pod.id,
      foot: pod.assignedFoot as FootSide,
      shoeId: input.shoeId,
      noLoadFrames: noLoad.frames,
      dynamicFrames: dynamic.frames,
      notes: `Guided calibration: no-load ${noLoad.sourceSessionId}, dynamic ${dynamic.sourceSessionId}`,
    });
  });
}

export async function importLatestPodRun(input: {
  state: BetaAppState;
  context: BetaSessionContext;
}): Promise<ImportedPodRun> {
  const realPods = connectedFootPods(input.state.pods).filter((pod) => !pod.id.startsWith('SIM-'));
  if (realPods.length === 0) throw new Error('No real pods are connected. Use simulator run flow or connect hardware first.');

  const baseline = buildBaselineForState(input.state, input.context);
  const expectedMode = expectedModeForContext(input.context);
  const imported = await Promise.all(realPods.map(async (pod) => {
    const calibration = calibrationForPod(input.state.calibrations, pod, input.context.shoeId);
    if (!calibration) {
      throw new Error(`Calibrate ${pod.nickname ?? pod.serialNumber} before syncing a real run.`);
    }
    const latest = await latestClosedSession(pod);
    const bytes = await podBleService.downloadSessionLog(pod.id, latest.sessionId);
    const analytics = computeSessionAnalyticsFromSslog(bytes, calibration, {
      baseline,
      expectedMode,
      shoeKnown: Boolean(input.context.shoeId),
      perceivedEffort0To10: input.context.perceivedEffort0To10,
    });
    return {
      pod,
      calibration,
      manifest: latest,
      bytes,
      analytics,
    };
  }));

  const metrics: RunMetrics = imported.length === 1
    ? imported[0].analytics.metrics
    : combineFootMetrics(imported[0].analytics.metrics, imported[1].analytics.metrics);
  const frames = imported.flatMap((item) => item.analytics.frames)
    .sort((a, b) => a.timestampMs - b.timestampMs || a.foot.localeCompare(b.foot));
  const timing = runTiming(imported.map((item) => item.analytics.decoded));
  const record = makeImportedSessionRecord({
    state: input.state,
    context: input.context,
    metrics,
    frames,
    baseline,
    podSessionIds: imported.map((item) => item.manifest.sessionId),
    source: 'real_pod',
    startedAt: timing.startedAt,
    endedAt: timing.endedAt,
    expectedPatterns: ['real pod data'],
  });

  return {
    record,
    calibrationsUsed: imported.map((item) => item.calibration),
    rawLogs: imported.map((item) => ({
      podId: item.pod.id,
      sessionId: item.manifest.sessionId,
      byteLength: item.bytes.length,
      decodeStatus: item.analytics.decoded.decode.status,
    })),
  };
}

function connectedFootPods(pods: BetaPod[]): BetaPod[] {
  return pods.filter((pod) => (
    pod.connection === 'connected'
    && (pod.assignedFoot === 'left' || pod.assignedFoot === 'right')
  ));
}

async function latestClosedSession(pod: BetaPod): Promise<PodSessionManifest> {
  const sessions = await podBleService.listSessions(pod.id);
  const closed = sessions.filter((session) => session.status !== 'recording' && session.frameCount > 0);
  const latest = closed[closed.length - 1];
  if (!latest) throw new Error(`No closed session found on ${pod.nickname ?? pod.serialNumber}.`);
  return latest;
}

async function downloadLatestRawFrames(pod: BetaPod): Promise<CalibrationStageCapture> {
  const latest = await latestClosedSession(pod);
  const bytes = await podBleService.downloadSessionLog(pod.id, latest.sessionId);
  const decoded = decodeSslog(bytes, { allowPartial: true });
  if (decoded.frames.length === 0) throw new Error(`Calibration capture on ${pod.nickname ?? pod.serialNumber} contained no frames.`);
  return {
    podId: pod.id,
    foot: pod.assignedFoot as FootSide,
    sourceSessionId: latest.sessionId,
    frames: decoded.frames,
  };
}

function simulatorCalibrationCapture(pod: BetaPod, stage: CalibrationStage): CalibrationStageCapture {
  const foot = pod.assignedFoot as FootSide;
  const sessionId = `sim-cal-${stage}-${pod.id}`;
  const frames = stage === 'no_load'
    ? simulatorNoLoadFrames({ podId: pod.id, foot, sessionId })
    : generateSimulatorSession('normal_easy_run', { foot, durationSeconds: 12 }).frames.map((frame) => ({
      ...frame,
      podId: pod.id,
      sessionId,
    }));
  return { podId: pod.id, foot, sourceSessionId: sessionId, frames };
}

function simulatorNoLoadFrames(input: { podId: string; foot: FootSide; sessionId: string }): RawFrame[] {
  return Array.from({ length: 500 }, (_, index) => {
    const resting = 6 + (index % 5) * 0.35;
    return {
      sessionId: input.sessionId,
      podId: input.podId,
      foot: input.foot,
      sequence: index,
      timestampMs: index * 10,
      pressureRaw: Array.from({ length: 16 }, (_unused, zone) => Math.round(resting + (zone % 4) * 0.5)),
      accel: [0, 0, 1],
      gyro: [0, 0, 0],
      flags: 0,
    };
  });
}

function runTiming(decodedSessions: Array<ReturnType<typeof decodeSslog>>): { startedAt?: string; endedAt?: string } {
  const starts = decodedSessions
    .map((decoded) => decoded.header.startedAtUnixMs)
    .filter((value) => Number.isFinite(value) && value > 0);
  const startMs = starts.length > 0 ? Math.min(...starts) : Date.now() - maxDurationMs(decodedSessions);
  const endMs = Math.max(...decodedSessions.map((decoded) => {
    const lastFrame = decoded.frames[decoded.frames.length - 1];
    return startMs + (lastFrame?.timestampMs ?? 0);
  }), startMs);
  return {
    startedAt: new Date(startMs).toISOString(),
    endedAt: new Date(endMs).toISOString(),
  };
}

function maxDurationMs(decodedSessions: Array<ReturnType<typeof decodeSslog>>): number {
  return Math.max(0, ...decodedSessions.map((decoded) => decoded.frames[decoded.frames.length - 1]?.timestampMs ?? 0));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
