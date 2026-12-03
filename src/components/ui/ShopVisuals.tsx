import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ComponentProps, useEffect, useState } from 'react';
import { Image, ImageStyle, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, type } from '../../theme';

const artwork = {
  mascot: require('../../../Assets/illustrations/mascot.png'),
  groceries: require('../../../Assets/illustrations/groceries.png'),
  hardware: require('../../../Assets/illustrations/hardware.png'),
  drinks: require('../../../Assets/illustrations/drinks.png'),
  pets: require('../../../Assets/illustrations/pets.png'),
  supplies: require('../../../Assets/illustrations/supplies.png'),
  care: require('../../../Assets/illustrations/care.png'),
  cart: require('../../../Assets/illustrations/cart.png'),
  receipt: require('../../../Assets/illustrations/receipt.png'),
  analytics: require('../../../Assets/illustrations/analytics.png'),
  household: require('../../../Assets/illustrations/household.png'),
  chat: require('../../../Assets/illustrations/chat.png'),
  produce: require('../../../Assets/illustrations/produce.png'),
  dairy: require('../../../Assets/illustrations/dairy.png'),
  meat: require('../../../Assets/illustrations/meat.png'),
  bakery: require('../../../Assets/illustrations/bakery.png'),
  pantry: require('../../../Assets/illustrations/pantry.png'),
  snacks: require('../../../Assets/illustrations/snacks.png'),
  frozen: require('../../../Assets/illustrations/frozen.png'),
  celebrate: require('../../../Assets/illustrations/celebrate.png'),
};

export type Artwork = keyof typeof artwork;
type Icon = ComponentProps<typeof Feather>['name'];

export function ShopArt({ name, size = 52, style }: { name: Artwork; size?: number; style?: ImageStyle }) {
  return <Image accessible={false} source={artwork[name]} resizeMode="contain" style={[{ width: size, height: size }, style]} />;
}

export function listVisual(name: string): { art: Artwork; tint: string } {
  if (/hardware|tools?|diy/i.test(name)) return { art: 'hardware', tint: colors.yellowTint };
  if (/beer|wine|booze|alcohol|liquor|beverage|drinks/i.test(name)) return { art: 'drinks', tint: colors.lavenderTint };
  if (/walk|pet|dog|cat food/i.test(name)) return { art: 'pets', tint: colors.skyTint };
  if (/pharmacy|personal care/i.test(name)) return { art: 'care', tint: colors.lavenderTint };
  if (/clean|supplies|household/i.test(name)) return { art: 'supplies', tint: colors.skyTint };
  if (/grocery|groceries|produce|food|market/i.test(name)) return { art: 'groceries', tint: colors.primaryTint };
  return { art: 'cart', tint: colors.peachTint };
}

export function categoryVisual(name: string): { art: Artwork; tint: string } {
  if (/dairy|refrigerated/i.test(name)) return { art: 'dairy', tint: colors.yellowTint };
  if (/pantry/i.test(name)) return { art: 'pantry', tint: colors.peachTint };
  if (/produce|fruit|vegetable/i.test(name)) return { art: 'produce', tint: colors.primaryTint };
  if (/meat|seafood/i.test(name)) return { art: 'meat', tint: colors.peachTint };
  if (/bakery|bread/i.test(name)) return { art: 'bakery', tint: colors.yellowTint };
  if (/snack/i.test(name)) return { art: 'snacks', tint: colors.peachTint };
  if (/frozen/i.test(name)) return { art: 'frozen', tint: colors.skyTint };
  return listVisual(name);
}

export function IllustratedHeader({ title, subtitle, art, onBack, tint = colors.primaryTint }: {
  title: string; subtitle?: string; art: Artwork; onBack?: () => void; tint?: string;
}) {
  return (
    <View style={[styles.hero, { backgroundColor: tint }]}>
      {onBack && <ShopIcon icon="arrow-left" label="Go back" onPress={onBack} />}
      <View style={styles.heroCopy}>
        <Text accessibilityRole="header" style={type.h1}>{title}</Text>
        {!!subtitle && <Text style={type.bodySmall}>{subtitle}</Text>}
      </View>
      <ShopArt name={art} size={89} />
    </View>
  );
}

export function ShopIcon({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [styles.icon, pressed && styles.pressed]}><Feather color={colors.primary} size={21} name={icon} /></Pressable>;
}

export function ProgressTrack({ completed, total }: { completed: number; total: number }) {
  const percent = total > 0 ? Math.min(100, Math.max(0, completed / total * 100)) : 0;
  return <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, now: Math.round(percent), max: 100 }}
    style={styles.track}><View style={[styles.fill, { width: `${percent}%` }]} /></View>;
}

export function ShortcutTile({ title, art, tint, onPress }: { title: string; art: Artwork; tint: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.tile, { backgroundColor: tint }, pressed && styles.pressed]}>
    <ShopArt name={art} size={35} /><Text style={styles.tileText}>{title}</Text>
  </Pressable>;
}

type Destination = 'Home' | 'Lists' | 'Receipts' | 'Analytics' | 'Household';
const tabs: { label: Destination; icon: Icon }[] = [
  { label: 'Home', icon: 'home' }, { label: 'Lists', icon: 'shopping-cart' },
  { label: 'Receipts', icon: 'file-text' }, { label: 'Analytics', icon: 'bar-chart-2' },
  { label: 'Household', icon: 'users' },
];

export function ShopDock({ id, active }: { id?: string | null; active?: Destination }) {
  const router = useRouter();
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  if (keyboard) return null;
  return <View style={styles.dock}>
    {tabs.filter(({ label }) => id || label === 'Home').map(({ label, icon }) => (
      <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: active === label }}
        style={[styles.tab, active === label && styles.activeTab]} onPress={() => {
          if (active === label && label !== 'Lists') return;
          if (label === 'Home' || label === 'Lists') {
            // Home and Lists share the dashboard route. Reuse it below the current screen.
            router.dismissTo({ pathname: '/', params: { section: label === 'Lists' ? 'lists' : 'home', household: id ?? '' } });
          } else if (id) {
            const pathname = label === 'Receipts' ? '/household/[id]/receipts'
              : label === 'Analytics' ? '/household/[id]/analytics' : '/household/[id]';
            router.navigate({ pathname, params: { id } });
          }
        }}>
        <Feather name={icon} size={19} color={colors.primary} /><Text style={styles.tabText}>{label}</Text>
      </Pressable>
    ))}
  </View>;
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radii.xxl, padding: spacing.md, marginBottom: spacing.md },
  heroCopy: { flex: 1, gap: spacing.xs },
  icon: { minWidth: 44, minHeight: 44, borderRadius: radii.lg, backgroundColor: colors.primaryTint, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.7 },
  track: { height: 7, borderRadius: radii.pill, backgroundColor: '#102A2024', overflow: 'hidden', marginTop: spacing.xs },
  fill: { height: '100%', borderRadius: radii.pill, backgroundColor: '#519D19' },
  tile: { flex: 1, minWidth: 62, minHeight: 65, alignItems: 'center', justifyContent: 'center', gap: 2, padding: spacing.xs, borderRadius: radii.lg },
  tileText: { ...type.caption, color: colors.ink, textAlign: 'center', fontSize: 11 },
  dock: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.surface, borderRadius: radii.xxl, padding: spacing.xs, marginHorizontal: spacing.sm, marginBottom: spacing.xs },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: radii.lg },
  activeTab: { backgroundColor: colors.primaryTint },
  tabText: { ...type.caption, fontSize: 10, lineHeight: 14, color: colors.primary, textAlign: 'center' },
});
