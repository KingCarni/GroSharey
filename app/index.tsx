import { Feather } from '@expo/vector-icons';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AppScreen,
  EmptyState,
  HouseholdCard,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  TextField,
} from '../src/components/ui';
import { useAuth } from '../src/lib/auth';
import { supabase } from '../src/lib/supabase';
import { colors, radii, spacing, type } from '../src/theme';
import type { GroceryList, Household } from '../src/types/database';

type ListPreview = GroceryList & {
  items: { count: number }[];
  completed: { count: number }[];
  trips: { count: number }[];
};

const shortcuts = [
  { route: '/household/[id]/chat', title: 'Chat', icon: 'message-circle', color: colors.lime },
  { route: '/household/[id]/receipts', title: 'Receipts', icon: 'file-text', color: colors.sunshine },
  { route: '/household/[id]/analytics', title: 'Analytics', icon: 'bar-chart-2', color: colors.tangerine },
] as const;

function listAppearance(name: string) {
  if (/hardware|tools?|\bdiy\b/i.test(name)) return { icon: 'tool', color: colors.tangerine } as const;
  if (/beer|wine|alcohol|liquor/i.test(name)) return { icon: 'coffee', color: colors.sunshine } as const;
  if (/grocery|groceries|produce|food|market/i.test(name)) return { icon: 'shopping-bag', color: colors.lime } as const;
  return { icon: 'clipboard', color: colors.primaryTint } as const;
}

export default function HomeScreen() {
  const { user } = useAuth();
  const [householdsError, setHouseholdsError] = useState<string | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [listResult, setListResult] = useState<{ householdId: string; lists: ListPreview[]; error?: string } | null>(null);
  const activeListsHousehold = useRef<string | null>(null);
  const [householdName, setHouseholdName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [selectedHousehold, setSelectedHousehold] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [listDraft, setListDraft] = useState<{ householdId: string; name: string } | null>(null);
  const [savingList, setSavingList] = useState(false);
  const listRequest = useRef(0);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);

  const loadHouseholds = useCallback(async () => {
    const { data, error } = await supabase
      .from('households')
      .select('*')
      .is('deleted_at', null)
      .order('created_at');
    if (error) {
      setInitialLoading(false);
      setHouseholdsError(error.message);
      return;
    }
    setHouseholdsError(null);
    setHouseholds(data ?? []);
    setSelectedHousehold((current) => data?.some((item) => item.id === current) ? current : data?.[0]?.id ?? null);
    setInitialLoading(false);
  }, []);

  const loadLists = useCallback(async (householdId: string) => {
    if (activeListsHousehold.current !== householdId) return;
    const request = ++listRequest.current;
    const { data, error } = await supabase
      .from('grocery_lists')
      .select('*, items:grocery_items(count), completed:grocery_items(count), trips:shopping_sessions(count)')
      .is('items.deleted_at', null)
      .is('completed.deleted_at', null)
      .eq('completed.is_completed', true)
      .eq('trips.status', 'active')
      .eq('household_id', householdId)
      .is('deleted_at', null)
      .order('created_at');
    if (request !== listRequest.current) return;
    setListResult({ householdId, lists: data ?? [], error: error?.message });
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadHouseholds();
    const channel = supabase
      .channel(`households:${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'household_memberships', filter: `user_id=eq.${user.id}` },
        loadHouseholds,
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadHouseholds, user]);

  useFocusEffect(useCallback(() => {
    if (!selectedHousehold) return;
    activeListsHousehold.current = selectedHousehold;
    void loadLists(selectedHousehold);
    const channel = supabase
      .channel(`lists:${selectedHousehold}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'grocery_lists', filter: `household_id=eq.${selectedHousehold}` },
        () => loadLists(selectedHousehold),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shopping_sessions', filter: `household_id=eq.${selectedHousehold}` },
        () => loadLists(selectedHousehold),
      )
      .subscribe();
    return () => {
      activeListsHousehold.current = null;
      listRequest.current += 1;
      void supabase.removeChannel(channel);
    };
  }, [loadLists, selectedHousehold]));

  async function createHousehold() {
    if (!householdName.trim()) return;
    setCreating(true);
    const { data, error } = await supabase.rpc('create_household', {
      household_name: householdName.trim(),
    });
    setCreating(false);
    if (error) return Alert.alert('Could not create household', error.message);
    setHouseholdName('');
    await loadHouseholds();
    if (typeof data === 'string') setSelectedHousehold(data);
  }

  async function joinHousehold() {
    if (!inviteCode.trim()) return;
    setJoining(true);
    const { data, error } = await supabase.rpc('accept_household_invite', {
      invite_code: inviteCode.trim(),
    });
    setJoining(false);
    if (error) return Alert.alert('Could not join household', error.message);
    setInviteCode('');
    await loadHouseholds();
    if (typeof data === 'string') {
      setSelectedHousehold(data);
      // The joining member can safely request a seat reconciliation; the Edge Function
      // derives quantity from active memberships and never trusts a client-supplied count.
      void supabase.functions.invoke('sync-stripe-seats', { body: { household_id: data } });
    }
    Alert.alert('Household joined', 'You now share lists and shopping updates with this household.');
  }

  async function createList() {
    if (!listDraft?.name.trim() || savingList) return;
    setSavingList(true);
    const { error } = await supabase.from('grocery_lists').insert({
      household_id: listDraft.householdId,
      name: listDraft.name.trim(),
    });
    setSavingList(false);
    if (error) return Alert.alert('Could not create list', error.message);
    setListDraft((current) => current?.householdId === listDraft.householdId ? null : current);
    void loadLists(listDraft.householdId);
  }

  const currentLists = listResult?.householdId === selectedHousehold ? listResult : null;
  const lists = currentLists?.lists ?? [];
  const selectedName = useMemo(
    () => households.find((item) => item.id === selectedHousehold)?.name ?? '',
    [households, selectedHousehold],
  );

  if (initialLoading) {
    return (
      <AppScreen>
        <LoadingState label="Loading your households" />
      </AppScreen>
    );
  }

  return (
    <AppScreen scroll keyboard padded={false} contentContainerStyle={styles.scroll}>
      <View style={styles.headerRow}>
        <View style={styles.brand}>
          <Image
            source={require('../Assets/Favicon.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>GROSHAREY</Text>
            <Text style={styles.title}>Let’s get shopping</Text>
          </View>
        </View>
        <Pressable
          hitSlop={10}
          onPress={() => supabase.auth.signOut()}
          style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          testID="sign-out-button"
        >
          <Feather name="log-out" size={18} color={colors.onPrimary} />
        </Pressable>
      </View>

      {households.length > 0 && (
        <FlatList
          horizontal
          data={households}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.householdList}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item }) => {
            const active = selectedHousehold === item.id;
            return (
              <View style={{ marginRight: spacing.md }}>
                <HouseholdCard
                  name={item.name}
                  meta={active && currentLists && !currentLists.error ? `${lists.length} shared ${lists.length === 1 ? 'list' : 'lists'}` : undefined}
                  active={active}
                  onPress={() => { setSelectedHousehold(item.id); setListDraft(null); }}
                  testID={`household-card-${item.id}`}
                />
              </View>
            );
          }}
        />
      )}

      {selectedHousehold ? (
        <>
          <View style={styles.section}>
            <SectionHeader
              eyebrow={selectedName.toUpperCase()}
              title="Shared lists"
              trailing={
                <PrimaryButton label="New list" icon="plus" fullWidth={false}
                  onPress={() => setListDraft({ householdId: selectedHousehold, name: '' })} />
              }
            />
            {listDraft?.householdId === selectedHousehold && (
              <View style={styles.listForm}>
                <TextField label="List name" placeholder="Weekend shopping" value={listDraft.name}
                  onChangeText={(name) => setListDraft({ householdId: selectedHousehold, name })}
                  onSubmitEditing={createList} returnKeyType="done" autoFocus />
                <View style={styles.formActions}>
                  <SecondaryButton label="Cancel" fullWidth={false} disabled={savingList} onPress={() => setListDraft(null)} />
                  <PrimaryButton label="Create list" fullWidth={false} loading={savingList} disabled={!listDraft.name.trim()} onPress={createList} />
                </View>
              </View>
            )}
            {!currentLists ? (
              <LoadingState label="Loading lists" />
            ) : currentLists.error ? (
              <EmptyState icon="alert-circle" title="Could not load lists" body={currentLists.error}
                action={<SecondaryButton label="Try again" onPress={() => void loadLists(selectedHousehold)} />} />
            ) : lists.length === 0 ? (
              <EmptyState
                icon="shopping-cart"
                title="No lists yet"
                body="Start a list for groceries, hardware, or your next shopping trip."
              />
            ) : (
              lists.map((item) => {
                const { icon, color } = listAppearance(item.name);
                const total = item.items[0]?.count ?? 0;
                const completed = item.completed[0]?.count ?? 0;
                const shopping = (item.trips[0]?.count ?? 0) > 0;
                return (
                  <Link key={item.id} href={{ pathname: '/list/[id]', params: { id: item.id, title: item.name } }} asChild>
                    <Pressable
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.listCard, { backgroundColor: color }, pressed && styles.listCardPressed]}
                      testID={`list-card-${item.id}`}
                    >
                      <View style={styles.listIcon}><Feather name={icon} size={22} color={colors.ink} /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.listTitle} numberOfLines={2}>{item.name}</Text>
                        <Text style={styles.listSub}>{completed} of {total} picked up{shopping ? ' · Shopping now' : ''}</Text>
                        {total > 0 && (
                          <View style={styles.track}>
                            <View style={[styles.fill, { width: `${Math.min(100, completed / total * 100)}%` }]} />
                          </View>
                        )}
                      </View>
                      <Feather name="arrow-up-right" size={20} color={colors.ink} />
                    </Pressable>
                  </Link>
                );
              })
            )}
          </View>

          <View style={styles.quickSection}>
            <View style={styles.quickGrid}>
              {shortcuts.map(({ route, title, icon, color }) => (
                <Link key={route} href={{ pathname: route, params: { id: selectedHousehold } }} asChild>
                  <Pressable style={({ pressed }) => [styles.quickCard, { backgroundColor: color }, pressed && styles.listCardPressed]}>
                    <Feather name={icon} size={22} color={colors.ink} />
                    <Text style={styles.quickTitle}>{title}</Text>
                  </Pressable>
                </Link>
              ))}
            </View>
            <Link href={{ pathname: '/household/[id]', params: { id: selectedHousehold } }} style={styles.householdLink}>
              Household settings & invitations
            </Link>
          </View>
        </>
      ) : householdsError ? (
        <EmptyState icon="alert-circle" title="Could not load households" body={householdsError}
          action={<SecondaryButton label="Try again" onPress={() => void loadHouseholds()} />} />
      ) : (
        <EmptyState
          icon="users"
          title="Create or join a household"
          body="Use an invite code from another GroSharey user, or start a fresh household below."
          tone="warm"
        />
      )}

      <View style={styles.actionCard}>
        <SectionHeader eyebrow="HOUSEHOLD" title="Add or join a household" />
        <TextField
          placeholder="Household name"
          leftIcon="home"
          value={householdName}
          onChangeText={setHouseholdName}
          returnKeyType="done"
          onSubmitEditing={createHousehold}
          testID="new-household-input"
        />
        <PrimaryButton
          label="Create household"
          icon="plus"
          onPress={createHousehold}
          loading={creating}
          disabled={!householdName.trim()}
          testID="create-household-btn"
        />

        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>OR</Text>
          <View style={styles.dividerLine} />
        </View>

        <TextField
          placeholder="Invite code"
          leftIcon="key"
          autoCapitalize="characters"
          value={inviteCode}
          onChangeText={setInviteCode}
          returnKeyType="done"
          onSubmitEditing={joinHousehold}
          testID="join-household-input"
        />
        <SecondaryButton
          label="Join with invite code"
          icon="user-plus"
          variant="outline"
          onPress={joinHousehold}
          loading={joining}
          disabled={!inviteCode.trim()}
          testID="join-household-btn"
        />
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.xxl,
    backgroundColor: colors.primary,
    gap: spacing.sm,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  logo: { width: 40, height: 40, borderRadius: radii.md },
  eyebrow: { ...type.eyebrow, color: colors.lime, marginBottom: 2 },
  title: { ...type.h1, color: colors.onPrimary },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPressed: { opacity: 0.7 },
  householdList: { paddingVertical: spacing.sm, paddingRight: spacing.xl },
  section: { marginTop: spacing.sm, marginBottom: spacing.xl },
  quickSection: { marginBottom: spacing.xl },
  listForm: { backgroundColor: colors.bgWarm, padding: spacing.md, borderRadius: radii.lg, marginBottom: spacing.md },
  formActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  householdLink: { ...type.button, color: colors.primary, marginTop: spacing.lg, paddingVertical: spacing.sm },
  actionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.md,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.hairline },
  dividerText: { ...type.caption, color: colors.subtle, letterSpacing: 1.5 },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  listCardPressed: { opacity: 0.85 },
  listIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listTitle: { ...type.h3, color: colors.ink, fontSize: 16 },
  listSub: { ...type.caption, color: colors.ink, marginTop: 2 },
  track: { height: 5, borderRadius: radii.pill, overflow: 'hidden', marginTop: spacing.sm, backgroundColor: 'rgba(23,45,36,0.18)' },
  fill: { height: '100%', backgroundColor: colors.primary },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  quickCard: { flexGrow: 1, flexBasis: '28%', minWidth: 94, minHeight: 82, padding: spacing.md, borderRadius: radii.lg, justifyContent: 'space-between', gap: spacing.xs },
  quickTitle: { ...type.bodyStrong, color: colors.ink },
});
