import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { scoreCategory } from '@substride/analytics';
import type { BetaRunComputation } from '../domain/betaAppModel';
import { connectionSummary, labelForSurface, labelForWorkout } from '../domain/betaAppModel';
import { Section } from '../components/Section';
import { MetricRow } from '../components/MetricRow';
import { ScoreRing } from '../components/ScoreRing';
import { CategoryScoreBar } from '../components/CategoryScoreBar';
import { SimBadge } from '../components/SimBadge';
import { colors, radius } from '../theme';

interface Props {
  computed: BetaRunComputation;
  isRunning: boolean;
  devMode?: boolean;
  hasRealPods?: boolean;
  hardwareReady?: boolean;
  onStartRun: () => void;
  onEndRun: () => void;
  onOpenPairing?: () => void;
  onOpenCalibration?: () => void;
}

const DISTRIBUTION_LABELS: Record<string, string> = {
  heel: 'Heel',
  midfoot: 'Midfoot',
  forefoot: 'Forefoot',
  toe: 'Toe',
};

export function RunSummaryScreen({
  computed,
  isRunning,
  devMode = false,
  hasRealPods = false,
  hardwareReady = false,
  onStartRun,
  onEndRun,
  onOpenPairing,
  onOpenCalibration,
}: Props) {
  const { session, metrics, explanation, context, activeShoe, baseline } = computed;
  const totalLoad = metrics.totalTrainingLoad.value;
  const mechanicalLoad = metrics.mechanicalLoad.value;
  const perceivedLoad = metrics.perceivedLoad.value;
  const category = scoreCategory(totalLoad.score0To100);
  const dist = metrics.heelMidForeToeDistribution.value;
  const displayPods = devMode
    ? computed.connectedPods
    : computed.connectedPods.filter((pod) => !pod.id.startsWith('SIM-'));
  const podSummary = connectionSummary(displayPods);
  const canRecord = devMode || hardwareReady;
  const primaryAction = isRunning
    ? onEndRun
    : canRecord
      ? onStartRun
      : hasRealPods
        ? onOpenCalibration
        : onOpenPairing;
  const primaryLabel = isRunning
    ? 'End run'
    : canRecord
      ? 'Start run'
      : hasRealPods
        ? 'Calibrate pods'
        : 'Pair pods';

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      {/* Sim indicator */}
      {devMode ? (
        <View style={styles.simRow}>
          <SimBadge label={session.label} />
        </View>
      ) : null}

      <Section title="Ready to run">
        <View style={styles.readyGrid}>
          <View style={styles.readyItem}>
            <Text style={styles.readyValue}>{podSummary.mode === 'two_pods' ? '2 pods' : podSummary.mode === 'one_pod' ? '1 pod' : 'Not paired'}</Text>
            <Text style={styles.readyLabel}>Tracking</Text>
          </View>
          <View style={styles.readyItem}>
            <Text style={styles.readyValue}>{activeShoe?.name ?? 'No shoe'}</Text>
            <Text style={styles.readyLabel}>Shoe</Text>
          </View>
          <View style={styles.readyItem}>
            <Text style={styles.readyValue}>{labelForSurface(context.surface)}</Text>
            <Text style={styles.readyLabel}>Surface</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[styles.saveBtn, isRunning && styles.endBtn, !primaryAction && styles.saveBtnDisabled]}
          onPress={primaryAction}
          disabled={!primaryAction}
          activeOpacity={0.8}
        >
          <Text style={styles.saveBtnText}>{primaryLabel}</Text>
        </TouchableOpacity>
        <Text style={styles.runFlowNote}>
          {isRunning
            ? 'Recording command sent to connected pods. Ending the run imports the latest pod logs.'
            : canRecord
              ? 'Start sends the recording command to connected pods.'
              : hasRealPods
                ? 'Calibrate the connected pods before recording your first beta run.'
                : 'Pair SubStride pods before recording a beta run.'}
        </Text>
      </Section>

      {!devMode ? (
        <>
          <Section title="Run data">
            <Text style={styles.productionText}>
              Run analysis appears after a calibrated pod run is recorded and synced. SubStride does not show simulator metrics in normal mode.
            </Text>
          </Section>
          <View style={styles.notice}>
            <Text style={styles.noticeText}>
              These are experimental beta indicators. Total Session Load combines Mechanical Load and
              Perceived Load when available. These metrics are not medical-grade measurements
              and should not be used as clinical guidance. Consult a professional for persistent pain or injury concern.
            </Text>
          </View>
        </>
      ) : (
        <>
      {/* Hero: Total Session Load (gated on confidence) */}
      <Section>
        <View style={styles.heroContent}>
          {metrics.confidence.scoreShowable ? (
            <>
              <ScoreRing score={totalLoad.score0To100} category={category} size={128} label="Session Load" />
              {metrics.confidence.level !== 'high' ? (
                <Text style={styles.confidenceNote}>
                  Confidence: {metrics.confidence.level}
                  {metrics.confidence.reasonCodes.length ? ` · ${metrics.confidence.reasonCodes.join(', ')}` : ''}
                </Text>
              ) : null}
            </>
          ) : (
            <View style={styles.blockedBox}>
              <Text style={styles.blockedTitle}>Session Load unavailable</Text>
              <Text style={styles.blockedText}>
                This run's data quality is too low for a confident score
                {metrics.confidence.blocking.length ? `: ${metrics.confidence.blocking.join(', ')}` : ''}.
                Re-run calibration and record a longer, cleaner session.
              </Text>
            </View>
          )}
          <View style={styles.heroDivider} />
          <View style={styles.heroRight}>
            <Text style={styles.explanationText}>{explanation}</Text>
          </View>
        </View>
      </Section>

      <Section title="Session load breakdown" subtitle="Beta load uses SubStride mechanical data plus your entered effort">
        <MetricRow
          label="Total Session Load"
          value={`${totalLoad.score0To100}/100`}
          detail={
            totalLoad.missingStreams.includes('perceived')
              ? 'Mechanical-only estimate because effort was not supplied'
              : `Weighted ${Math.round(totalLoad.weights.mechanical * 100)}% mechanical + ${Math.round(totalLoad.weights.perceived * 100)}% perceived`
          }
          accent
        />
        <MetricRow
          label="Mechanical Load"
          value={`${mechanicalLoad.score0To100}/100`}
          detail={`Relative dose ${mechanicalLoad.rawDose.toFixed(0)} · ${mechanicalLoad.dosePer1000Steps.toFixed(0)} per 1k steps`}
        />
        <MetricRow
          label="Perceived Load"
          value={perceivedLoad.score0To100 == null ? 'Not set' : `${perceivedLoad.score0To100}/100`}
          detail={
            perceivedLoad.rawRpeMinutes == null
              ? 'Enter effort after the run to include RPE-minutes'
              : `${perceivedLoad.rawRpeMinutes.toFixed(0)} RPE-minutes · effort ${perceivedLoad.rpe0To10}/10`
          }
        />
      </Section>

      {/* Key run metrics */}
      <Section title="Run metrics">
        <MetricRow
          label="Cadence"
          value={`${metrics.cadence.value.toFixed(1)} spm`}
          detail="Steps per minute (estimated)"
        />
        <MetricRow
          label="Ground contact"
          value={`${metrics.contactTime.value.toFixed(0)} ms`}
          detail="Load-threshold contact window estimate"
        />
        <MetricRow
          label="Peak load"
          value={metrics.peakLoad.value.toFixed(0)}
          detail="95th percentile · relative units"
        />
        <MetricRow
          label="Fatigue shift"
          value={`${metrics.fatigueShift.value.toFixed(1)}%`}
          detail="Forefoot load change: first half vs. second half"
        />
        <MetricRow
          label="Medial/lateral balance"
          value={`${metrics.medialLateralBalance.value.toFixed(0)}/100`}
          detail="Higher is more balanced"
        />
      </Section>

      {/* Category scores */}
      <Section title="Category scores" subtitle="Relative load indicators — not medical measurements. Region scores show where load sat (neutral), not good or bad.">
        {/* Evaluative indicators keep the good↔concern gradient. */}
        <CategoryScoreBar label="Load balance" value={metrics.categoryScores.loadBalance.value} sublabel="Medial vs. lateral relative load · higher is more even" higherIsBetter />
        <CategoryScoreBar label="Impact load" value={metrics.categoryScores.impactLoad.value} sublabel="Pressure + IMU impact proxy · higher = sharper impact" />
        <CategoryScoreBar label="Fatigue proxy" value={metrics.categoryScores.fatigueShift.value} sublabel="Forefoot load shift over run · higher = more drift" />
        {/* Pure distribution indicators are neutral magnitude, not good/bad. */}
        <CategoryScoreBar label="Forefoot / metatarsal" value={metrics.categoryScores.forefootMetatarsalLoad.value} sublabel="Share of load in forefoot zones" neutral />
        <CategoryScoreBar label="Heel load" value={metrics.categoryScores.heelLoad.value} sublabel="Share of load in heel zones" neutral />
        <CategoryScoreBar label="Arch / midfoot" value={metrics.categoryScores.archMidfootLoad.value} sublabel="Share of load in midfoot zones" neutral />
        <CategoryScoreBar label="Toe-off contribution" value={metrics.categoryScores.toeOffContribution.value} sublabel="Share of load in toe zones (late stance)" neutral />
      </Section>

      {/* Load distribution */}
      <Section title="Foot load distribution">
        <View style={styles.distRow}>
          {Object.entries(dist).map(([key, val]) => (
            <View key={key} style={styles.distCell}>
              <Text style={styles.distPct}>{(val * 100).toFixed(0)}%</Text>
              <View style={[styles.distBar, { height: Math.max(4, val * 80) }]} />
              <Text style={styles.distLabel}>{DISTRIBUTION_LABELS[key] ?? key}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.distNote}>
          Relative fraction of total load by region. Not validated kPa or Newtons.
        </Text>
      </Section>

      {/* Post-run context */}
      <Section title="Session context">
        <MetricRow label="Source" value="Simulator" detail="Uses the same analytics path as imported pod data" />
        <MetricRow label="Shoe" value={activeShoe?.name ?? 'No shoe selected'} />
        <MetricRow label="Surface" value={labelForSurface(context.surface)} />
        <MetricRow label="Workout" value={labelForWorkout(context.workoutType)} />
        <MetricRow label="Pain" value={`${context.painScore0To10}/10`} detail="Saved with session for baseline filtering" />
        <MetricRow label="Effort" value={`${context.perceivedEffort0To10}/10`} />
        {baseline.includedRunCount < 5 ? (
          <MetricRow
            label="Baseline"
            value="Building"
            detail={`${Math.min(5, baseline.includedRunCount)} of 5 clean baseline runs included`}
          />
        ) : null}
        <MetricRow label="Frames" value={`${computed.frames.length.toLocaleString()}`} detail="Calibrated pressure frames" />
        <MetricRow label="Steps detected" value={`${metrics.steps.length}`} detail="Gait events segmented" />
      </Section>

      {/* Limitations notice */}
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          These are experimental beta indicators. Total Session Load combines Mechanical Load and
          Perceived Load when available. These metrics are not medical-grade measurements
          and should not be used as clinical guidance. Consult a professional for persistent pain or injury concern.
        </Text>
      </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  simRow: { marginBottom: 10 },
  readyGrid: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  readyItem: { flex: 1, padding: 10, borderRadius: radius.md, backgroundColor: colors.bgCardAlt, borderWidth: 1, borderColor: colors.border },
  readyValue: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  readyLabel: { marginTop: 3, fontSize: 10, fontWeight: '700', color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.4 },
  saveBtn: { alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.brand },
  endBtn: { backgroundColor: colors.error },
  saveBtnDisabled: { opacity: 0.5 },
  saveBtnText: { fontSize: 13, fontWeight: '800', color: colors.textInverse },
  runFlowNote: { marginTop: 8, fontSize: 11, lineHeight: 16, color: colors.textTertiary, textAlign: 'center' },
  productionText: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  heroContent: { gap: 20 },
  heroDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderLight },
  heroRight: { gap: 10 },
  confidenceNote: { fontSize: 11, color: colors.textTertiary, textAlign: 'center', lineHeight: 16 },
  blockedBox: { padding: 14, borderRadius: radius.md, backgroundColor: colors.bgCardAlt, borderWidth: 1, borderColor: colors.border, gap: 6 },
  blockedTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  blockedText: { fontSize: 12, lineHeight: 18, color: colors.textSecondary },
  explanationText: { fontSize: 13, lineHeight: 20, color: colors.textSecondary },
  distRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end', height: 110, marginBottom: 12 },
  distCell: { alignItems: 'center', gap: 6, flex: 1 },
  distPct: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  distBar: { width: 28, backgroundColor: colors.brand, borderRadius: radius.sm, marginBottom: 4 },
  distLabel: { fontSize: 10, fontWeight: '600', color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.3 },
  distNote: { fontSize: 11, color: colors.textTertiary, lineHeight: 16 },
  notice: {
    marginBottom: 20,
    padding: 14,
    backgroundColor: colors.bgCardAlt,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  noticeText: { fontSize: 12, color: colors.textTertiary, lineHeight: 18 },
});
