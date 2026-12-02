import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  AppHeader,
  AppScreen,
  EmptyState,
  LoadingState,
  MessageBubble,
  SecondaryButton,
  TextField,
} from '../../../src/components/ui';
import { useAuth } from '../../../src/lib/auth';
import { supabase } from '../../../src/lib/supabase';
import { colors, radii, spacing, type } from '../../../src/theme';

type Message = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  profiles: { display_name: string | null } | null;
};

type ShoppingActivity = {
  id: string;
  body: string;
  created_at: string;
};

type TimelineEntry =
  | { kind: 'message'; row: Message }
  | { kind: 'activity'; row: ShoppingActivity };

export default function HouseholdChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [activities, setActivities] = useState<ShoppingActivity[]>([]);
  const [hasNewEntries, setHasNewEntries] = useState(false);
  const [body, setBody] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<TimelineEntry>>(null);
  const atBottom = useRef(true);
  const latestId = useRef<string | undefined>(undefined);
  const timeline = useMemo<TimelineEntry[]>(() => [
    ...messages.map((row) => ({ kind: 'message' as const, row })),
    ...activities.map((row) => ({ kind: 'activity' as const, row })),
  ].sort((a, b) => Date.parse(a.row.created_at) - Date.parse(b.row.created_at)), [messages, activities]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    async function initial() {
      await Promise.all([loadMessages(), loadActivities()]);
      if (!cancelled) setInitialLoading(false);
    }
    void initial();
    const channel = supabase
      .channel(`household-chat:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_messages', filter: `household_id=eq.${id}` }, loadMessages)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_sessions', filter: `household_id=eq.${id}` }, loadActivities)
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const newest = timeline[timeline.length - 1];
  const newestId = newest?.row.id;
  useEffect(() => {
    const hadEntries = latestId.current !== undefined;
    if (newestId === latestId.current) return;
    latestId.current = newestId;
    if (hadEntries && !atBottom.current && newestId) setHasNewEntries(true);
  }, [newestId]);

  async function loadActivities() {
    const { data, error } = await supabase
      .from('shopping_sessions')
      .select('id, status, started_at, ended_at, grocery_lists(name), profiles!shopping_sessions_shopper_id_fkey(display_name)')
      .eq('household_id', id)
      .order('started_at', { ascending: false })
      .limit(30);
    if (error) {
      console.warn('Could not load shopping activity', error.message);
      return;
    }
    type Trip = {
      id: string;
      status: string;
      started_at: string;
      ended_at: string | null;
      grocery_lists: { name: string } | null;
      profiles: { display_name: string | null } | null;
    };
    setActivities(((data ?? []) as unknown as Trip[]).flatMap((trip) => {
      const shopper = trip.profiles?.display_name?.trim() || 'A household member';
      const list = trip.grocery_lists?.name;
      const context = list ? ` for ${list}` : '';
      const started = { id: `trip-start:${trip.id}`, body: `${shopper} started shopping${context}`, created_at: trip.started_at };
      if (trip.status !== 'completed' || !trip.ended_at) return [started];
      return [started, { id: `trip-end:${trip.id}`, body: `${shopper} finished shopping${context}`, created_at: trip.ended_at }];
    }));
  }

  async function loadMessages() {
    const { data, error } = await supabase
      .from('household_messages')
      .select('id, sender_id, body, created_at, profiles!household_messages_sender_id_fkey(display_name)')
      .eq('household_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });
    if (error) return Alert.alert('Could not load chat', error.message);
    setMessages((data ?? []) as unknown as Message[]);
  }

  async function sendMessage() {
    const text = body.trim();
    if (!text) return;
    setSending(true);
    const { error } = await supabase
      .from('household_messages')
      .insert({ household_id: id, body: text });
    setSending(false);
    if (error) return Alert.alert('Could not send message', error.message);
    setBody('');
  }

  if (initialLoading) {
    return (
      <AppScreen>
        <LoadingState label="Loading chat" />
      </AppScreen>
    );
  }

  return (
    <AppScreen keyboard padded={false}>
      <View style={styles.header}>
        <AppHeader
          title="Household chat"
          onBack={() => router.back()}
          compact
        />
      </View>

      <FlatList
        keyboardShouldPersistTaps="handled"
        ref={listRef}
        data={timeline}
        keyExtractor={(item) => item.row.id}
        style={styles.list}
        contentContainerStyle={
          timeline.length === 0 ? styles.emptyList : styles.listContent
        }
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onContentSizeChange={() => {
          if (atBottom.current) listRef.current?.scrollToEnd({ animated: false });
        }}
        onScroll={({ nativeEvent }) => {
          const remaining = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height - nativeEvent.contentOffset.y;
          atBottom.current = remaining <= 72;
          if (atBottom.current && hasNewEntries) setHasNewEntries(false);
        }}
        ListEmptyComponent={
          <EmptyState
            icon="message-circle"
            title="No messages yet"
            body="Say hello to your household — everyone will see it instantly."
          />
        }
        renderItem={({ item: entry, index }) => {
          const item = entry.row;
          if (entry.kind === 'activity') {
            return (
              <View style={styles.activity}>
                <Feather name="shopping-bag" size={14} color={colors.primary} />
                <Text style={styles.activityText}>{item.body} · {formatTime(item.created_at)}</Text>
              </View>
            );
          }
          const message = entry.row;
          const mine = message.sender_id === user?.id;
          const prev = timeline[index - 1];
          const showSender = prev?.kind !== 'message' || prev.row.sender_id !== message.sender_id;
          return (
            <MessageBubble
              body={message.body}
              mine={mine}
              senderLabel={mine ? 'You' : message.profiles?.display_name ?? 'Household member'}
              showSender={showSender}
              timestamp={formatTime(message.created_at)}
            />
          );
        }}
      />

      {hasNewEntries && (
        <SecondaryButton label="Jump to new activity" icon="arrow-down" fullWidth={false} style={styles.jump}
          onPress={() => {
            atBottom.current = true;
            setHasNewEntries(false);
            listRef.current?.scrollToEnd({ animated: false });
          }} />
      )}
      <View style={styles.composer}>
        <TextField
          containerStyle={styles.composerInput}
          placeholder="Message your household"
          value={body}
          onChangeText={setBody}
          onSubmitEditing={sendMessage}
          returnKeyType="send"
          multiline
        />
        <Pressable
          onPress={sendMessage}
          disabled={sending || !body.trim()}
          hitSlop={6}
          style={({ pressed }) => [
            styles.sendButton,
            (sending || !body.trim()) && styles.sendDisabled,
            pressed && !sending && styles.sendPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          testID="send-message-btn"
        >
          <Feather name="send" size={18} color={colors.onPrimary} />
        </Pressable>
      </View>
    </AppScreen>
  );
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const styles = StyleSheet.create({
  activity: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primaryTint, borderRadius: radii.lg, padding: spacing.sm, marginBottom: spacing.md },
  activityText: { ...type.caption, color: colors.primary, flexShrink: 1 },
  jump: { alignSelf: 'center', marginBottom: spacing.xs },
  header: { paddingHorizontal: spacing.xl, paddingTop: spacing.md },
  list: { flex: 1 },
  listContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
  },
  composerInput: { flex: 1, marginBottom: 0 },
  sendButton: {
    width: 52,
    height: 52,
    borderRadius: radii.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPressed: { backgroundColor: colors.primaryDark },
  sendDisabled: { opacity: 0.5 },
});
