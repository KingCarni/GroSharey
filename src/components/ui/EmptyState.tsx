import { Feather } from '@expo/vector-icons';
import { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { ShopArt } from './ShopVisuals';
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
      <View style={styles.illustration}>
        {icon === 'alert-circle' ? <Feather name={icon} size={28} color={colors.primary} />
          : <ShopArt name={icon === 'file-text' ? 'receipt' : icon === 'message-circle' ? 'chat'
            : icon === 'users' ? 'household' : icon === 'clock' ? 'analytics' : 'mascot'} size={62} />}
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
