import { Feather } from '@expo/vector-icons';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AppScreen,
  EmptyState,
  LoadingState,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  TextField,
} from '../src/components/ui';
import { listVisual, ProgressTrack, ShopArt, ShopDock, ShopIcon, ShortcutTile } from '../src/components/ui/ShopVisuals';
import { useAuth } from '../src/lib/auth';
import { supabase } from '../src/lib/supabase';
import { colors, radii, spacing, type } from '../src/theme';
import type { GroceryList, Household } from '../src/types/database';

type ListPreview = GroceryList & {
  items: { count: number }[];
  completed: { count: number }[];
  trips: { count: number }[];
};

// Realtime reuses channels by topic until the asynchronous server leave completes.
let dashboardSubscription = 0;

function removeDashboardChannel(channel: ReturnType<typeof supabase.channel>) {
  void supabase.removeChannel(channel).then((status) => {
    if (status !== 'ok') console.warn('Dashboard realtime cleanup:', status);
  }).catch((error: unknown) => console.warn('Dashboard realtime cleanup failed:', error));
}

export default function HomeScreen() {
  const userId = useAuth().user?.id;
  const router = useRouter();
  const { section, household } = useLocalSearchParams<{ section?: string; household?: string }>();
  const listsOnly = section === 'lists';
  const [showHouseholds, setShowHouseholds] = useState(false);
  const [members, setMembers] = useState<{ id: string; initials: string }[]>([]);

  const [householdsError, setHouseholdsError] = useState<string | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [listResult, setListResult] = useState<{ householdId: string; lists: ListPreview[]; error?: string } | null>(null);
  const activeUser = useRef<string | null>(null);
  const householdRequest = useRef(0);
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
    if (!activeUser.current) return;
    const request = ++householdRequest.current;
    const { data, error } = await supabase
      .from('households')
      .select('*')
      .is('deleted_at', null)
      .order('created_at');
    if (request !== householdRequest.current) return;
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
    if (!userId) return;
    activeUser.current = userId;
    let active = true;
    void loadHouseholds();
    const channel = supabase
      .channel(`dashboard-households:${userId}:${++dashboardSubscription}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'household_memberships', filter: `user_id=eq.${userId}` },
        () => { if (active) void loadHouseholds(); },
      )
      .subscribe();
    return () => {
      active = false;
      activeUser.current = null;
      householdRequest.current += 1;
      removeDashboardChannel(channel);
    };
  }, [loadHouseholds, userId]);

  useFocusEffect(useCallback(() => {
    if (!selectedHousehold || !userId) return;
    let active = true;
    activeListsHousehold.current = selectedHousehold;
    void loadLists(selectedHousehold);
    const channel = supabase
      .channel(`dashboard-lists:${selectedHousehold}:${++dashboardSubscription}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'grocery_lists', filter: `household_id=eq.${selectedHousehold}` },
        () => { if (active) void loadLists(selectedHousehold); },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shopping_sessions', filter: `household_id=eq.${selectedHousehold}` },
        () => { if (active) void loadLists(selectedHousehold); },
      )
      .subscribe();
    return () => {
      active = false;
      activeListsHousehold.current = null;
      listRequest.current += 1;
      removeDashboardChannel(channel);
    };
  }, [loadLists, selectedHousehold, userId]));

  useEffect(() => {
    if (household && households.some(({ id }) => id === household)) setSelectedHousehold(household);
  }, [household, households]);

  useEffect(() => {
    if (!selectedHousehold) return;
    let active = true;
    setMembers([]);
    void supabase.from('household_memberships').select('id, profiles(display_name)')
      .eq('household_id', selectedHousehold).eq('status', 'active').then(({ data, error }) => {
        if (!active) return;
        if (error) { console.warn('Dashboard member lookup failed:', error.message); return; }
        if (!data) return;
        const rows = data as unknown as { id: string; profiles: { display_name: string | null } | null }[];
        setMembers(rows.map(({ id, profiles }) => ({
          id, initials: (typeof profiles?.display_name === 'string' ? profiles.display_name : '').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?',
        })));
      });
    return () => { active = false; };
  }, [selectedHousehold]);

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
    if (typeof data === 'string') {
      setSelectedHousehold(data);
      router.setParams({ household: data });
    }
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
      router.setParams({ household: data });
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
    <AppScreen scroll keyboard padded={false} contentContainerStyle={styles.scroll}
      footer={<ShopDock id={selectedHousehold} active={listsOnly ? 'Lists' : 'Home'} />}>
      <View style={styles.headerRow}>
        <Image source={require('../Assets/Favicon.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.brand}>GroSharey</Text>
        <ShopIcon icon="users" label="Household and account" onPress={() => setShowHouseholds(true)} />
      </View>

      {!listsOnly && <View style={styles.welcome}>
        <Text accessibilityRole="header" style={styles.title}>Let’s get{'\n'}shopping!</Text>
        <View style={styles.mascotBackdrop}><ShopArt name="mascot" size={138} /></View>
      </View>}

      {selectedHousehold && (
        <Pressable accessibilityRole="button" accessibilityLabel="Switch or manage household" onPress={() => setShowHouseholds(true)} style={styles.banner}>
          <Feather name="home" size={24} color={colors.onPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerTitle} numberOfLines={1}>{selectedName}</Text>
            <Text style={styles.bannerMeta}>{[members.length ? `${members.length} ${members.length === 1 ? 'member' : 'members'}` : '',
              currentLists && !currentLists.error ? `${lists.length} shared ${lists.length === 1 ? 'list' : 'lists'}` : ''].filter(Boolean).join(' · ')}</Text>
          </View>
          <View style={styles.avatars}>
            {members.slice(0, 2).map(({ id, initials }, index) => <View key={id} style={[styles.avatar, index === 1 && styles.avatarLavender]}><Text style={type.caption}>{initials}</Text></View>)}
            {members.length > 2 && <View style={styles.avatar}><Text style={type.caption}>+{members.length - 2}</Text></View>}
          </View>
          <Feather name="chevron-right" size={20} color={colors.onPrimary} />
        </Pressable>
      )}

      <Modal visible={showHouseholds} transparent animationType="fade" onRequestClose={() => setShowHouseholds(false)}>
        <Pressable style={styles.scrim} onPress={() => setShowHouseholds(false)} accessibilityLabel="Close household menu">
          <Pressable style={styles.menu} onPress={() => undefined}>
            <SectionHeader title="Your households" />
            {households.map((item) => <SecondaryButton key={item.id} label={item.name}
              icon={selectedHousehold === item.id ? 'check' : 'home'} onPress={() => {
                setSelectedHousehold(item.id); router.setParams({ household: item.id }); setListDraft(null); setShowHouseholds(false);
              }} />)}
            {selectedHousehold && <SecondaryButton label="Manage household" icon="settings" onPress={() => {
              setShowHouseholds(false); router.push({ pathname: '/household/[id]', params: { id: selectedHousehold } });
            }} />}
            <SecondaryButton label="Sign out" icon="log-out" onPress={() => { setShowHouseholds(false); void supabase.auth.signOut(); }} />
          </Pressable>
        </Pressable>
      </Modal>

      {selectedHousehold ? (
        <>
          <View style={styles.quickGrid}>
            <ShortcutTile title="New list" art="cart" tint={colors.primaryTint} onPress={() => setListDraft({ householdId: selectedHousehold, name: '' })} />
            <ShortcutTile title="Receipts" art="receipt" tint={colors.peachTint} onPress={() => router.push({ pathname: '/household/[id]/receipts', params: { id: selectedHousehold } })} />
            <ShortcutTile title="Analytics" art="analytics" tint={colors.lavenderTint} onPress={() => router.push({ pathname: '/household/[id]/analytics', params: { id: selectedHousehold } })} />
            <ShortcutTile title="Chat" art="chat" tint={colors.skyTint} onPress={() => router.push({ pathname: '/household/[id]/chat', params: { id: selectedHousehold } })} />
          </View>
          <View style={styles.section}>
            <SectionHeader title="Your shopping lists" trailing={!listsOnly ? (
              <Text accessibilityRole="button" onPress={() => router.setParams({ section: 'lists', household: selectedHousehold })} style={styles.seeAll}>See all →</Text>
            ) : undefined} />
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
                const { art, tint } = listVisual(item.name);
                const total = item.items?.[0]?.count ?? 0;
                const completed = item.completed?.[0]?.count ?? 0;
                const shopping = (item.trips?.[0]?.count ?? 0) > 0;
                return (
                  <Link key={item.id} href={{ pathname: '/list/[id]', params: { id: item.id, title: item.name } }} asChild>
                    <Pressable
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.listCard, { backgroundColor: tint }, pressed && styles.listCardPressed]}
                      testID={`list-card-${item.id}`}
                    >
                      <ShopArt name={art} size={69} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.listTitle} numberOfLines={2}>{item.name}</Text>
                        <Text style={styles.listSub}>{completed} of {total} picked up</Text>
                        {shopping && <Text style={styles.shoppingBadge}>Shopping</Text>}
                        <ProgressTrack completed={completed} total={total} />
                      </View>
                      <Feather name="chevron-right" size={20} color={colors.ink} />
                    </Pressable>
                  </Link>
                );
              })
            )}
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
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  logo: { width: 38, height: 38, borderRadius: radii.md },
  brand: { ...type.h2, flex: 1, color: colors.primary },
  welcome: { flexDirection: 'row', alignItems: 'center', minHeight: 132 },
  title: { ...type.display, flex: 1, color: colors.primary },
  mascotBackdrop: { backgroundColor: colors.primaryTint, borderRadius: radii.pill },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primary, borderRadius: radii.xl, padding: spacing.md, marginBottom: spacing.md },
  bannerTitle: { ...type.h3, color: colors.onPrimary },
  bannerMeta: { ...type.caption, color: colors.onPrimary },
  avatars: { flexDirection: 'row', paddingLeft: 6 },
  avatar: { width: 27, height: 27, marginLeft: -6, borderRadius: radii.pill, borderWidth: 1, borderColor: 'white', backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  avatarLavender: { backgroundColor: colors.lavenderTint },
  scrim: { flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: '#102A2070' },
  menu: { backgroundColor: colors.bg, borderRadius: radii.xxl, padding: spacing.lg },
  section: { marginTop: spacing.md, marginBottom: spacing.lg },
  seeAll: { ...type.button, color: colors.primary },
  listForm: { backgroundColor: colors.bgWarm, padding: spacing.md, borderRadius: radii.lg, marginBottom: spacing.md },
  formActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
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
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
  listCardPressed: { opacity: 0.85 },
  listTitle: { ...type.h3, fontSize: 17 },
  listSub: { ...type.caption, color: colors.ink },
  shoppingBadge: { ...type.caption, color: colors.primary, alignSelf: 'flex-start', backgroundColor: colors.lime, borderRadius: radii.pill, paddingHorizontal: spacing.sm },
  quickGrid: { flexDirection: 'row', gap: spacing.xs },
});
