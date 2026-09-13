import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../theme';

interface Props {
  connectedCount: number;
  calibrationReady: boolean;
  onPair: () => void;
  onCalibrate: () => void;
  onStartRun: () => void;
  onDismiss: () => void;
}

export function FirstRunGuide({
  connectedCount,
  calibrationReady,
  onPair,
  onCalibrate,
  onStartRun,
  onDismiss,
}: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.title}>First run setup</Text>
          <Text style={styles.subtitle}>Pair pods, calibrate the shoe setup, then record your first synced run.</Text>
        </View>
        <TouchableOpacity style={styles.closeButton} onPress={onDismiss} accessibilityLabel="Dismiss first run setup">
          <Ionicons name="close-outline" size={20} color={colors.textTertiary} />
        </TouchableOpacity>
      </View>

      <View style={styles.steps}>
        <GuideStep
          label="Pair pods"
          status={connectedCount > 0 ? `${connectedCount} connected` : 'Needed'}
          complete={connectedCount > 0}
          onPress={onPair}
        />
        <GuideStep
          label="Calibrate"
          status={calibrationReady ? 'Saved' : 'Needed'}
          complete={calibrationReady}
          onPress={onCalibrate}
        />
        <GuideStep
          label="First run"
          status={calibrationReady ? 'Ready' : 'After calibration'}
          complete={false}
          onPress={onStartRun}
          disabled={!calibrationReady}
        />
      </View>
    </View>
  );
}

function GuideStep({
  label,
  status,
  complete,
  disabled = false,
  onPress,
}: {
  label: string;
  status: string;
  complete: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.step, complete && styles.stepComplete, disabled && styles.stepDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.82}
    >
      <View style={[styles.stepIcon, complete && styles.stepIconComplete]}>
        <Ionicons name={complete ? 'checkmark-outline' : 'ellipse-outline'} size={15} color={complete ? colors.textInverse : colors.brand} />
      </View>
      <View style={styles.stepText}>
        <Text style={styles.stepLabel}>{label}</Text>
        <Text style={styles.stepStatus}>{status}</Text>
      </View>
      <Ionicons name="chevron-forward-outline" size={16} color={disabled ? colors.border : colors.textTertiary} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: colors.brandBorder,
    gap: 12,
  },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  headerText: { flex: 1 },
  title: { fontSize: 15, fontWeight: '900', color: colors.textPrimary },
  subtitle: { marginTop: 3, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgCardAlt,
  },
  steps: { gap: 8 },
  step: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.bgCardAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepComplete: { borderColor: colors.successBorder, backgroundColor: colors.successLight },
  stepDisabled: { opacity: 0.55 },
  stepIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brandLight,
  },
  stepIconComplete: { backgroundColor: colors.success },
  stepText: { flex: 1 },
  stepLabel: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  stepStatus: { marginTop: 1, fontSize: 11, color: colors.textTertiary },
});
