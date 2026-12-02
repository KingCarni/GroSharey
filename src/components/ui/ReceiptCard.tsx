import { Feather } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { ShopArt } from './ShopVisuals';
import { colors, radii, spacing, type } from '../../theme';

type Props = {
  storeName: string | null;
  totalAmount: number | null;
  currency: string;
  purchasedAt: string;
  itemCount?: number;
  parseStatus: string;
  needsReview?: boolean;
  thumbUri?: string | null;
  onPress?: () => void;
  testID?: string;
};

/**
 * Row-style receipt summary with optional thumbnail + tappable to open
 * the larger preview. Uses a colored parse-status pill for scanability.
 */
export function ReceiptCard({
  storeName,
  totalAmount,
  currency,
  purchasedAt,
  itemCount,
  parseStatus,
  needsReview,
  thumbUri,
  onPress,
  testID,
}: Props) {
  const status = needsReview && (parseStatus === 'complete' || parseStatus === 'parsed')
    ? { bg: colors.sunshine, fg: colors.ink, label: 'Review prices' }
    : statusStyle(parseStatus);
  const dateLabel = new Date(purchasedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const initial = storeName?.trim().charAt(0).toUpperCase() ?? '';
  const tints = [colors.skyTint, colors.peachTint, colors.lavenderTint, colors.primaryTint];
  const tint = tints[(initial.charCodeAt(0) || 0) % tints.length];
  const totalLabel = totalAmount == null ? 'Pending' : formatMoney(totalAmount, currency);

  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { borderLeftColor: tint }, pressed && styles.pressed]}
    >
      <View style={[styles.thumb, { backgroundColor: tint }]}>
        {thumbUri ? (
          <Image source={{ uri: thumbUri }} style={styles.thumbImage} />
        ) : (
          initial ? <Text style={styles.initial}>{initial}</Text> : <ShopArt name="receipt" size={35} />
        )}
      </View>
      <View style={styles.body}>
        <Text style={styles.store} numberOfLines={1}>{storeName ?? 'Unknown store'}</Text>
        <Text style={styles.date} numberOfLines={1}>{dateLabel}{itemCount ? ` · ${itemCount} ${itemCount === 1 ? 'item' : 'items'}` : ''}</Text>
        <View style={[styles.pill, { backgroundColor: status.bg }]}>
          <Text style={[styles.pillText, { color: status.fg }]}>{status.label}</Text>
        </View>
      </View>
      <View style={styles.trailing}>
        <Text style={styles.total} numberOfLines={1}>{totalLabel}</Text>
        {onPress && <Feather name="chevron-right" size={20} color={colors.subtle} />}
      </View>
    </Pressable>
  );
}

function formatMoney(amount: number, currency: string) {
  const value = Number(amount).toFixed(2);
  return `${currency || 'CAD'} $${value}`;
}

function statusStyle(status: string): { bg: string; fg: string; label: string } {
  switch (status) {
    case 'manual':
      return { bg: colors.primaryTint, fg: colors.primary, label: 'Edited manually' };
    case 'complete':
    case 'parsed':
      return { bg: colors.successSoft, fg: colors.success, label: 'Receipt parsed' };
    case 'processing':
      return { bg: colors.primaryTint, fg: colors.primary, label: 'Reading receipt…' };
    case 'error':
    case 'failed':
      return { bg: colors.dangerSoft, fg: colors.danger, label: 'Parse failed' };
    case 'pending':
    default:
      return { bg: colors.bgWarm, fg: colors.accentInk, label: 'Queued for parsing' };
  }
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderLeftWidth: 5,
    borderColor: colors.hairline,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  pressed: { opacity: 0.85 },
  thumb: {
    width: 52,
    height: 65,
    borderRadius: radii.md,
    backgroundColor: colors.sunshine,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
    overflow: 'hidden',
  },
  initial: { ...type.h2, color: colors.primary },
  thumbImage: { width: '100%', height: '100%' },
  body: { flex: 1 },
  store: { ...type.bodyStrong, color: colors.ink, fontSize: 16 },
  date: { ...type.caption, marginTop: 2 },
  pill: {
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  pillText: {
    fontFamily: 'Manrope_600SemiBold',
    fontSize: 11,
    letterSpacing: 0.4,
  },
  trailing: { alignItems: 'flex-end', marginLeft: spacing.sm },
  total: { ...type.bodyStrong, color: colors.primary, fontSize: 16 },
});
