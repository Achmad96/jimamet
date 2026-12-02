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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors, { Fonts } from '@/constants/Colors';
import { apiListFoodRecords, apiDeleteFoodRecord, registerCacheReset } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';
import { round1 } from '@/components/profile/profileUtils';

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
  const insets = useSafeAreaInsets();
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
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Crisp White Top Header + Figma Search Bar */}
      <View style={[styles.topHeader, { paddingTop: Math.max(insets.top + 14, 48) }]}>
        <Text style={styles.headerTitle}>Histori Konsumsi</Text>
        <Text style={styles.headerSubtitle}>Lihat dan kelola riwayat asupan makanan Anda.</Text>

        <View style={styles.searchWrapper}>
          <Feather name="search" size={17} color={Colors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari makanan..."
            placeholderTextColor={Colors.textMuted}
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
              <Feather name="x" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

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
                activeOpacity={0.85}
              >
                <Text style={[styles.filterTabText, active && styles.filterTabTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.body}>
        {error && (
          <View style={styles.errorBanner} accessibilityRole="alert">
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

        {/* 2x2 Summary Grid (flex rows prevent clipping on any screen width) */}
        <View style={styles.summaryRows}>
          <View style={styles.summaryRow}>
            <View style={[styles.summaryCard, styles.summaryCardHighlight]}>
              <Text style={styles.summaryLabel}>Total Kalori</Text>
              <Text style={[styles.summaryVal, { color: Colors.primary }]}>
                {totalCal.toLocaleString('id-ID')}
              </Text>
              <Text style={styles.summaryUnit}>kkal</Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>Protein</Text>
              <Text style={styles.summaryVal}>{totalProtein.toLocaleString('id-ID')}</Text>
              <Text style={styles.summaryUnit}>gram</Text>
            </View>
          </View>

          <View style={styles.summaryRow}>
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
                          <Feather name="coffee" size={18} color={Colors.primary} />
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
                            <Feather name="trash-2" size={16} color={Colors.error} />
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
                <ActivityIndicator size="small" color={Colors.primary} />
              ) : (
                <Text style={styles.loadMoreText}>Muat Lebih Banyak</Text>
              )}
            </TouchableOpacity>
          )}

          {!error && filtered.length === 0 && (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Feather name="clock" size={26} color={Colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>Belum ada riwayat yang cocok</Text>
              <Text style={styles.emptyText}>
                Coba ubah filter waktu atau kata kunci pencarian, atau mulai pindai makanan baru.
              </Text>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
  },
  scrollContent: {
    paddingBottom: 44,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.surface,
  },
  topHeader: {
    backgroundColor: Colors.surfaceCard,
    paddingHorizontal: 18,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 6,
  },
  headerTitle: {
    fontSize: 21,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  headerSubtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 10,
    paddingLeft: 14,
    paddingRight: 4,
    height: 48,
    marginTop: 8,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.regular,
    color: Colors.text,
  },
  clearBtn: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterTabs: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: 10,
    padding: 4,
    marginTop: 4,
  },
  filterTab: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
  },
  filterTabActive: {
    backgroundColor: Colors.surfaceCard,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
  },
  filterTabText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
  },
  filterTabTextActive: {
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: Colors.errorContainer,
    borderWidth: 1,
    borderColor: Colors.errorBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.error,
  },
  retryBtn: {
    backgroundColor: Colors.error,
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: Fonts.semiBold,
  },
  summaryRows: {
    gap: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    padding: 14,
    gap: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  summaryCardHighlight: {
    backgroundColor: Colors.primaryLight,
  },
  summaryLabel: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    color: Colors.textSecondary,
  },
  summaryVal: {
    fontSize: 22,
    fontFamily: Fonts.bold,
    color: Colors.text,
    lineHeight: 28,
  },
  summaryUnit: {
    fontSize: 11,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  historyList: {
    gap: 14,
  },
  dateGroupCard: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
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
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  dateBadge: {
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  dateBadgeText: {
    fontSize: 12,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  dateCalText: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  mealsTable: {
    gap: 10,
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
    gap: 12,
  },
  mealRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  mealImage: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surface,
  },
  mealPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mealInfo: {
    flex: 1,
    gap: 2,
  },
  mealName: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  mealTime: {
    fontSize: 11,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  nutrientPillsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 4,
  },
  nutrientPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  nutrientPillText: {
    fontSize: 11,
    fontFamily: Fonts.semiBold,
  },
  pillProtein: {
    backgroundColor: Colors.primaryLight,
  },
  pillProteinText: {
    color: Colors.primary,
  },
  pillCarbs: {
    backgroundColor: Colors.infoContainer,
  },
  pillCarbsText: {
    color: Colors.info,
  },
  pillFat: {
    backgroundColor: Colors.warningContainer,
  },
  pillFatText: {
    color: Colors.warning,
  },
  mealRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  mealCal: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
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
    backgroundColor: Colors.surfaceCard,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: 10,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadMoreText: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  emptyContainer: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  emptyText: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
});
