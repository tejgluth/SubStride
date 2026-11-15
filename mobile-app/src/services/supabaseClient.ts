import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session as SupabaseSession, type User } from '@supabase/supabase-js';
import {
  calibratedFrameSchema,
  computeLongitudinalTrainingLoad,
  runMetricsSchema,
  type CalibrationProfile,
  type CalibratedFrame,
  type LongitudinalTrainingLoad,
  type RunMetrics,
  type ShoeProfile,
  type UserProfile,
} from '@substride/analytics';
import type { BetaPod, BetaSessionContext, BetaSessionRecord, BetaSetupState } from '../domain/betaAppModel';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl as string, supabaseAnonKey as string, {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  })
  : null;

export interface CloudAuthState {
  configured: boolean;
  session: SupabaseSession | null;
  user: User | null;
}

export type CloudSyncStatus =
  | { state: 'idle' }
  | { state: 'disabled'; reason: 'supabase_not_configured' | 'not_signed_in' }
  | { state: 'syncing' }
  | { state: 'synced'; at: string }
  | { state: 'error'; message: string };

export interface CloudBetaState {
  profile?: UserProfile;
  shoes: ShoeProfile[];
  pods: BetaPod[];
  calibrations: CalibrationProfile[];
  records: BetaSessionRecord[];
  setup?: BetaSetupState;
  sessionContext?: BetaSessionContext;
  selectedSessionId?: string;
}

export async function getCloudAuthState(): Promise<CloudAuthState> {
  if (!supabase) return { configured: false, session: null, user: null };
  const { data } = await supabase.auth.getSession();
  return {
    configured: true,
    session: data.session,
    user: data.session?.user ?? null,
  };
}

export function onCloudAuthStateChange(callback: (state: CloudAuthState) => void): () => void {
  if (!supabase) {
    callback({ configured: false, session: null, user: null });
    return () => undefined;
  }

  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback({
      configured: true,
      session,
      user: session?.user ?? null,
    });
  });
  return () => data.subscription.unsubscribe();
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(error.message);
}

export async function signUpWithEmail(email: string, password: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured.');
  const { error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) throw new Error(error.message);
}

export async function signOutOfCloud(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}

export async function syncSessionHistoryToCloud(input: {
  profile: UserProfile;
  shoes: ShoeProfile[];
  pods: BetaPod[];
  calibrations?: CalibrationProfile[];
  records: BetaSessionRecord[];
  setup?: BetaSetupState;
  sessionContext?: BetaSessionContext;
  selectedSessionId?: string | null;
}): Promise<{ skipped?: true; reason?: string; syncedCount?: number }> {
  if (!supabase) return { skipped: true, reason: 'supabase_not_configured' };

  const user = await requireCloudUser();
  if (!user) return { skipped: true, reason: 'not_signed_in' };

  await upsertProfile(input.profile, user.id);
  await upsertShoes(input.shoes, user.id);
  await upsertPods(input.pods, user.id);
  if (input.calibrations?.length) {
    await upsertCalibrations(input.calibrations, user.id);
  }
  if (input.setup || input.sessionContext || input.selectedSessionId !== undefined) {
    await upsertUserAppState({
      userId: user.id,
      setup: input.setup,
      sessionContext: input.sessionContext,
      selectedSessionId: input.selectedSessionId ?? null,
    });
  }

  const sortedRecords = [...input.records].sort((a, b) => sessionTime(a) - sessionTime(b));
  for (const record of sortedRecords) {
    const runId = await upsertRunSession(record, user.id);
    await upsertRunMetrics(record.metrics, runId, user.id);
    await upsertDecodedFramesArtifact(record, runId, user.id);
    const asOf = record.session.endedAt ?? record.session.startedAt ?? record.session.createdAt;
    const load = computeLongitudinalTrainingLoad(
      sortedRecords
        .filter((candidate) => sessionTime(candidate) <= sessionTime(record))
        .map((candidate) => ({
          session: candidate.session,
          metrics: candidate.metrics,
          painScore0To10: candidate.context.painScore0To10,
        })),
      { asOf }
    );
    await replaceTrainingLoadSnapshot(load, runId, user.id);
  }

  return { syncedCount: sortedRecords.length };
}

export async function loadCloudBetaState(): Promise<{ skipped?: true; reason?: string; state?: CloudBetaState }> {
  if (!supabase) return { skipped: true, reason: 'supabase_not_configured' };

  const user = await requireCloudUser();
  if (!user) return { skipped: true, reason: 'not_signed_in' };

  const [
    profileResult,
    shoesResult,
    podsResult,
    calibrationsResult,
    appStateResult,
    sessionsResult,
    metricsResult,
    artifactsResult,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase.from('shoes').select('*').eq('user_id', user.id).order('created_at', { ascending: true }),
    supabase.from('pods').select('*').eq('user_id', user.id).order('created_at', { ascending: true }),
    supabase.from('calibrations').select('*').eq('user_id', user.id).order('created_at', { ascending: true }),
    supabase.from('user_app_state').select('*').eq('user_id', user.id).maybeSingle(),
    supabase.from('run_sessions').select('*').eq('user_id', user.id).order('ended_at', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true }),
    supabase.from('run_metrics').select('*').eq('user_id', user.id),
    supabase.from('run_artifacts').select('*').eq('user_id', user.id).eq('kind', 'decoded_frames'),
  ]);

  const errors = [
    profileResult.error,
    shoesResult.error,
    podsResult.error,
    calibrationsResult.error,
    appStateResult.error,
    sessionsResult.error,
    metricsResult.error,
    artifactsResult.error,
  ].filter(Boolean);
  if (errors.length > 0) throw new Error(`failed to load cloud state for ${user.id}: ${errors[0]!.message}`);

  const metricByRunId = new Map<string, RunMetrics>();
  for (const row of (metricsResult.data ?? []) as any[]) {
    const parsed = runMetricsSchema.safeParse(row.metrics_payload);
    if (parsed.success && typeof row.run_id === 'string') metricByRunId.set(row.run_id, parsed.data as RunMetrics);
  }

  const artifactByRunId = new Map<string, any>();
  for (const artifact of (artifactsResult.data ?? []) as any[]) {
    if (typeof artifact.run_id === 'string' && !artifactByRunId.has(artifact.run_id)) {
      artifactByRunId.set(artifact.run_id, artifact);
    }
  }

  const framesByRunId = new Map<string, CalibratedFrame[]>();
  await Promise.all([...artifactByRunId.entries()].map(async ([runId, artifact]) => {
    const frames = await downloadDecodedFramesArtifact(artifact);
    if (frames.length > 0) framesByRunId.set(runId, frames);
  }));

  const records: BetaSessionRecord[] = [];
  for (const row of (sessionsResult.data ?? []) as any[]) {
    const metrics = metricByRunId.get(row.id);
    if (!metrics) continue;
    records.push(cloudRunRecordFromRows(row, metrics, framesByRunId.get(row.id)));
  }

  return {
    state: {
      profile: profileFromCloud(profileResult.data as any, user.id),
      shoes: ((shoesResult.data ?? []) as any[]).map(shoeFromCloud),
      pods: ((podsResult.data ?? []) as any[]).map(podFromCloud),
      calibrations: ((calibrationsResult.data ?? []) as any[]).map(calibrationFromCloud),
      records,
      setup: setupFromCloud((appStateResult.data as any)?.setup),
      sessionContext: sessionContextFromCloud((appStateResult.data as any)?.session_context),
      selectedSessionId: typeof (appStateResult.data as any)?.selected_session_id === 'string'
        ? (appStateResult.data as any).selected_session_id
        : undefined,
    },
  };
}

async function requireCloudUser(): Promise<User | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user;
}

async function upsertProfile(profile: UserProfile, userId: string): Promise<void> {
  const { error } = await supabase!.from('profiles').upsert({
    id: userId,
    display_name: profile.displayName || 'Runner',
    height_cm: profile.heightCm ?? null,
    weight_kg: profile.weightKg ?? null,
    weekly_mileage_km: profile.weeklyMileageKm ?? null,
    local_only: false,
  });
  if (error) throw new Error(error.message);
}

async function upsertShoes(shoes: ShoeProfile[], userId: string): Promise<void> {
  if (shoes.length === 0) return;
  const { error } = await supabase!.from('shoes').upsert(
    shoes.map((shoe) => ({
      user_id: userId,
      client_shoe_id: shoe.id,
      name: shoe.name,
      brand: shoe.brand ?? null,
      model: shoe.model ?? null,
      size: shoe.size ?? null,
      notes: shoe.notes ?? null,
      created_at: shoe.createdAt,
    })),
    { onConflict: 'user_id,client_shoe_id' }
  );
  if (error) throw new Error(`failed to upsert ${shoes.length} shoes: ${error.message}`);
}

async function upsertPods(pods: BetaPod[], userId: string): Promise<void> {
  if (pods.length === 0) return;
  const { error } = await supabase!.from('pods').upsert(
    pods.map((pod) => ({
      user_id: userId,
      client_pod_id: pod.id,
      serial_number: pod.serialNumber,
      nickname: pod.nickname ?? null,
      assigned_foot: pod.assignedFoot,
      firmware_version: pod.firmwareVersion,
      hardware_revision: pod.hardwareRevision,
      last_seen_at: pod.lastSeenAt ?? null,
      connection_state: pod.connection,
      battery_percent: pod.batteryPercent ?? null,
      rssi: pod.rssi ?? null,
    })),
    { onConflict: 'user_id,client_pod_id' }
  );
  if (error) throw new Error(`failed to upsert pods: ${error.message}`);
}

async function upsertCalibrations(calibrations: CalibrationProfile[], userId: string): Promise<void> {
  const { error } = await supabase!.from('calibrations').upsert(
    calibrations.map((calibration) => ({
      user_id: userId,
      client_calibration_id: calibration.id,
      client_pod_id: calibration.podId,
      client_shoe_id: calibration.shoeId ?? null,
      foot: calibration.foot,
      quality: calibration.quality,
      zone_offsets: calibration.zoneOffsets,
      zone_gains: calibration.zoneGains,
      noise_stats: calibration.noiseStats,
      bad_channels: calibration.badChannels,
      notes: calibration.notes ?? null,
      created_at: calibration.createdAt,
    })),
    { onConflict: 'user_id,client_calibration_id' }
  );
  if (error) throw new Error(`failed to upsert calibrations: ${error.message}`);
}

async function upsertUserAppState(input: {
  userId: string;
  setup?: BetaSetupState;
  sessionContext?: BetaSessionContext;
  selectedSessionId?: string | null;
}): Promise<void> {
  const { error } = await supabase!.from('user_app_state').upsert({
    user_id: input.userId,
    setup: input.setup ?? {},
    session_context: input.sessionContext ?? {},
    selected_session_id: input.selectedSessionId ?? null,
  }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
}

async function upsertRunSession(record: BetaSessionRecord, userId: string): Promise<string> {
  const { session, context } = record;
  const { data, error } = await supabase!.from('run_sessions').upsert(
    {
      user_id: userId,
      client_session_id: session.id,
      label: record.label,
      scenario: record.scenario,
      source: session.source,
      mode: session.mode,
      surface: context.surface,
      workout_type: context.workoutType,
      client_shoe_id: context.shoeId ?? null,
      pain_score_0_to_10: context.painScore0To10,
      perceived_effort_0_to_10: context.perceivedEffort0To10,
      notes: context.notes ?? null,
      baseline_status: record.baselineStatus,
      confidence_level: record.metrics.confidence.level,
      confidence_score: record.metrics.confidence.score,
      score_showable: record.metrics.confidence.scoreShowable,
      expected_patterns: record.expectedPatterns,
      pod_session_ids: session.podSessionIds,
      ai_summary: record.aiSummary?.content ?? null,
      ai_summary_request_key: record.aiSummary?.requestKey ?? null,
      ai_summary_prompt_version: record.aiSummary?.promptVersion ?? null,
      ai_summary_generated_at: record.aiSummary?.generatedAt ?? null,
      ai_summary_source: record.aiSummary?.source ?? null,
      sync_status: 'synced',
      started_at: session.startedAt ?? null,
      ended_at: session.endedAt ?? null,
      created_at: session.createdAt,
    },
    { onConflict: 'user_id,client_session_id' }
  ).select('id').single();

  if (error) throw new Error(`failed to save run ${session.id}: ${error.message}`);
  return data.id as string;
}

async function upsertRunMetrics(metrics: RunMetrics, runId: string, userId: string): Promise<void> {
  const mechanical = metrics.mechanicalLoad.value;
  const perceived = metrics.perceivedLoad.value;
  const total = metrics.totalTrainingLoad.value;
  const { error } = await supabase!.from('run_metrics').upsert({
    run_id: runId,
    user_id: userId,
    total_training_load_score: total.score0To100,
    mechanical_load_score: mechanical.score0To100,
    perceived_load_score: perceived.score0To100,
    mechanical_raw_dose: mechanical.rawDose,
    mechanical_dose_per_minute: mechanical.dosePerMinute,
    mechanical_dose_per_1000_steps: mechanical.dosePer1000Steps,
    perceived_rpe_minutes: perceived.rawRpeMinutes,
    cadence: numberMetric(metrics.cadence.value),
    contact_time_ms: numberMetric(metrics.contactTime.value),
    total_relative_load: numberMetric(metrics.totalRelativeLoad.value),
    peak_load: numberMetric(metrics.peakLoad.value),
    cumulative_load: numberMetric(metrics.cumulativeLoad.value),
    load_rate_proxy: numberMetric(metrics.loadRateProxy.value),
    impact_proxy: numberMetric(metrics.impactLoad.value),
    fatigue_shift: numberMetric(metrics.fatigueShift.value),
    medial_lateral_balance: numberMetric(metrics.medialLateralBalance.value),
    category_scores: metrics.categoryScores,
    distribution: metrics.heelMidForeToeDistribution.value,
    confidence: metrics.confidence,
    metrics_payload: metrics,
  });
  if (error) throw new Error(`failed to save metrics for run ${runId}: ${error.message}`);
}

async function upsertDecodedFramesArtifact(record: BetaSessionRecord, runId: string, userId: string): Promise<void> {
  if (!record.frames?.length) return;
  const storagePath = `${userId}/${record.session.id}/decoded_frames.json`;
  const payload = {
    clientSessionId: record.session.id,
    generatedAt: new Date().toISOString(),
    frameCount: record.frames.length,
    frames: record.frames,
  };
  const body = JSON.stringify(payload);
  const { error: uploadError } = await supabase!.storage
    .from('run-bundles')
    .upload(storagePath, body, {
      contentType: 'application/json',
      upsert: true,
    });
  if (uploadError) throw new Error(`failed to upload frames for session ${record.session.id}: ${uploadError.message}`);

  const { error } = await supabase!.from('run_artifacts').upsert({
    user_id: userId,
    run_id: runId,
    kind: 'decoded_frames',
    storage_bucket: 'run-bundles',
    storage_path: storagePath,
    content_type: 'application/json',
    size_bytes: body.length,
  }, { onConflict: 'storage_bucket,storage_path' });
  if (error) throw new Error(`failed to record frames artifact for run ${runId}: ${error.message}`);
}

async function replaceTrainingLoadSnapshot(load: LongitudinalTrainingLoad, runId: string, userId: string): Promise<void> {
  const { error: deleteError } = await supabase!.from('training_load_snapshots')
    .delete()
    .eq('user_id', userId)
    .eq('run_id', runId);
  if (deleteError) throw new Error(`failed to clear load snapshot for run ${runId}: ${deleteError.message}`);

  const { error } = await supabase!.from('training_load_snapshots').insert({
    user_id: userId,
    run_id: runId,
    computed_at: load.asOf,
    status: load.status,
    current_load_score: load.currentLoadScore0To100,
    mechanical_atl: load.mechanical.acute,
    mechanical_ctl: load.mechanical.chronic,
    perceived_atl: load.perceived.acute,
    perceived_ctl: load.perceived.chronic,
    total_atl: load.total.acute,
    total_ctl: load.total.chronic,
    acute_chronic_ratio: load.total.acuteChronicRatio,
    tolerance_28d: load.total.tolerance28d,
    monotony_7d: load.monotony7d,
    strain_7d: load.trainingStrain7d,
    risk_level: load.riskSignal.level === 'blocked'
      ? 'not_available'
      : load.riskSignal.level === 'high'
        ? 'elevated'
        : load.riskSignal.level,
    risk_score: load.riskSignal.value0To100,
    risk_reasons: load.riskSignal.reasonCodes,
    payload: load,
  });
  if (error) throw new Error(`failed to write load snapshot for run ${runId}: ${error.message}`);
}

function numberMetric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sessionTime(record: BetaSessionRecord): number {
  const value = record.session.endedAt ?? record.session.startedAt ?? record.session.createdAt;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function profileFromCloud(row: any, userId: string): UserProfile | undefined {
  if (!row) return undefined;
  return {
    id: userId,
    displayName: typeof row.display_name === 'string' && row.display_name.trim() ? row.display_name : 'Runner',
    createdAt: isoString(row.created_at) ?? new Date().toISOString(),
    heightCm: finiteNumber(row.height_cm),
    weightKg: finiteNumber(row.weight_kg),
    weeklyMileageKm: finiteNumber(row.weekly_mileage_km),
    localOnly: false,
  };
}

function shoeFromCloud(row: any): ShoeProfile {
  return {
    id: String(row.client_shoe_id),
    name: stringOr(row.name, 'Shoe'),
    brand: optionalString(row.brand),
    model: optionalString(row.model),
    size: optionalString(row.size),
    notes: optionalString(row.notes),
    createdAt: isoString(row.created_at) ?? new Date().toISOString(),
  };
}

function podFromCloud(row: any): BetaPod {
  return {
    id: String(row.client_pod_id),
    serialNumber: stringOr(row.serial_number, String(row.client_pod_id)),
    nickname: optionalString(row.nickname),
    assignedFoot: assignedFoot(row.assigned_foot),
    firmwareVersion: stringOr(row.firmware_version, 'unknown'),
    hardwareRevision: stringOr(row.hardware_revision, 'unknown'),
    lastSeenAt: isoString(row.last_seen_at),
    connection: betaConnection(row.connection_state),
    batteryPercent: finiteNumber(row.battery_percent),
    rssi: finiteNumber(row.rssi),
  };
}

function calibrationFromCloud(row: any): CalibrationProfile {
  return {
    id: String(row.client_calibration_id),
    podId: String(row.client_pod_id),
    foot: footSide(row.foot),
    shoeId: optionalString(row.client_shoe_id),
    createdAt: isoString(row.created_at) ?? new Date().toISOString(),
    zoneOffsets: numberArray16(row.zone_offsets, 0),
    zoneGains: numberArray16(row.zone_gains, 1),
    noiseStats: numberArray16(row.noise_stats, 0),
    quality: calibrationQuality(row.quality),
    badChannels: Array.isArray(row.bad_channels) ? row.bad_channels : [],
    notes: optionalString(row.notes),
  };
}

function cloudRunRecordFromRows(row: any, metrics: RunMetrics, frames?: CalibratedFrame[]): BetaSessionRecord {
  const context: BetaSessionContext = {
    surface: surfaceTag(row.surface),
    workoutType: workoutTag(row.workout_type),
    shoeId: optionalString(row.client_shoe_id),
    painScore0To10: clampInt(row.pain_score_0_to_10, 0, 10, 0),
    perceivedEffort0To10: clampInt(row.perceived_effort_0_to_10, 0, 10, 0),
    notes: optionalString(row.notes),
  };
  const aiSummary = aiSummaryFromCloud(row);
  return {
    session: {
      id: String(row.client_session_id),
      userId: String(row.user_id),
      createdAt: isoString(row.created_at) ?? new Date().toISOString(),
      startedAt: isoString(row.started_at),
      endedAt: isoString(row.ended_at),
      source: sessionSource(row.source),
      mode: sessionMode(row.mode),
      surface: context.surface,
      workoutType: context.workoutType,
      shoeId: context.shoeId,
      painScore0To10: context.painScore0To10,
      podSessionIds: Array.isArray(row.pod_session_ids) ? row.pod_session_ids.map(String) : [],
      syncStatus: 'synced',
    },
    label: stringOr(row.label, 'Run'),
    scenario: String(row.scenario ?? row.source ?? 'imported') as BetaSessionRecord['scenario'],
    metrics,
    frames,
    context,
    baselineStatus: baselineStatus(row.baseline_status),
    expectedPatterns: Array.isArray(row.expected_patterns) ? row.expected_patterns.map(String) : [],
    aiSummary,
  };
}

function aiSummaryFromCloud(row: any): BetaSessionRecord['aiSummary'] | undefined {
  if (!row.ai_summary || typeof row.ai_summary !== 'object' || Array.isArray(row.ai_summary)) return undefined;
  const generatedAt = isoString(row.ai_summary_generated_at) ?? isoString(row.updated_at) ?? new Date().toISOString();
  const source = row.ai_summary_source === 'local' ? 'local' : 'cloud';
  return {
    requestKey: stringOr(row.ai_summary_request_key, `cloud:${row.client_session_id}:${generatedAt}`),
    promptVersion: stringOr(row.ai_summary_prompt_version, 'cloud-restored'),
    generatedAt,
    source,
    content: {
      summary: stringOr(row.ai_summary.summary, ''),
      keyTakeaways: stringList(row.ai_summary.keyTakeaways),
      suggestions: stringList(row.ai_summary.suggestions),
      reliabilityNote: optionalString(row.ai_summary.reliabilityNote),
    },
  };
}

function setupFromCloud(value: unknown): BetaSetupState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const updatedAt = isoString(record.updatedAt) ?? new Date().toISOString();
  return {
    onboardingComplete: record.onboardingComplete === true,
    firstRunGuideDismissed: record.firstRunGuideDismissed === true,
    firstRunCompletedAt: isoString(record.firstRunCompletedAt),
    updatedAt,
  };
}

function sessionContextFromCloud(value: unknown): BetaSessionContext | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return {
    surface: surfaceTag(record.surface),
    workoutType: workoutTag(record.workoutType),
    shoeId: optionalString(record.shoeId),
    painScore0To10: clampInt(record.painScore0To10, 0, 10, 0),
    perceivedEffort0To10: clampInt(record.perceivedEffort0To10, 0, 10, 4),
    notes: optionalString(record.notes),
  };
}

async function downloadDecodedFramesArtifact(artifact: any): Promise<CalibratedFrame[]> {
  const bucket = stringOr(artifact.storage_bucket, 'run-bundles');
  const path = optionalString(artifact.storage_path);
  if (!path) return [];
  const { data, error } = await supabase!.storage.from(bucket).download(path);
  if (error || !data) return [];
  try {
    const parsed = JSON.parse(await data.text()) as { frames?: unknown };
    const result = calibratedFrameSchema.array().safeParse(parsed.frames);
    return result.success ? result.data as CalibratedFrame[] : [];
  } catch {
    return [];
  }
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function finiteNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isoString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function numberArray16(value: unknown, fallback: number): number[] {
  return Array.from({ length: 16 }, (_unused, index) => {
    const parsed = Array.isArray(value) ? Number(value[index]) : NaN;
    return Number.isFinite(parsed) ? parsed : fallback;
  });
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function assignedFoot(value: unknown): BetaPod['assignedFoot'] {
  return value === 'left' || value === 'right' || value === 'unknown' || value === 'unassigned' ? value : 'unassigned';
}

function footSide(value: unknown): CalibrationProfile['foot'] {
  return value === 'left' || value === 'right' ? value : 'unknown';
}

function betaConnection(value: unknown): BetaPod['connection'] {
  return value === 'connected' || value === 'available' || value === 'disconnected' ? value : 'disconnected';
}

function calibrationQuality(value: unknown): CalibrationProfile['quality'] {
  return value === 'pass' || value === 'warn' || value === 'fail' ? value : 'warn';
}

function sessionSource(value: unknown): BetaSessionRecord['session']['source'] {
  return value === 'real_pod' || value === 'simulator' || value === 'imported' ? value : 'imported';
}

function sessionMode(value: unknown): BetaSessionRecord['session']['mode'] {
  return value === 'run' || value === 'walk' || value === 'treadmill' || value === 'test' || value === 'unknown' ? value : 'unknown';
}

function baselineStatus(value: unknown): BetaSessionRecord['baselineStatus'] {
  return value === 'baseline_enabled' || value === 'mature' ? value : 'preliminary';
}

function surfaceTag(value: unknown): BetaSessionContext['surface'] {
  return value === 'road' || value === 'trail' || value === 'track' || value === 'grass' || value === 'mixed' || value === 'treadmill'
    ? value
    : 'road';
}

function workoutTag(value: unknown): BetaSessionContext['workoutType'] {
  return value === 'easy_run' || value === 'long_run' || value === 'tempo' || value === 'intervals' || value === 'recovery' || value === 'walk' || value === 'test'
    ? value
    : 'easy_run';
}
