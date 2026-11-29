import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { apiListFoodRecords, apiDeleteFoodRecord, registerCacheReset } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';

const PAGE_SIZE = 100;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

interface RawFoodRecord {
  id?: string;
  recorded_at?: string;
  food_name?: string;
  calories?: number | string;
  protein?: number | string;
  carbs?: number | string;
  fat?: number | string;
  images?: { file_path?: string | null } | null;
}

interface MealRecord {
  id: string;
  canDelete: boolean;
  dateKey: string;
  dateLabel: string;
  timeLabel: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  imageUrl: string | null;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function toWibParts(date: Date): { dateKey: string; dateLabel: string; timeLabel: string } {
  if (Number.isNaN(date.getTime())) {
    return { dateKey: '', dateLabel: 'Tanggal tidak diketahui', timeLabel: '--.--' };
  }
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth();
  const d = wib.getUTCDate();
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mm = String(wib.getUTCMinutes()).padStart(2, '0');
  return {
    dateKey: `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    dateLabel: `${d} ${MONTHS_ID[m]} ${y}`,
    timeLabel: `${hh}.${mm}`,
  };
}

function mapFoodRecord(r: RawFoodRecord, idx: number): MealRecord {
  const parsed = r.recorded_at ? new Date(r.recorded_at) : new Date(NaN);
  const { dateKey, dateLabel, timeLabel } = toWibParts(parsed);
  const rawId = typeof r.id === 'string' && r.id.trim().length > 0 ? r.id.trim() : '';

  return {
    id: rawId || `row-${dateKey}-${idx}`,
    canDelete: rawId.length > 0,
    dateKey,
    dateLabel,
    timeLabel,
    name: formatFoodLabel(r.food_name || 'Makanan'),
    calories: Math.round(Number(r.calories) || 0),
    protein: round1(Number(r.protein) || 0),
    carbs: round1(Number(r.carbs) || 0),
    fat: round1(Number(r.fat) || 0),
    imageUrl: r.images?.file_path || null,
  };
}

let cachedHistoryRecords: MealRecord[] = [];
registerCacheReset(() => {
  cachedHistoryRecords = [];
});

export default function HistoryScreen() {
  const [filter, setFilter] = useState<'all' | 'today' | 'week'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(cachedHistoryRecords.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [records, setRecords] = useState<MealRecord[]>(cachedHistoryRecords);
  const requestIdRef = useRef(0);

  const loadRecords = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoadingMore(false);
    setError(null);
    try {
      const { ok, data } = await apiListFoodRecords({ limit: PAGE_SIZE, offset: 0 });
      if (requestIdRef.current !== reqId) return;
      if (ok && Array.isArray(data)) {
        const mapped = (data as RawFoodRecord[]).map(mapFoodRecord);
        setRecords(mapped);
        cachedHistoryRecords = mapped;
        setHasMore(mapped.length === PAGE_SIZE);
      } else {
        setError((data as { error?: string })?.error || 'Gagal memuat riwayat makanan.');
      }
    } catch {
      if (requestIdRef.current === reqId) {
        setError('Gagal terhubung ke server. Periksa koneksi Anda.');
      }
    } finally {
      if (requestIdRef.current === reqId) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadRecords();
    }, [loadRecords])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadRecords();
  };

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    const reqId = requestIdRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const { ok, data } = await apiListFoodRecords({ limit: PAGE_SIZE, offset: records.length });
      if (requestIdRef.current !== reqId) return;
      if (ok && Array.isArray(data)) {
        const nextRows = (data as RawFoodRecord[]).map((r, i) => mapFoodRecord(r, records.length + i));
        setRecords((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          const merged = [...prev, ...nextRows.filter((item) => !seen.has(item.id))];
          cachedHistoryRecords = merged;
          return merged;
        });
        setHasMore(nextRows.length === PAGE_SIZE);
      } else {
        setError((data as { error?: string })?.error || 'Gagal memuat riwayat lainnya.');
      }
    } catch {
      if (requestIdRef.current === reqId) {
        setError('Gagal terhubung ke server saat memuat halaman berikutnya.');
      }
    } finally {
      if (requestIdRef.current === reqId) {
        setLoadingMore(false);
      }
    }
  };

  const confirmDelete = (meal: MealRecord) => {
    if (!meal.canDelete || deletingId) return;
    Alert.alert(
      'Hapus Catatan',
      `Hapus "${meal.name}" dari riwayat konsumsi?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(meal.id);
            try {
              const { ok } = await apiDeleteFoodRecord(meal.id);
              if (ok) {
                setRecords((prev) => {
                  const next = prev.filter((item) => item.id !== meal.id);
                  cachedHistoryRecords = next;
                  return next;
                });
              } else {
                Alert.alert('Gagal', 'Tidak dapat menghapus catatan makanan.');
              }
            } catch {
              Alert.alert('Error', 'Gagal terhubung ke server.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  const todayWibKey = toWibParts(new Date()).dateKey;
  const sevenDaysAgoWibKey = toWibParts(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)).dateKey;
  const queryLower = searchQuery.trim().toLowerCase();

  const filtered = records.filter((r) => {
    if (queryLower && !r.name.toLowerCase().includes(queryLower)) return false;
    if (filter === 'today') return r.dateKey === todayWibKey;
    if (filter === 'week') return r.dateKey !== '' && r.dateKey >= sevenDaysAgoWibKey;
    return true;
  });

  const totalCal = Math.round(filtered.reduce((s, i) => s + i.calories, 0));
  const totalProtein = round1(filtered.reduce((s, i) => s + i.protein, 0));
  const totalCarbs = round1(filtered.reduce((s, i) => s + i.carbs, 0));
  const totalFat = round1(filtered.reduce((s, i) => s + i.fat, 0));

  const groupMap = new Map<string, { dateKey: string; dateLabel: string; items: MealRecord[] }>();
  for (const item of filtered) {
    const existing = groupMap.get(item.dateKey);
    if (existing) {
      existing.items.push(item);
    } else {
      groupMap.set(item.dateKey, { dateKey: item.dateKey, dateLabel: item.dateLabel, items: [item] });
    }
  }
  const grouped = Array.from(groupMap.values());

  const oldestKey = records[records.length - 1]?.dateKey || '';
  const canLoadMore =
    hasMore &&
    (filter === 'all' ||
      (filter === 'today' && (oldestKey === '' || oldestKey >= todayWibKey)) ||
      (filter === 'week' && (oldestKey === '' || oldestKey >= sevenDaysAgoWibKey)));

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0d631b" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#0d631b']} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Histori Konsumsi</Text>
        <Text style={styles.headerSubtitle}>Lihat dan kelola riwayat asupan makanan Anda.</Text>
      </View>

      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => {
              setLoading(true);
              loadRecords();
            }}
            accessibilityRole="button"
            activeOpacity={0.8}
          >
            <Text style={styles.retryBtnText}>Coba Lagi</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.summaryGrid}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Total Kalori</Text>
          <Text style={[styles.summaryVal, { color: '#0d631b' }]}>{totalCal.toLocaleString('id-ID')}</Text>
          <Text style={styles.summaryUnit}>kkal</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Protein</Text>
          <Text style={styles.summaryVal}>{totalProtein.toLocaleString('id-ID')}</Text>
          <Text style={styles.summaryUnit}>gram</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Karbohidrat</Text>
          <Text style={styles.summaryVal}>{totalCarbs.toLocaleString('id-ID')}</Text>
          <Text style={styles.summaryUnit}>gram</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Lemak</Text>
          <Text style={styles.summaryVal}>{totalFat.toLocaleString('id-ID')}</Text>
          <Text style={styles.summaryUnit}>gram</Text>
        </View>
      </View>

      <View style={styles.toolbar}>
        <View style={styles.filterTabs}>
          {(['all', 'today', 'week'] as const).map((key) => {
            const label = key === 'all' ? 'Semua' : key === 'today' ? 'Hari Ini' : '7 Hari';
            const active = filter === key;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.filterTab, active && styles.filterTabActive]}
                onPress={() => setFilter(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterTabText, active && styles.filterTabTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.searchWrapper}>
          <Feather name="search" size={16} color="#525b50" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari makanan..."
            placeholderTextColor="#525b50"
            accessibilityLabel="Cari makanan"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity
              style={styles.clearBtn}
              onPress={() => setSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Hapus pencarian"
              activeOpacity={0.7}
            >
              <Feather name="x" size={16} color="#525b50" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={styles.historyList}>
        {grouped.map(({ dateKey, dateLabel, items }) => {
          const dayTotalCal = Math.round(items.reduce((s, m) => s + m.calories, 0));

          return (
            <View key={dateKey || dateLabel} style={styles.dateGroupCard}>
              <View style={styles.dateHeader}>
                <View style={styles.dateBadge}>
                  <Text style={styles.dateBadgeText}>{dateLabel}</Text>
                </View>
                <Text style={styles.dateCalText}>{dayTotalCal.toLocaleString('id-ID')} kkal</Text>
              </View>

              <View style={styles.mealsTable}>
                {items.map((meal, idx) => (
                  <View
                    key={meal.id}
                    style={[styles.mealRow, idx < items.length - 1 && styles.mealRowDivider]}
                  >
                    {meal.imageUrl && !brokenImages[meal.id] ? (
                      <Image
                        source={{ uri: meal.imageUrl }}
                        style={styles.mealImage}
                        resizeMode="cover"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [meal.id]: true }))}
                      />
                    ) : (
                      <View style={styles.mealPlaceholder}>
                        <Feather name="coffee" size={18} color="#1b5e20" />
                      </View>
                    )}

                    <View style={styles.mealInfo}>
                      <Text style={styles.mealName} numberOfLines={2}>
                        {meal.name}
                      </Text>
                      <Text style={styles.mealTime}>{meal.timeLabel} WIB</Text>
                      <View style={styles.nutrientPillsContainer}>
                        <View style={[styles.nutrientPill, styles.pillProtein]}>
                          <Text style={[styles.nutrientPillText, styles.pillProteinText]}>
                            P: {meal.protein.toLocaleString('id-ID')}g
                          </Text>
                        </View>
                        <View style={[styles.nutrientPill, styles.pillCarbs]}>
                          <Text style={[styles.nutrientPillText, styles.pillCarbsText]}>
                            K: {meal.carbs.toLocaleString('id-ID')}g
                          </Text>
                        </View>
                        <View style={[styles.nutrientPill, styles.pillFat]}>
                          <Text style={[styles.nutrientPillText, styles.pillFatText]}>
                            L: {meal.fat.toLocaleString('id-ID')}g
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View style={styles.mealRight}>
                      <Text style={styles.mealCal}>{meal.calories.toLocaleString('id-ID')} kkal</Text>
                      {meal.canDelete && (
                        <TouchableOpacity
                          style={[styles.deleteBtn, deletingId === meal.id && styles.btnDisabled]}
                          onPress={() => confirmDelete(meal)}
                          disabled={deletingId === meal.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Hapus ${meal.name}`}
                          activeOpacity={0.7}
                        >
                          <Feather name="trash-2" size={16} color="#ba1a1a" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            </View>
          );
        })}

        {canLoadMore && (
          <TouchableOpacity
            style={[styles.loadMoreBtn, loadingMore && styles.btnDisabled]}
            onPress={handleLoadMore}
            disabled={loadingMore}
            accessibilityRole="button"
            activeOpacity={0.85}
          >
            {loadingMore ? (
              <ActivityIndicator size="small" color="#0d631b" />
            ) : (
              <Text style={styles.loadMoreText}>Muat Lebih Banyak</Text>
            )}
          </TouchableOpacity>
        )}

        {!error && filtered.length === 0 && (
          <View style={styles.emptyContainer}>
            <Feather name="clock" size={32} color="#525b50" />
            <Text style={styles.emptyText}>Tidak ada riwayat makanan yang cocok.</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9f9f9',
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 40,
    gap: 16,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f9f9f9',
  },
  header: {
    gap: 4,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1a1c1c',
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#40493d',
  },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#ffdad6',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: '#8c1d18',
  },
  retryBtn: {
    backgroundColor: '#ba1a1a',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },

  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  summaryCard: {
    width: '48%',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 14,
    gap: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  summaryLabel: {
    fontSize: 12,
    color: '#40493d',
    fontWeight: '500',
  },
  summaryVal: {
    fontSize: 22,
    fontWeight: '800',
    color: '#1a1c1c',
    lineHeight: 28,
  },
  summaryUnit: {
    fontSize: 11,
    color: '#525b50',
  },

  toolbar: {
    gap: 12,
  },
  filterTabs: {
    flexDirection: 'row',
    backgroundColor: '#eeeeee',
    borderRadius: 12,
    padding: 4,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  filterTabActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 2,
  },
  filterTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#525b50',
  },
  filterTabTextActive: {
    color: '#0d631b',
  },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 12,
    paddingLeft: 12,
    paddingRight: 4,
    height: 46,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1a1c1c',
  },
  clearBtn: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },

  historyList: {
    gap: 16,
  },
  dateGroupCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  dateHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f3f3',
  },
  dateBadge: {
    backgroundColor: '#f3f3f3',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  dateBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  dateCalText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0d631b',
  },
  mealsTable: {
    gap: 10,
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
    gap: 10,
  },
  mealRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#f5f5f5',
  },
  mealImage: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#eeeeee',
  },
  mealPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: 'rgba(27, 94, 32, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mealInfo: {
    flex: 1,
    gap: 2,
  },
  mealName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  mealTime: {
    fontSize: 11,
    color: '#525b50',
  },
  nutrientPillsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
  },
  nutrientPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  nutrientPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pillProtein: {
    backgroundColor: 'rgba(27, 94, 32, 0.09)',
  },
  pillProteinText: {
    color: '#1b5e20',
  },
  pillCarbs: {
    backgroundColor: 'rgba(3, 105, 161, 0.09)',
  },
  pillCarbsText: {
    color: '#0369a1',
  },
  pillFat: {
    backgroundColor: 'rgba(180, 83, 9, 0.1)',
  },
  pillFatText: {
    color: '#b45309',
  },
  mealRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  mealCal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1a1c1c',
    textAlign: 'right',
  },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.45,
  },
  loadMoreBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#0d631b',
    borderRadius: 12,
    height: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0d631b',
  },
  emptyContainer: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    color: '#525b50',
  },
});
