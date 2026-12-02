import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import {
  AppScreen,
  EmptyState,
  GroceryItemRow,
  ItemDetailsModal,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
  TextField,
} from '../../src/components/ui';
import { dispatchQueuedPushNotifications } from '../../src/lib/notifications';
import { supabase } from '../../src/lib/supabase';
import { categoryVisual, IllustratedHeader, listVisual, ShopArt, ShopDock, ShopIcon } from '../../src/components/ui/ShopVisuals';
import { colors, radii, spacing, type } from '../../src/theme';
import type { GroceryItem, ShoppingSession } from '../../src/types/database';

type ItemDraft = {
  name: string;
  quantity: string;
  unit: string;
  brand: string;
  category: string;
  notes: string;
  isCompleted: boolean;
};

export default function GroceryListScreen() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const router = useRouter();
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [listInfo, setListInfo] = useState<{ name: string; household_id: string; households: { name: string } | null } | null>(null);
  const [listDraft, setListDraft] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [name, setName] = useState('');
  const [session, setSession] = useState<ShoppingSession | null>(null);
  const [selectedItem, setSelectedItem] = useState<GroceryItem | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [deletingItem, setDeletingItem] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    async function initial() {
      const [list] = await Promise.all([
        supabase.from('grocery_lists').select('name, household_id, households(name)').eq('id', id).is('deleted_at', null).maybeSingle(),
        loadItems(),
        loadSession(),
      ]);
      if (!cancelled) setListInfo(list.data as unknown as typeof listInfo);
      if (!cancelled) setInitialLoading(false);
    }
    void initial();
    const channel = supabase.channel(`items:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'grocery_items', filter: `list_id=eq.${id}` }, loadItems)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_sessions', filter: `list_id=eq.${id}` }, loadSession)
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function loadItems() {
    const { data, error } = await supabase
      .from('grocery_items')
      .select('*')
      .eq('list_id', id)
      .is('deleted_at', null)
      .order('position')
      .order('created_at');
    if (error) return Alert.alert('Could not load items', error.message);
    setItems(data ?? []);
  }

  async function loadSession() {
    const { data, error } = await supabase
      .from('shopping_sessions')
      .select('*')
      .eq('list_id', id)
      .eq('status', 'active')
      .maybeSingle();
    if (error) {
      console.warn('Could not refresh shopping session:', error.message);
      return;
    }
    setSession(data ?? null);
  }

  async function renameList() {
    if (!listDraft?.trim() || renaming) return;
    setRenaming(true);
    const { data, error } = await supabase
      .from('grocery_lists')
      .update({ name: listDraft.trim() })
      .eq('id', id)
      .is('deleted_at', null)
      .select('name, household_id, households(name)')
      .single();
    setRenaming(false);
    if (error) return Alert.alert('Could not rename list', error.message);
    setListInfo(data as unknown as typeof listInfo);
    setListDraft(null);
  }

  async function addItem() {
    if (!name.trim()) return;
    setAdding(true);
    const { error } = await supabase
      .from('grocery_items')
      .insert({ list_id: id, name: name.trim(), position: items.length });
    setAdding(false);
    if (error) return Alert.alert('Could not add item', error.message);
    setName('');
    await loadItems();
    void dispatchQueuedPushNotifications();
  }

  async function toggleItem(item: GroceryItem) {
    const completed = !item.is_completed;
    const { error } = await supabase
      .from('grocery_items')
      .update({
        is_completed: completed,
        completed_at: completed ? new Date().toISOString() : null,
        completed_by: completed ? (await supabase.auth.getUser()).data.user?.id ?? null : null,
      })
      .eq('id', item.id);
    if (error) return Alert.alert('Could not update item', error.message);
    await loadItems();
    void dispatchQueuedPushNotifications();
  }

  async function saveItem(draft: ItemDraft) {
    if (!selectedItem || !draft.name.trim()) return;
    const quantityText = draft.quantity.trim();
    const parsedQuantity = quantityText ? Number(quantityText) : null;
    if (quantityText && (!Number.isFinite(parsedQuantity) || (parsedQuantity ?? 0) < 0)) {
      Alert.alert('Invalid quantity', 'Enter a valid positive number or leave quantity blank.');
      return;
    }

    setSavingItem(true);
    const completedChanged = draft.isCompleted !== selectedItem.is_completed;
    const currentUserId = completedChanged && draft.isCompleted
      ? (await supabase.auth.getUser()).data.user?.id ?? null
      : selectedItem.completed_by;

    const { error } = await supabase
      .from('grocery_items')
      .update({
        name: draft.name.trim(),
        quantity: parsedQuantity,
        unit: draft.unit.trim() || null,
        brand: draft.brand.trim() || null,
        category: draft.category.trim() || null,
        notes: draft.notes.trim() || null,
        is_completed: draft.isCompleted,
        completed_at: completedChanged
          ? (draft.isCompleted ? new Date().toISOString() : null)
          : selectedItem.completed_at,
        completed_by: completedChanged
          ? (draft.isCompleted ? currentUserId : null)
          : selectedItem.completed_by,
      })
      .eq('id', selectedItem.id);
    setSavingItem(false);

    if (error) return Alert.alert('Could not save item', error.message);
    setSelectedItem(null);
    await loadItems();
    if (completedChanged) void dispatchQueuedPushNotifications();
  }

  function confirmDeleteItem() {
    if (!selectedItem) return;
    Alert.alert(
      'Delete item?',
      `${selectedItem.name} will be removed from this shared list.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deleteItem() },
      ],
    );
  }

  async function deleteItem() {
    if (!selectedItem) return;
    setDeletingItem(true);
    const { error } = await supabase
      .from('grocery_items')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', selectedItem.id);
    setDeletingItem(false);
    if (error) return Alert.alert('Could not delete item', error.message);
    setSelectedItem(null);
    await loadItems();
  }

  async function startShopping() {
    setSessionBusy(true);
    const { data, error } = await supabase.rpc('start_shopping_session', { shopping_list_id: id, store: null });
    setSessionBusy(false);
    if (error) return Alert.alert('Could not start shopping', error.message);

    if (typeof data === 'string') {
      const { data: createdSession } = await supabase
        .from('shopping_sessions')
        .select('*')
        .eq('id', data)
        .maybeSingle();
      setSession(createdSession ?? null);
    } else {
      await loadSession();
    }
    void dispatchQueuedPushNotifications();
  }

  async function finishShopping() {
    if (!session) return;
    setSessionBusy(true);
    const { error } = await supabase.rpc('finish_shopping_session', { session_id: session.id });
    setSessionBusy(false);
    if (error) return Alert.alert('Could not finish shopping', error.message);

    // End the trip immediately in the UI; the RPC also removes completed items.
    setSession(null);
    await Promise.all([loadItems(), loadSession()]);
    void dispatchQueuedPushNotifications();
    if (listInfo?.household_id) {
      const householdId = listInfo.household_id;
      Alert.alert('Shopping trip complete', 'Have a receipt to save?', [
        { text: 'Done', style: 'cancel' },
        { text: 'Add receipt', onPress: () => router.push({ pathname: '/household/[id]/receipts', params: { id: householdId } }) },
      ]);
    }
  }

  const categoryName = (item: GroceryItem) => item.category?.trim() || 'Other';
  const categories = useMemo(() => {
    const groups = new Map<string, GroceryItem[]>();
    for (const item of items) {
      const name = categoryName(item);
      const group = groups.get(name) ?? [];
      group.push(item);
      groups.set(name, group);
    }
    return [...groups];
  }, [items]);
  const completedCount = items.filter((item) => item.is_completed).length;
  const matching = categoryFilter && categories.some(([name]) => name === categoryFilter)
    ? items.filter((item) => categoryName(item) === categoryFilter) : items;
  const sections = session ? [
    { key: 'remaining', title: 'Remaining', data: matching.filter((item) => !item.is_completed) },
    { key: 'completed', title: 'Picked up', data: matching.filter((item) => item.is_completed) },
  ].filter(({ data }) => data.length > 0) : categories.map(([name, group]) => ({
    key: name, title: name, data: collapsed.includes(name) ? [] : group,
  }));
  function openReceipts() {
    if (listInfo) router.push({ pathname: '/household/[id]/receipts', params: { id: listInfo.household_id } });
  }
  const remaining = items.length - completedCount;
  const progress = items.length ? completedCount / items.length : 0;
  const stocked = items.length > 0 && remaining === 0;
  const animatedProgress = useRef(new Animated.Value(progress)).current;
  const [reduceMotion, setReduceMotion] = useState(true);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      animatedProgress.setValue(progress);
      return;
    }
    const animation = Animated.timing(animatedProgress, { toValue: progress, duration: 200, useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [animatedProgress, progress, reduceMotion]);

  if (initialLoading) {
    return <AppScreen><LoadingState label="Loading list" /></AppScreen>;
  }

  return (
    <AppScreen keyboard padded={false} footer={!session && listInfo ? <ShopDock id={listInfo.household_id} active="Lists" /> : undefined}>
      <View style={styles.body}>
        <View style={styles.headerBlock}>
          <View style={styles.brandRow}>
            <ShopIcon icon="arrow-left" label="Go back" onPress={() => router.back()} />
            <Text style={[type.h3, styles.brand]}>GroSharey</Text>
            {listInfo && <ShopIcon icon="edit-2" label="Rename list" onPress={() => setListDraft(listInfo.name)} />}
          </View>
          {listDraft !== null && (
            <View style={styles.renameForm}>
              <TextField label="List name" value={listDraft} onChangeText={setListDraft} onSubmitEditing={renameList} returnKeyType="done" autoFocus />
              <View style={styles.renameActions}>
                <SecondaryButton label="Cancel" fullWidth={false} disabled={renaming} onPress={() => setListDraft(null)} />
                <PrimaryButton label="Save name" fullWidth={false} loading={renaming} disabled={!listDraft.trim()} onPress={renameList} />
              </View>
            </View>
          )}
        </View>
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, sections.length === 0 && styles.emptyList]}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={<>
            <IllustratedHeader title={session ? 'Shopping Mode' : listInfo?.name ?? title ?? 'Shopping list'}
              subtitle={session ? `${listInfo?.name ?? title ?? 'Shopping list'} · Active trip` : listInfo?.households?.name}
              art={session ? 'mascot' : listVisual(listInfo?.name ?? title ?? '').art}
              tint={session ? colors.lime : colors.primaryTint} />
            <View style={styles.progressCard}>
              {stocked && <ShopArt name="celebrate" size={48} />}
              <View style={{ flex: 1 }}>
                <Text style={type.bodyStrong}>{stocked ? 'All stocked up!' : 'Shopping progress'}</Text>
                <Text accessibilityLiveRegion="polite" style={type.caption}>
                  {completedCount} of {items.length} picked up · {remaining} remaining
                </Text>
                <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }} style={styles.progressTrack}>
                  <Animated.View style={[styles.progressFill, { width: animatedProgress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
                </View>
              </View>
              <Text style={type.h2}>{Math.round(progress * 100)}%</Text>
            </View>
            {!session && <View style={styles.actionRow}>
              <View style={{ flex: 1 }}><PrimaryButton label="Start shopping" icon="shopping-cart" loading={sessionBusy} onPress={startShopping} /></View>
              {listInfo && <View style={{ flex: 1 }}><SecondaryButton label="Add receipt" icon="camera" onPress={openReceipts} /></View>}
            </View>}
            {session && categories.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: !categoryFilter }} onPress={() => setCategoryFilter(null)} style={[styles.filter, !categoryFilter && styles.filterActive]}><Text style={type.caption}>All</Text></Pressable>
              {categories.map(([name, group]) => <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: categoryFilter === name }}
                onPress={() => setCategoryFilter(name)} style={[styles.filter, categoryFilter === name && styles.filterActive]}>
                <ShopArt name={categoryVisual(name).art} size={22} /><Text style={type.caption}>{name} · {group.length}</Text>
              </Pressable>)}
            </ScrollView>}
          </>}
          ListEmptyComponent={<EmptyState icon="clipboard" title="What are we picking up?" body="Add your first item below." />}
          renderSectionHeader={({ section }) => {
            if (session) return <Text style={styles.groupTitle}>{section.title} ({section.data.length})</Text>;
            const { art, tint } = categoryVisual(section.title);
            const group = categories.find(([name]) => name === section.key)?.[1] ?? [];
            return <Pressable accessibilityRole="button" accessibilityState={{ expanded: !collapsed.includes(section.key) }}
              onPress={() => setCollapsed((values) => values.includes(section.key) ? values.filter((key) => key !== section.key) : [...values, section.key])}
              style={[styles.category, { backgroundColor: tint }]}>
              <ShopArt name={art} size={30} /><Text style={[type.bodyStrong, { flex: 1 }]}>{section.title}</Text>
              <Text style={type.caption}>{group.filter((item) => item.is_completed).length} / {group.length}</Text>
              <Feather name={collapsed.includes(section.key) ? 'chevron-right' : 'chevron-down'} size={18} color={colors.primary} />
            </Pressable>;
          }}
          renderItem={({ item }) => (
            <GroceryItemRow item={item} onToggle={toggleItem} onOpen={setSelectedItem} />
          )}
        />

        {session && <View style={styles.actionRow}>
          {listInfo && <ShopIcon icon="camera" label="Add receipt" onPress={openReceipts} />}
          <View style={{ flex: 1 }}><PrimaryButton label="Finish shopping" icon="flag" loading={sessionBusy} onPress={finishShopping} /></View>
        </View>}
        <View style={styles.addRow}>
          <TextField
            containerStyle={styles.addField}
            placeholder="Add an item"
            leftIcon="plus"
            value={name}
            onChangeText={setName}
            onSubmitEditing={addItem}
            returnKeyType="done"
          />
          <PrimaryButton label="Add" onPress={addItem} loading={adding} disabled={!name.trim()} fullWidth={false} style={styles.addButton} />
        </View>

      </View>

      <ItemDetailsModal
        visible={!!selectedItem}
        item={selectedItem}
        saving={savingItem}
        deleting={deletingItem}
        onClose={() => setSelectedItem(null)}
        onSave={saveItem}
        onDelete={confirmDeleteItem}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  headerBlock: { marginBottom: 0 },
  renameForm: { marginBottom: spacing.md },
  renameActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  brand: { flex: 1, textAlign: 'center', color: colors.primary },
  progressCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.xl, borderColor: colors.hairline, borderWidth: 1, padding: spacing.md, marginBottom: spacing.sm },
  groupTitle: { ...type.h3, color: colors.primary, paddingVertical: spacing.sm },
  progressTrack: { height: 8, marginTop: spacing.xs, borderRadius: radii.pill, backgroundColor: colors.primaryTint, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radii.pill, backgroundColor: '#519D19' },
  category: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radii.lg, paddingHorizontal: spacing.sm, minHeight: 44, marginTop: spacing.sm },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  filters: { gap: spacing.xs, paddingVertical: spacing.xs },
  filter: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 40, paddingHorizontal: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.hairline },
  filterActive: { backgroundColor: colors.primaryTint },
  addRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.sm },
  addField: { flex: 1, marginBottom: 0 },
  addButton: { minHeight: 52, borderRadius: radii.lg, marginTop: 0 },
  list: { paddingBottom: spacing.md },
  emptyList: { flexGrow: 1 },
});
