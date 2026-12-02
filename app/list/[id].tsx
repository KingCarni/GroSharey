import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import {
  AppHeader,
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
  const [listInfo, setListInfo] = useState<{ name: string; household_id: string } | null>(null);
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
        supabase.from('grocery_lists').select('name, household_id').eq('id', id).is('deleted_at', null).maybeSingle(),
        loadItems(),
        loadSession(),
      ]);
      if (!cancelled) setListInfo(list.data);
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
      .select('name, household_id')
      .single();
    setRenaming(false);
    if (error) return Alert.alert('Could not rename list', error.message);
    setListInfo(data);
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

  const sections = useMemo(() => {
    const categories = new Map<string, GroceryItem[]>();
    const completed: GroceryItem[] = [];
    for (const item of items) {
      if (item.is_completed) {
        completed.push(item);
        continue;
      }
      const title = item.category?.trim() || 'To pick up';
      const group = categories.get(title) ?? [];
      group.push(item);
      categories.set(title, group);
    }
    const groups = Array.from(categories, ([title, data]) => ({ key: `category:${title}`, title, data }));
    if (completed.length) groups.push({ key: 'completed', title: 'Picked up', data: completed });
    return groups;
  }, [items]);
  const completedCount = sections.find((section) => section.key === 'completed')?.data.length ?? 0;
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
    <AppScreen keyboard padded={false}>
      <View style={styles.body}>
        <View style={styles.headerBlock}>
          <AppHeader title={listInfo?.name ?? title ?? 'Shopping list'} onBack={() => router.back()} compact
            right={listInfo && listDraft === null ? <SecondaryButton label="Rename" icon="edit-2" fullWidth={false}
              onPress={() => setListDraft(listInfo.name)} /> : undefined} />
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
            <View style={[styles.progressCard, session && styles.progressActive]}>
              <Text style={[styles.progressTitle, session && styles.onForest]}>{session ? 'Shopping in progress' : 'List progress'}</Text>
              <Text accessibilityLiveRegion="polite" style={[styles.remaining, session && styles.onForest]}>{stocked ? 'You’re all stocked up!' : `${remaining} left to pick up`}</Text>
              <View style={styles.progressRow}>
                <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }} style={[styles.progressTrack, session && styles.activeTrack]}>
                  <Animated.View style={[
                    styles.progressFill,
                    session && styles.activeFill,
                    { width: animatedProgress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
                  ]} />
                </View>
                <Text style={[styles.progressLabel, session && styles.onForest]}>{completedCount}/{items.length}</Text>
              </View>
            </View>

            <Pressable
              onPress={session ? finishShopping : startShopping}
              disabled={sessionBusy}
              accessibilityRole="button"
              accessibilityState={{ disabled: sessionBusy, busy: sessionBusy }}
              style={({ pressed }) => [
                styles.shopButton,
                session ? styles.shopButtonActive : styles.shopButtonIdle,
                pressed && styles.shopButtonPressed,
                sessionBusy && { opacity: 0.6 },
              ]}
            >
              <Feather name={session ? 'check-circle' : 'shopping-bag'} size={18} color={session ? colors.ink : colors.onPrimary} />
              <View style={styles.shopButtonText}>
                <Text style={[styles.shopTitle, session && styles.activeShopText]}>{session ? 'Finish shopping' : 'I’m going shopping'}</Text>
                <Text style={[styles.shopSub, session && styles.activeShopText]}>{session ? 'Finish this trip and clear picked-up items' : 'Notify your household you’re on the way'}</Text>
              </View>
              <Feather name={session ? 'check' : 'arrow-right'} size={18} color={session ? colors.ink : colors.onPrimary} />
            </Pressable>
          </>}
          ListEmptyComponent={<EmptyState icon="clipboard" title="What are we picking up?" body="Add your first item below." />}
          renderSectionHeader={({ section }) => <Text style={styles.groupTitle}>{section.title}</Text>}
          renderItem={({ item }) => (
            <GroceryItemRow item={item} onToggle={toggleItem} onOpen={setSelectedItem} />
          )}
        />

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
  body: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.md },
  headerBlock: { marginBottom: 0 },
  renameForm: { marginBottom: spacing.md },
  renameActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' },
  progressCard: { backgroundColor: colors.lime, borderRadius: radii.xl, padding: spacing.lg },
  progressActive: { backgroundColor: colors.primary },
  progressTitle: { ...type.eyebrow, color: colors.ink },
  remaining: { ...type.h2, marginBottom: spacing.xs },
  onForest: { color: colors.onPrimary },
  activeTrack: { backgroundColor: colors.primaryDark },
  activeFill: { backgroundColor: colors.lime },
  activeShopText: { color: colors.ink },
  groupTitle: { ...type.eyebrow, color: colors.primary, paddingTop: spacing.md, paddingBottom: spacing.sm },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  progressTrack: { flex: 1, height: 8, borderRadius: radii.pill, backgroundColor: 'rgba(23,45,36,0.20)', overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  progressLabel: { ...type.caption, color: colors.ink, fontFamily: 'Manrope_600SemiBold' },
  shopButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radii.xl, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, marginTop: spacing.md, marginBottom: spacing.lg },
  shopButtonIdle: { backgroundColor: colors.primary },
  shopButtonActive: { backgroundColor: colors.sunshine },
  shopButtonPressed: { opacity: 0.9 },
  shopButtonText: { flex: 1 },
  shopTitle: { ...type.h3, color: colors.onPrimary, fontSize: 16 },
  shopSub: { ...type.bodySmall, color: 'rgba(247,244,234,0.75)', marginTop: 2 },
  addRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.sm },
  addField: { flex: 1, marginBottom: 0 },
  addButton: { minHeight: 52, borderRadius: radii.lg, marginTop: 0 },
  list: { paddingBottom: spacing.md },
  emptyList: { flexGrow: 1 },
});
