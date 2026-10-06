import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { CalibrationProfile } from '@substride/analytics';
import { Section } from '../components/Section';
import { MetricRow } from '../components/MetricRow';
import { StatusBadge } from '../components/StatusBadge';
import type { BetaPod } from '../domain/betaAppModel';
import type { CalibrationStage, CalibrationStageCapture } from '../services/podSessionImport';
import { colors, radius } from '../theme';

interface StepDef {
  id: string;
  label: string;
  description: string;
  tip: string;
  status: 'pass' | 'warn' | 'fail' | 'pending' | 'skipped';
}

const CALIBRATION_STEPS: StepDef[] = [
  {
    id: 'no_load',
    label: 'No-load baseline',
    description: 'Pod off foot, lying flat. Captures sensor resting state.',
    tip: 'Place the insole flat on a table for 5–10 seconds. Avoid vibration.',
    status: 'pass',
  },
  {
    id: 'standing',
    label: 'Standing still',
    description: 'Stand normally on both feet for 10 seconds.',
    tip: 'Distribute weight evenly. Stand naturally — avoid leaning.',
    status: 'pass',
  },
  {
    id: 'weight_shift',
    label: 'Controlled weight shift',
    description: 'Shift weight slowly from medial to lateral edge and back.',
    tip: 'Three slow cycles from inner to outer edge. Keep knees straight.',
    status: 'pass',
  },
  {
    id: 'walk',
    label: 'Walk 10 steps',
    description: 'Walk naturally at normal pace.',
    tip: 'Walk at your regular cadence. No need to exaggerate heel strike or toe-off.',
    status: 'pass',
  },
  {
    id: 'jog',
    label: 'Optional short jog',
    description: 'Jog 30 seconds to capture dynamic load range.',
    tip: 'Easy pace only. This step improves gain calibration accuracy.',
    status: 'skipped',
  },
  {
    id: 'known_weight',
    label: 'Known-weight validation',
    description: 'Step on scale with known body weight to anchor pressure scale.',
    tip: 'Future feature — requires known-weight protocol support.',
    status: 'pending',
  },
];

type CalibrationDraft = {
  noLoad: CalibrationStageCapture[];
  dynamic: CalibrationStageCapture[];
  status: 'idle' | 'capturing' | 'ready' | 'saved' | 'error';
  message: string;
};

interface Props {
  calibration: CalibrationProfile;
  pods?: BetaPod[];
  calibrations?: CalibrationProfile[];
  activeShoeName?: string;
  activeShoeId?: string;
  draft?: CalibrationDraft;
  onCaptureStage?: (stage: CalibrationStage) => Promise<void> | void;
  onSaveCalibration?: () => void;
}

export function CalibrationScreen({
  calibration,
  pods = [],
  calibrations = [],
  activeShoeName = 'Current shoe',
  activeShoeId,
  draft,
  onCaptureStage,
  onSaveCalibration,
}: Props) {
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const connectedFootPods = useMemo(() => pods.filter((pod) => (
    pod.connection === 'connected'
    && (pod.assignedFoot === 'left' || pod.assignedFoot === 'right')
  )), [pods]);
  const realFootPods = useMemo(() => connectedFootPods.filter((pod) => !pod.id.startsWith('SIM-')), [connectedFootPods]);
  const guidedPods = realFootPods.length > 0 ? realFootPods : connectedFootPods;
  const savedProfiles = useMemo(() => {
    const guidedIds = new Set(guidedPods.map((pod) => pod.id));
    return calibrations.filter((profile) => (
      guidedIds.has(profile.podId)
      && (!activeShoeId || profile.shoeId === activeShoeId || profile.shoeId == null)
    ));
  }, [activeShoeId, calibrations, guidedPods]);
  const displayCalibration = savedProfiles[0] ?? calibration;
  const noLoadDone = (draft?.noLoad.length ?? 0) > 0;
  const dynamicDone = (draft?.dynamic.length ?? 0) > 0;
  const isCapturing = draft?.status === 'capturing';
  const canCapture = guidedPods.length > 0 && Boolean(onCaptureStage) && !isCapturing;
  const canSave = noLoadDone && dynamicDone && Boolean(onSaveCalibration) && !isCapturing;

  const qualityColor = displayCalibration.quality === 'pass'
    ? colors.success
    : displayCalibration.quality === 'warn'
    ? colors.warning
    : colors.error;

  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <Section title="Guided calibration" subtitle={activeShoeName}>
        <Text style={styles.note}>
          Complete both captures for each connected pod. SubStride saves the resulting calibration locally and syncs it to your account when cloud sync is active.
        </Text>
        {guidedPods.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No real pods connected</Text>
            <Text style={styles.emptyText}>Pair at least one left or right pod before calibration.</Text>
          </View>
        ) : (
          <View style={styles.podList}>
            {guidedPods.map((pod) => (
              <View key={pod.id} style={styles.podChip}>
                <Text style={styles.podChipText}>{pod.assignedFoot === 'left' ? 'Left' : 'Right'} · {pod.nickname ?? pod.serialNumber}</Text>
              </View>
            ))}
          </View>
        )}
        {realFootPods.length === 0 && connectedFootPods.length > 0 ? (
          <Text style={styles.devNote}>Simulator pods can exercise the flow, but real beta calibration requires hardware pods.</Text>
        ) : null}

        <ActionStep
          title="1. No-load baseline"
          body="Place each liner flat and keep it still. This captures sensor resting offsets and noise."
          status={noLoadDone ? 'Captured' : 'Needed'}
          complete={noLoadDone}
          disabled={!canCapture}
          buttonLabel={isCapturing ? 'Capturing...' : 'Capture no-load'}
          onPress={() => onCaptureStage?.('no_load')}
        />
        <ActionStep
          title="2. Dynamic load"
          body="Put the liners in the shoes, stand normally, then walk naturally until capture finishes."
          status={dynamicDone ? 'Captured' : noLoadDone ? 'Ready' : 'After no-load'}
          complete={dynamicDone}
          disabled={!canCapture || !noLoadDone}
          buttonLabel={isCapturing ? 'Capturing...' : 'Capture dynamic load'}
          onPress={() => onCaptureStage?.('dynamic')}
        />

        {draft?.message ? (
          <Text style={[
            styles.captureMessage,
            draft.status === 'error' && styles.captureMessageError,
            draft.status === 'saved' && styles.captureMessageGood,
          ]}>
            {draft.message}
          </Text>
        ) : null}

        <TouchableOpacity
          style={[styles.saveButton, !canSave && styles.saveButtonDisabled]}
          onPress={onSaveCalibration}
          disabled={!canSave}
          activeOpacity={0.82}
        >
          <Text style={styles.saveButtonText}>Save calibration</Text>
        </TouchableOpacity>
      </Section>

      <Section title="Saved calibration profiles">
        {savedProfiles.length === 0 ? (
          <Text style={styles.note}>No saved calibration profile exists for this connected shoe setup yet.</Text>
        ) : (
          savedProfiles.map((profile) => (
            <View key={profile.id} style={styles.savedProfile}>
              <View style={styles.savedProfileText}>
                <Text style={styles.savedProfileName}>{profile.foot === 'left' ? 'Left' : 'Right'} pod</Text>
                <Text style={styles.savedProfileMeta}>
                  {new Date(profile.createdAt).toLocaleString()} · {profile.badChannels.length} flagged channel{profile.badChannels.length === 1 ? '' : 's'}
                </Text>
              </View>
              <StatusBadge status={profile.quality} />
            </View>
          ))
        )}
      </Section>

      {/* Current calibration summary */}
      <Section title="Calibration status">
        <View style={[styles.qualityBanner, { backgroundColor: qualityColor + '18', borderColor: qualityColor + '44' }]}>
          <View style={[styles.qualityDot, { backgroundColor: qualityColor }]} />
          <View style={styles.qualityText}>
            <Text style={[styles.qualityLabel, { color: qualityColor }]}>
              {savedProfiles.length === 0
                ? 'No saved real-pod calibration'
                : displayCalibration.quality === 'pass'
                ? 'Calibration passed'
                : displayCalibration.quality === 'warn'
                ? 'Calibration warning'
                : 'Calibration failed'}
            </Text>
            <Text style={styles.qualitySubtitle}>
              {savedProfiles.length === 0
                ? 'Complete guided calibration before using real pod data for beta results.'
                : displayCalibration.quality === 'pass'
                ? 'All zones are within acceptable ranges.'
                : displayCalibration.quality === 'warn'
                ? 'Some zones have elevated noise or reduced dynamic range.'
                : 'One or more zones are stuck or saturated. Results should not be saved until hardware is fixed.'}
            </Text>
          </View>
        </View>
        <MetricRow label="Quality" value={savedProfiles.length === 0 ? 'NOT SAVED' : displayCalibration.quality.toUpperCase()} />
        <MetricRow
          label="Bad channels"
          value={`${displayCalibration.badChannels.length}`}
          detail={displayCalibration.badChannels.length > 0 ? displayCalibration.badChannels.map((b) => `zone ${b.zoneIndex + 1}: ${b.codes.join(', ')}`).join(' · ') : 'All zones clear'}
        />
        <MetricRow label="Shoe profile" value={displayCalibration.shoeId ?? 'Not linked'} />
        <MetricRow label="Pod" value={displayCalibration.podId} />
        <MetricRow label="Foot" value={displayCalibration.foot} />
      </Section>

      {/* Calibration steps */}
      <Section title="Calibration protocol" subtitle="Tap each step for instructions">
        {CALIBRATION_STEPS.map((step) => (
          <TouchableOpacity
            key={step.id}
            style={styles.step}
            onPress={() => setExpandedStep(expandedStep === step.id ? null : step.id)}
            activeOpacity={0.7}
          >
            <View style={styles.stepRow}>
              <View style={styles.stepLabel}>
                <Text style={styles.stepName}>{step.label}</Text>
                <Text style={styles.stepDesc}>{step.description}</Text>
              </View>
              <StatusBadge status={step.status} />
            </View>
            {expandedStep === step.id ? (
              <View style={styles.stepTip}>
                <Text style={styles.tipLabel}>Tip</Text>
                <Text style={styles.tipText}>{step.tip}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ))}
      </Section>

      {/* What these steps check */}
      <Section title="What calibration checks">
        <MetricRow label="Stuck low/high" value="" detail="Zone reads near 0 or 4095 at rest — unusable" />
        <MetricRow label="Saturated" value="" detail="Zone maxes out under normal load — gain too low" />
        <MetricRow label="Too noisy" value="" detail="Noise standard deviation exceeds threshold" />
        <MetricRow label="No dynamic response" value="" detail="Zone doesn't change between no-load and walking" />
        <Text style={styles.note}>
          Calibration failures are treated as hardware or setup errors. Fix the pod, insole placement,
          or sensor connection before using the run for results.
        </Text>
      </Section>
    </ScrollView>
  );
}

function ActionStep({
  title,
  body,
  status,
  complete,
  disabled,
  buttonLabel,
  onPress,
}: {
  title: string;
  body: string;
  status: string;
  complete: boolean;
  disabled: boolean;
  buttonLabel: string;
  onPress: () => void;
}) {
  return (
    <View style={[styles.actionStep, complete && styles.actionStepDone]}>
      <View style={styles.actionStepText}>
        <Text style={styles.actionStepTitle}>{title}</Text>
        <Text style={styles.actionStepBody}>{body}</Text>
        <Text style={[styles.actionStepStatus, complete && styles.actionStepStatusDone]}>{status}</Text>
      </View>
      <TouchableOpacity
        style={[styles.captureButton, disabled && styles.captureButtonDisabled]}
        onPress={onPress}
        disabled={disabled}
        activeOpacity={0.82}
      >
        <Text style={styles.captureButtonText}>{buttonLabel}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  podList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 4 },
  podChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, backgroundColor: colors.brandLight, borderWidth: 1, borderColor: colors.brandBorder },
  podChipText: { fontSize: 12, fontWeight: '800', color: colors.brand },
  emptyState: { marginTop: 12, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgCardAlt },
  emptyTitle: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  emptyText: { marginTop: 3, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  devNote: { marginTop: 8, fontSize: 12, lineHeight: 17, color: colors.textTertiary },
  actionStep: {
    marginTop: 12,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.bgCardAlt,
    gap: 10,
  },
  actionStepDone: { borderColor: colors.successBorder, backgroundColor: colors.successLight },
  actionStepText: { gap: 3 },
  actionStepTitle: { fontSize: 14, fontWeight: '900', color: colors.textPrimary },
  actionStepBody: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  actionStepStatus: { fontSize: 11, fontWeight: '800', color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0 },
  actionStepStatusDone: { color: colors.success },
  captureButton: { alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.brand },
  captureButtonDisabled: { opacity: 0.45 },
  captureButtonText: { fontSize: 13, fontWeight: '900', color: colors.textInverse },
  captureMessage: { marginTop: 12, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  captureMessageError: { color: colors.error, fontWeight: '700' },
  captureMessageGood: { color: colors.success, fontWeight: '700' },
  saveButton: { alignItems: 'center', marginTop: 12, paddingVertical: 11, borderRadius: radius.md, backgroundColor: colors.success },
  saveButtonDisabled: { opacity: 0.45 },
  saveButtonText: { fontSize: 13, fontWeight: '900', color: colors.textInverse },
  savedProfile: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderLight },
  savedProfileText: { flex: 1 },
  savedProfileName: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  savedProfileMeta: { marginTop: 2, fontSize: 11, color: colors.textTertiary },
  qualityBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    marginBottom: 14,
  },
  qualityDot: { width: 10, height: 10, borderRadius: 5, marginTop: 3, flexShrink: 0 },
  qualityText: { flex: 1 },
  qualityLabel: { fontSize: 14, fontWeight: '700' },
  qualitySubtitle: { marginTop: 3, fontSize: 12, color: colors.textSecondary, lineHeight: 17 },
  step: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderLight,
    paddingVertical: 12,
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stepLabel: { flex: 1 },
  stepName: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  stepDesc: { marginTop: 2, fontSize: 12, color: colors.textTertiary, lineHeight: 17 },
  stepTip: {
    marginTop: 10,
    padding: 12,
    backgroundColor: colors.brandLight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandBorder,
  },
  tipLabel: { fontSize: 10, fontWeight: '700', color: colors.brand, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 4 },
  tipText: { fontSize: 13, color: colors.brandDark, lineHeight: 19 },
  note: { marginTop: 10, fontSize: 12, lineHeight: 17, color: colors.textTertiary },
});
