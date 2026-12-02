import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AppScreen,
  EmptyState,
  LoadingState,
  Panel,
  SectionHeader,
  StatCard,
  TextField,
} from '../../../src/components/ui';
import { supabase } from '../../../src/lib/supabase';
import { IllustratedHeader, ShopArt, ShopDock } from '../../../src/components/ui/ShopVisuals';
import { colors, radii, spacing, type } from '../../../src/theme';

type Receipt = {
  id: string;
  store_name: string | null;
  total_amount: number | null;
  currency: string;
  purchased_at: string;
};

type ReceiptItem = {
  id: string;
  receipt_id: string;
  normalized_name: string | null;
  raw_name: string;
  brand: string | null;
  category: string | null;
  line_total: number | null;
  unit_price: number | null;
  quantity: number | null;
};

type JoinedItem = ReceiptItem & {
  store: string;
  purchasedAt: string | null;
  displayName: string;
  spendPrice: number;
  comparisonPrice: number;
};

type AnalyticsMode = 'Overview' | 'Items' | 'Stores' | 'Brands' | 'Categories';
const periods = [{ label: 'All', days: 0 }, { label: 'Week', days: 7 }, { label: 'Month', days: 30 }, { label: '3 months', days: 90 }, { label: 'Year', days: 365 }] as const;
const chartColors = ['#E96420', '#8C58C4', '#158AB8', '#BC8200', '#4F8B24'];
const modes: AnalyticsMode[] = ['Overview', 'Items', 'Stores', 'Brands', 'Categories'];

function priceForComparison(item: ReceiptItem) {
  const explicitUnitPrice = Number(item.unit_price ?? 0);
  if (explicitUnitPrice > 0) return explicitUnitPrice;
  const quantity = Number(item.quantity ?? 0);
  return quantity > 0 ? Number(item.line_total ?? 0) / quantity : 0;
}

export default function AnalyticsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [allReceipts, setReceipts] = useState<Receipt[]>([]);
  const [allItems, setItems] = useState<ReceiptItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const [days, setDays] = useState<(typeof periods)[number]['days']>(0);
  const [mode, setMode] = useState<AnalyticsMode>('Overview');
  const [query, setQuery] = useState('');
  const [selectedStore, setSelectedStore] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    async function initial() {
      await load();
      if (!cancelled) setLoading(false);
    }
    void initial();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function load() {
    const [receiptResult, itemResult] = await Promise.all([
      supabase
        .from('receipts')
        .select('id, store_name, total_amount, purchased_at, currency')
        .eq('household_id', id)
        .is('deleted_at', null)
        .order('purchased_at', { ascending: false }),
      supabase
        .from('receipt_items')
        .select('id, receipt_id, normalized_name, raw_name, brand, category, line_total, unit_price, quantity')
        .eq('household_id', id),
    ]);
    if (receiptResult.error) return Alert.alert('Could not load analytics', receiptResult.error.message);
    if (itemResult.error) return Alert.alert('Could not load item analytics', itemResult.error.message);
    setReceipts((receiptResult.data ?? []) as Receipt[]);
    setItems((itemResult.data ?? []) as ReceiptItem[]);
  }

  const currencies = useMemo(() => [...new Set(allReceipts.map((receipt) => receipt.currency))].sort(), [allReceipts]);
  const currency = selectedCurrency ?? (currencies.includes('CAD') ? 'CAD' : currencies[0] ?? 'CAD');
  const eligibleReceipts = useMemo(() => allReceipts.filter((receipt) => receipt.currency === currency), [allReceipts, currency]);
  const { currencyReceipts, previousSpend } = useMemo(() => {
    if (!days) return { currencyReceipts: eligibleReceipts, previousSpend: null };
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - days + 1);
    const previousCutoff = new Date(cutoff);
    previousCutoff.setDate(previousCutoff.getDate() - days);
    const selected = eligibleReceipts.filter((receipt) => new Date(receipt.purchased_at) >= cutoff);
    const previous = eligibleReceipts.filter((receipt) => {
      const date = new Date(receipt.purchased_at);
      return date >= previousCutoff && date < cutoff && receipt.total_amount != null;
    });
    return { currencyReceipts: selected, previousSpend: previous.length
      ? previous.reduce((sum, receipt) => sum + Number(receipt.total_amount), 0) : null };
  }, [eligibleReceipts, days]);
  const receipts = useMemo(() => currencyReceipts.filter((receipt) => receipt.total_amount != null), [currencyReceipts]);
  const items = useMemo(() => {
    const ids = new Set(currencyReceipts.map((receipt) => receipt.id));
    return allItems.filter((item) => ids.has(item.receipt_id));
  }, [currencyReceipts, allItems]);

  const joinedItems = useMemo<JoinedItem[]>(() => {
    const receiptMap = new Map(currencyReceipts.map((receipt) => [receipt.id, receipt]));
    return items.map((item) => {
      const receipt = receiptMap.get(item.receipt_id);
      return {
        ...item,
        store: receipt?.store_name?.trim() || 'Unknown store',
        purchasedAt: receipt?.purchased_at ?? null,
        displayName: item.normalized_name?.trim() || item.raw_name?.trim() || 'Unknown item',
        spendPrice: Number(item.line_total ?? (item.unit_price != null && item.quantity != null ? item.unit_price * item.quantity : 0)),
        comparisonPrice: priceForComparison(item),
      };
    });
  }, [items, currencyReceipts]);

  const metrics = useMemo(() => {
    const totals = receipts.map((receipt) => Number(receipt.total_amount ?? 0));
    const totalSpend = totals.reduce((sum, value) => sum + value, 0);
    const storeTotals = new Map<string, { spend: number; trips: number }>();
    for (const receipt of receipts) {
      const store = receipt.store_name?.trim() || 'Unknown store';
      const current = storeTotals.get(store) ?? { spend: 0, trips: 0 };
      current.spend += Number(receipt.total_amount ?? 0);
      current.trips += 1;
      storeTotals.set(store, current);
    }
    const stores = [...storeTotals.entries()].sort((a, b) => b[1].spend - a[1].spend);
    const maxStoreTotal = stores.length > 0 ? stores[0]![1].spend : 0;

    const productTotals = new Map<string, { spend: number; count: number }>();
    const brandTotals = new Map<string, number>();
    const categoryTotals = new Map<string, number>();
    let itemSpend = 0;
    let pricedItems = 0;

    for (const item of joinedItems) {
      const price = item.spendPrice;
      if (price > 0) {
        itemSpend += price;
        pricedItems += 1;
      }
      const current = productTotals.get(item.displayName) ?? { spend: 0, count: 0 };
      current.spend += price;
      current.count += Number(item.quantity ?? 1) || 1;
      productTotals.set(item.displayName, current);
      if (item.brand?.trim()) brandTotals.set(item.brand.trim(), (brandTotals.get(item.brand.trim()) ?? 0) + price);
      if (item.category?.trim()) categoryTotals.set(item.category.trim(), (categoryTotals.get(item.category.trim()) ?? 0) + price);
    }

    return {
      totalSpend,
      average: receipts.length ? totalSpend / receipts.length : 0,
      stores,
      maxStoreTotal,
      recent: receipts.slice(0, 5),
      products: [...productTotals.entries()].sort((a, b) => b[1].spend - a[1].spend),
      brands: [...brandTotals.entries()].sort((a, b) => b[1] - a[1]),
      categories: [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]),
      parsedLines: items.length,
      pricedItems,
      averageLinePrice: pricedItems ? itemSpend / pricedItems : 0,
    };
  }, [receipts, items.length, joinedItems]);

  const search = query.trim().toLowerCase();

  const filteredItems = useMemo(() => joinedItems.filter((item) => {
    if (selectedStore && item.store !== selectedStore) return false;
    if (!search) return true;
    return [item.displayName, item.raw_name, item.brand, item.category, item.store]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search));
  }), [joinedItems, search, selectedStore]);

  const itemPriceComparison = useMemo(() => {
    const map = new Map<string, Map<string, number[]>>();
    for (const item of joinedItems) {
      if (item.comparisonPrice <= 0) continue;
      const key = comparisonLabel(item).toLowerCase();
      const stores = map.get(key) ?? new Map<string, number[]>();
      const values = stores.get(item.store) ?? [];
      values.push(item.comparisonPrice);
      stores.set(item.store, values);
      map.set(key, stores);
    }
    return map;
  }, [joinedItems]);

  const selectedStoreSummary = useMemo(() => {
    if (!selectedStore) return null;
    const receiptsAtStore = receipts.filter((receipt) => (receipt.store_name?.trim() || 'Unknown store') === selectedStore);
    const spend = receiptsAtStore.reduce((sum, receipt) => sum + Number(receipt.total_amount ?? 0), 0);
    return { trips: receiptsAtStore.length, spend, average: receiptsAtStore.length ? spend / receiptsAtStore.length : 0 };
  }, [receipts, selectedStore]);

  if (loading) return <AppScreen><LoadingState label="Crunching numbers" /></AppScreen>;

  return (
    <AppScreen scroll keyboard padded={false} contentContainerStyle={styles.scroll} footer={<ShopDock id={id} active="Analytics" />}>
      <IllustratedHeader title={selectedStore ?? 'Analytics'} art="analytics" tint={colors.lavenderTint}
        subtitle={selectedStore ? 'Observed prices and purchase history' : 'Your household spending at a glance'}
        onBack={() => selectedStore ? setSelectedStore(null) : router.back()} />
      <View style={styles.periods}>
        {periods.map(({ label, days: length }) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: days === length }}
            onPress={() => { setDays(length); setSelectedStore(null); }}
            style={[styles.periodButton, days === length && styles.periodActive]}>
            <Text style={[type.caption, days === length && { color: colors.onPrimary }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {currencies.length > 1 && (
        <View style={styles.currencyRow} accessibilityLabel="Receipt currency">
          {currencies.map((option) => (
            <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: currency === option }}
              onPress={() => { setSelectedCurrency(option); setSelectedStore(null); }}
              style={[styles.currencyButton, currency === option && styles.currencySelected]}>
              <Text style={type.bodyStrong}>{option}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Text style={styles.currencyNote}>Amounts in {currency}</Text>
      <View style={styles.controls}>
        {!selectedStore && <View style={styles.modeRow}>
          {modes.map((option) => <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: option === mode }}
            onPress={() => { setMode(option); setQuery(''); }} style={[styles.modePill, option === mode && { backgroundColor: colors.lavenderTint }]}>
            <Text style={type.caption}>{option}</Text>
          </Pressable>)}
        </View>}
        <TextField
          placeholder={selectedStore ? `Search ${selectedStore}` : `Search ${mode.toLowerCase()}`}
          leftIcon="search"
          value={query}
          onChangeText={setQuery}
        />
      </View>

      {selectedStore && selectedStoreSummary ? (
        <StoreDetail store={selectedStore} summary={selectedStoreSummary} items={filteredItems} comparison={itemPriceComparison} />
      ) : (
        <>
          {mode === 'Overview' && <Overview metrics={metrics} receipts={receipts} onOpenStore={setSelectedStore} currency={currency} previousSpend={previousSpend} onOpenCategories={() => setMode('Categories')} />}
          {mode === 'Items' && <ItemResults items={filteredItems} comparison={itemPriceComparison} />}
          {mode === 'Stores' && <StoreResults stores={metrics.stores} search={search} onOpenStore={setSelectedStore} />}
          {mode === 'Brands' && <SimpleSpendResults title="Brand spend" rows={metrics.brands} search={search} empty="Parsed receipt brands will appear here." />}
          {mode === 'Categories' && <SimpleSpendResults title="Category spend" rows={metrics.categories} search={search} empty="Parsed receipt categories will appear here." />}
        </>
      )}
    </AppScreen>
  );
}

function Overview({ metrics, receipts, onOpenStore, currency, previousSpend, onOpenCategories }: {
  metrics: AnalyticsMetrics & { categories: [string, number][] };
  currency: string;
  previousSpend: number | null;
  onOpenCategories: () => void;
  receipts: Receipt[];
  onOpenStore: (store: string) => void;
}) {
  return (
    <>
      <View style={styles.summary}>
        <ShopArt name="groceries" size={54} />
        <View style={{ flex: 1 }}>
          <Text style={styles.summaryLabel}>Total spend · {currency}</Text>
          <Text style={styles.summaryValue}>${metrics.totalSpend.toFixed(2)}</Text>
          {previousSpend !== null && <Text style={styles.summaryLabel}>Previous period: ${previousSpend.toFixed(2)}</Text>}
        </View>
        <View style={styles.receiptStat}><Text style={type.h2}>{receipts.length}</Text><Text style={type.caption}>Priced receipts</Text></View>
      </View>

      <CategoryChart rows={metrics.categories} onOpen={onOpenCategories} />
      <SpendingTrend receipts={receipts} />

      <Panel>
        <SectionHeader eyebrow="PRODUCTS" title="Top grocery spend" />
        {metrics.products.length === 0 && <Text style={styles.muted}>Parsed receipt items will appear here.</Text>}
        {metrics.products.slice(0, 8).map(([name, info], index) => (
          <View key={name} style={[styles.row, index > 0 && styles.rowBordered]}>
            <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{name}</Text><Text style={styles.rowMeta}>{info.count.toFixed(info.count % 1 ? 1 : 0)} purchased</Text></View>
            <Text style={styles.rowAmount}>${info.spend.toFixed(2)}</Text>
          </View>
        ))}
      </Panel>

      <Panel>
        <SectionHeader eyebrow="STORES" title="Spend by store" />
        {metrics.stores.length === 0 && <Text style={styles.muted}>Add a receipt total to see spending by store.</Text>}
        {metrics.stores.map(([store, info], index) => {
          const share = metrics.maxStoreTotal ? info.spend / metrics.maxStoreTotal : 0;
          return (
            <Pressable key={store} style={styles.storeRow} onPress={() => onOpenStore(store)}>
              <View style={styles.storeHeader}>
                <View style={styles.rank}><Text style={styles.rankText}>{index + 1}</Text></View>
                <View style={{ flex: 1 }}><Text style={styles.storeName}>{store}</Text><Text style={styles.rowMeta}>{info.trips} {info.trips === 1 ? 'trip' : 'trips'}</Text></View>
                <Text style={styles.storeAmount}>${info.spend.toFixed(2)}</Text>
                <Feather name="chevron-right" size={18} color={colors.subtle} />
              </View>
              <View style={styles.barTrack}><View style={[styles.barFill, { width: `${Math.max(0, share * 100)}%` }]} /></View>
            </Pressable>
          );
        })}
      </Panel>

      <Panel>
        <SectionHeader eyebrow="ACTIVITY" title="Recent spending" />
        {metrics.recent.length === 0 ? (
          <EmptyState icon="clock" title="Nothing yet" body="Once you log receipts with totals they will appear here." />
        ) : metrics.recent.map((receipt, index) => (
          <View key={receipt.id} style={[styles.row, index > 0 && styles.rowBordered]}>
            <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{receipt.store_name ?? 'Unknown store'}</Text><Text style={styles.rowMeta}>{new Date(receipt.purchased_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text></View>
            <Text style={styles.rowAmount}>${Number(receipt.total_amount ?? 0).toFixed(2)}</Text>
          </View>
        ))}
      </Panel>
    </>
  );
}

function CategoryChart({ rows, onOpen }: { rows: [string, number][]; onOpen: () => void }) {
  const positive = rows.filter(([, amount]) => amount > 0);
  const total = positive.reduce((sum, [, amount]) => sum + amount, 0);
  if (!total) return null;
  const top = positive.slice(0, 4);
  const other = positive.slice(4).reduce((sum, [, amount]) => sum + amount, 0);
  const groups: [string, number][] = other ? [...top, ['More categories', other]] : top;
  let offset = 0;
  const segments = groups.flatMap(([name, amount], index) => {
    const start = offset;
    const sweep = amount / total * 360;
    offset += sweep;
    return [
      { key: `${name}:${index}:a`, start, sweep: Math.min(180, sweep), tint: chartColors[index] },
      ...(sweep > 180 ? [{ key: `${name}:${index}:b`, start: start + 180, sweep: sweep - 180, tint: chartColors[index] }] : []),
    ];
  });
  return (
    <Panel>
      <SectionHeader title="Spending by category" trailing={<Pressable accessibilityRole="button" onPress={onOpen}><Text style={type.button}>View all →</Text></Pressable>} />
      <View style={styles.chart}>
        <View accessible={false} style={styles.donut}>
          {segments.map(({ key, start, sweep, tint }) => <View key={key} style={[styles.arc, { transform: [{ rotate: `${start}deg` }] }]}>
            <View style={styles.clip}>
              <View style={[styles.arcDisc, { transform: [{ rotate: `${sweep - 180}deg` }] }]}>
                <View style={[styles.half, { backgroundColor: tint }]} />
              </View>
            </View>
          </View>)}
          <View style={styles.donutCenter}><Text style={type.bodyStrong} adjustsFontSizeToFit numberOfLines={1}>${total.toFixed(2)}</Text><Text style={type.caption}>Categorized</Text></View>
        </View>
        <View style={styles.legend}>
          {groups.map(([name, amount], index) => <View key={`${name}:${index}`} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: chartColors[index] }]} />
            <Text style={[type.bodySmall, { flex: 1 }]}>{name}</Text><Text style={type.caption}>{Math.round(amount / total * 100)}%</Text>
          </View>)}
        </View>
      </View>
    </Panel>
  );
}

function SpendingTrend({ receipts }: { receipts: Receipt[] }) {
  const monthly = new Map<string, number>();
  for (const receipt of receipts) {
    const month = receipt.purchased_at.slice(0, 7);
    if (!monthly.has(month) && monthly.size >= 6) break;
    monthly.set(month, (monthly.get(month) ?? 0) + Number(receipt.total_amount));
  }
  if (monthly.size === 0) return null;
  const maximum = Math.max(0, ...monthly.values());
  return (
    <Panel tone="warm">
      <SectionHeader title="Monthly spending" />
      {[...monthly].reverse().map(([month, amount]) => (
        <View key={month} style={styles.trendRow}>
          <View style={styles.row}>
            <Text style={styles.rowTitle}>{new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })}</Text>
            <Text style={styles.rowAmount}>${amount.toFixed(2)}</Text>
          </View>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { backgroundColor: colors.primary, width: `${maximum ? Math.max(0, amount / maximum * 100) : 0}%` }]} />
          </View>
        </View>
      ))}
    </Panel>
  );
}

type AnalyticsMetrics = {
  totalSpend: number;
  average: number;
  stores: [string, { spend: number; trips: number }][];
  maxStoreTotal: number;
  recent: Receipt[];
  products: [string, { spend: number; count: number }][];
  parsedLines: number;
  pricedItems: number;
  averageLinePrice: number;
};

function StoreResults({ stores, search, onOpenStore }: { stores: [string, { spend: number; trips: number }][]; search: string; onOpenStore: (store: string) => void }) {
  const rows = stores.filter(([store]) => !search || store.toLowerCase().includes(search));
  return (
    <Panel>
      <SectionHeader eyebrow="STORES" title="Stores" />
      {rows.length === 0 ? <Text style={styles.muted}>No stores match that search.</Text> : rows.map(([store, info], index) => (
        <Pressable key={store} style={[styles.row, index > 0 && styles.rowBordered]} onPress={() => onOpenStore(store)}>
          <View style={{ flex: 1 }}><Text style={styles.rowTitle}>{store}</Text><Text style={styles.rowMeta}>{info.trips} trips</Text></View>
          <Text style={styles.rowAmount}>${info.spend.toFixed(2)}</Text><Feather name="chevron-right" size={18} color={colors.subtle} />
        </Pressable>
      ))}
    </Panel>
  );
}

function SimpleSpendResults({ title, rows, search, empty }: { title: string; rows: [string, number][]; search: string; empty: string }) {
  const filtered = rows.filter(([name]) => !search || name.toLowerCase().includes(search));
  return (
    <Panel><SectionHeader eyebrow="ANALYTICS" title={title} />
      {filtered.length === 0 ? <Text style={styles.muted}>{empty}</Text> : filtered.map(([name, spend], index) => (
        <View key={name} style={[styles.row, index > 0 && styles.rowBordered]}><Text style={[styles.rowTitle, { flex: 1 }]}>{name}</Text><Text style={styles.rowAmount}>${spend.toFixed(2)}</Text></View>
      ))}
    </Panel>
  );
}

function ItemResults({ items, comparison }: { items: JoinedItem[]; comparison: Map<string, Map<string, number[]>> }) {
  const grouped = groupItems(items);
  return (
    <Panel>
      <SectionHeader title="Item price history" />
      {grouped.length === 0 ? <Text style={styles.muted}>No parsed items match that search.</Text> : grouped.map(([name, rows], index) => {
        const stores = comparison.get(name.toLowerCase())?.size ?? 0;
        const recent = [...rows].sort((a, b) => (b.purchasedAt ?? '').localeCompare(a.purchasedAt ?? '')).slice(0, 3);
        return (
          <View key={name} style={[styles.compareRow, index > 0 && styles.rowBordered]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{name}</Text>
              <Text style={styles.rowMeta}>{rows.length} observations · {stores} {stores === 1 ? 'store' : 'stores'} with prices</Text>
              {recent.map((item) => (
                <View key={item.id} style={styles.historyRow}>
                  <Text style={[styles.rowMeta, { flex: 1 }]}>{item.store}{item.purchasedAt ? ` · ${new Date(item.purchasedAt).toLocaleDateString()}` : ''}</Text>
                  <Text style={styles.rowMeta}>
                    {item.line_total != null ? `$${Number(item.line_total).toFixed(2)} line total`
                      : item.unit_price != null ? `$${Number(item.unit_price).toFixed(2)} per unit` : 'Price unavailable'}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </Panel>
  );
}

function StoreDetail({ store, summary, items, comparison }: { store: string; summary: { trips: number; spend: number; average: number }; items: JoinedItem[]; comparison: Map<string, Map<string, number[]>> }) {
  const grouped = groupItems(items);
  return (
    <>
      <View style={styles.statRow}>
        <StatCard tone="dark" label="STORE SPEND" value={`$${summary.spend.toFixed(2)}`} hint={`${summary.trips} ${summary.trips === 1 ? 'trip' : 'trips'}`} />
        <View style={{ width: spacing.sm }} />
        <StatCard tone="warm" label="AVG. TRIP" value={`$${summary.average.toFixed(2)}`} hint={store} />
      </View>
      <Panel>
        <SectionHeader title="Observed prices by item" />
        <Text style={styles.muted}>Receipt descriptions can group different pack sizes. Check the original receipt before comparing.</Text>
        {grouped.length === 0 ? <Text style={styles.muted}>No items match that search.</Text> : grouped.map(([name, rows], index) => {
          const here = average(rows.map((item) => item.comparisonPrice).filter((value) => value > 0));
          const storeMap = comparison.get(name.toLowerCase());
          const elsewhere = storeMap ? [...storeMap.entries()]
            .filter(([otherStore]) => otherStore !== store)
            .map(([otherStore, prices]) => [otherStore, average(prices)] as const)
            .filter(([, value]) => value > 0)
            .sort((a, b) => a[1] - b[1]) : [];
          const best = elsewhere[0];
          return (
            <View key={name} style={[styles.compareRow, index > 0 && styles.rowBordered]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{name}</Text>
                <Text style={styles.rowMeta}>{rows.length} observation{rows.length === 1 ? '' : 's'} here</Text>
                {best ? <Text style={styles.compareText}>{best[0]} recorded ${best[1].toFixed(2)} per unit on average</Text> : <Text style={styles.rowMeta}>No other-store observations</Text>}
              </View>
              <Text style={styles.rowAmount}>{here ? `$${here.toFixed(2)}` : '—'}</Text>
            </View>
          );
        })}
      </Panel>
    </>
  );
}

function comparisonLabel(item: JoinedItem) {
  const description = item.raw_name.trim() || item.displayName;
  const brand = item.brand?.trim();
  return brand && !description.toLowerCase().includes(brand.toLowerCase()) ? `${description} · ${brand}` : description;
}

function groupItems(items: JoinedItem[]) {
  const grouped = new Map<string, JoinedItem[]>();
  for (const item of items) {
    const label = comparisonLabel(item);
    const rows = grouped.get(label) ?? [];
    rows.push(item);
    grouped.set(label, rows);
  }
  return [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

const styles = StyleSheet.create({
  currencyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  currencyButton: { paddingHorizontal: spacing.md, minHeight: 44, justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surface },
  currencySelected: { backgroundColor: colors.lime },
  currencyNote: { ...type.caption, marginBottom: spacing.sm },
  trendRow: { marginBottom: spacing.sm },
  historyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  scroll: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  controls: { marginBottom: spacing.lg, zIndex: 10 },
  periods: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.surfaceInk, borderRadius: radii.lg, padding: spacing.xs, marginBottom: spacing.sm },
  periodButton: { flex: 1, minWidth: 54, minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: radii.md, paddingHorizontal: 3 },
  periodActive: { backgroundColor: colors.primary },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
  modePill: { minHeight: 40, justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surface, paddingHorizontal: spacing.sm },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: spacing.md, marginBottom: spacing.md, borderRadius: radii.xl, backgroundColor: colors.primary },
  summaryLabel: { ...type.caption, color: colors.onPrimary },
  summaryValue: { ...type.h1, color: colors.onPrimary },
  receiptStat: { alignItems: 'center', padding: spacing.sm, borderRadius: radii.md, backgroundColor: colors.primaryTint },
  chart: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  donut: { width: 116, height: 116, justifyContent: 'center', alignItems: 'center', borderRadius: 58, backgroundColor: colors.hairline, overflow: 'hidden' },
  arc: { position: 'absolute', width: 116, height: 116 },
  clip: { position: 'absolute', right: 0, top: 0, width: 58, height: 116, overflow: 'hidden' },
  arcDisc: { position: 'absolute', right: 0, width: 116, height: 116 },
  half: { position: 'absolute', right: 0, width: 58, height: 116, borderTopRightRadius: 58, borderBottomRightRadius: 58 },
  donutCenter: { width: 80, height: 80, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 40 },
  legend: { flex: 1, minWidth: 125, gap: spacing.xs },
  legendRow: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center' },
  dot: { width: 9, height: 9, borderRadius: radii.pill },
  statRow: { flexDirection: 'row', marginBottom: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  compareRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.md },
  rowBordered: { borderTopWidth: 1, borderTopColor: colors.hairline },
  rowTitle: { ...type.bodyStrong, color: colors.ink },
  rowMeta: { ...type.caption, marginTop: 2 },
  rowAmount: { ...type.bodyStrong, color: colors.primary },
  compareText: { ...type.caption, marginTop: 5, color: colors.muted },
  compareSavings: { color: colors.primary },
  storeRow: { paddingVertical: spacing.md },
  storeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  rank: { width: 28, height: 28, borderRadius: radii.pill, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  rankText: { ...type.caption, color: colors.primary, fontFamily: 'Manrope_700Bold' },
  storeName: { ...type.bodyStrong, color: colors.ink },
  storeAmount: { ...type.bodyStrong, color: colors.primary },
  barTrack: { height: 6, borderRadius: radii.pill, backgroundColor: colors.hairline, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.primary },
  muted: { ...type.body, color: colors.muted },
});
