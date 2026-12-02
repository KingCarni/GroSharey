import { Feather } from '@expo/vector-icons';
import { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { colors, radii, spacing, type } from '../../theme';

type FeatherName = ComponentProps<typeof Feather>['name'];

type Props = {
  title: string;
  body?: string;
  icon?: FeatherName;
  action?: ReactNode;
  tone?: 'default' | 'warm';
  style?: ViewStyle;
};

/**
 * Consistent empty state for lists, panels and screens. Small illustrated
 * medallion + copy + optional action slot.
 */
export function EmptyState({ title, body, icon = 'inbox', action, tone = 'default', style }: Props) {
  return (
    <View style={[styles.wrap, tone === 'warm' && styles.wrapWarm, style]}>
      <View style={styles.illustration} accessible={false}>
        <View style={styles.spark}><Feather name="zap" size={13} color={colors.ink} /></View>
        <View style={[styles.medallion, tone === 'warm' && styles.medallionWarm]}>
          <Feather name={icon} size={26} color={colors.primary} />
        </View>
      </View>
      <Text style={styles.title}>{title}</Text>
      {!!body && <Text style={styles.body}>{body}</Text>}
      {action && <View style={styles.action}>{action}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radii.xl,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
  },
  wrapWarm: {
    backgroundColor: colors.bgWarm,
    borderColor: colors.hairlineWarm,
  },
  illustration: { marginBottom: spacing.sm },
  spark: { position: 'absolute', right: -12, top: -2, zIndex: 1, backgroundColor: colors.sunshine, borderRadius: radii.pill, padding: 5 },
  medallion: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionWarm: {
    backgroundColor: colors.surface,
  },
  title: {
    ...type.h3,
    color: colors.ink,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  body: {
    ...type.body,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 320,
  },
  action: { marginTop: spacing.lg, alignSelf: 'stretch' },
});
