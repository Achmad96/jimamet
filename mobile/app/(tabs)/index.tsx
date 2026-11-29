import { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import { apiDashboardSummary, apiGetMe, apiDeleteFoodRecord, registerCacheReset } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';

interface MealItem {
  id: string;
  food_name?: string;
  calories?: number;
  recorded_at?: string;
}

interface DashboardSummary {
  date?: string;
  total_calories: number;
  target_calories: number;
  target_protein?: number;
  target_carbs?: number;
  target_fat?: number;
  target_fiber?: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  total_fiber: number;
  meals: MealItem[];
  weekly_data: { date: string; calories: number }[];
}

const EMPTY_SUMMARY: DashboardSummary = {
  total_calories: 0,
  target_calories: 2000,
  total_protein: 0,
  total_carbs: 0,
  total_fat: 0,
  total_fiber: 0,
  meals: [],
  weekly_data: [],
};

function getGreetingByHour(h: number): string {
  if (h >= 5 && h < 11) return 'Selamat Pagi';
  if (h >= 11 && h < 15) return 'Selamat Siang';
  if (h >= 15 && h < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

function getTodayLabel(): string {
  return new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatCalendarWeekday(isoDate: string, isToday: boolean): string {
  if (isToday) return 'Hari Ini';
  const [y, m, day] = isoDate.split('-').map(Number);
  if (!y || !m || !day) return isoDate;
  return new Date(y, m - 1, day).toLocaleDateString('id-ID', { weekday: 'short' });
}

function formatTime(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatNumber(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

let cachedSummaryData: DashboardSummary | null = null;
let cachedUserData: { full_name?: string; username?: string } | null = null;
registerCacheReset(() => {
  cachedSummaryData = null;
  cachedUserData = null;
});

export default function DashboardScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(!cachedSummaryData);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [greeting, setGreeting] = useState(() => getGreetingByHour(new Date().getHours()));
  const [todayStr, setTodayStr] = useState(() => getTodayLabel());
  const [user, setUser] = useState<{ full_name?: string; username?: string } | null>(cachedUserData);
  const [summary, setSummary] = useState<DashboardSummary>(cachedSummaryData || EMPTY_SUMMARY);

  const loadData = useCallback(async () => {
    setGreeting(getGreetingByHour(new Date().getHours()));
    setTodayStr(getTodayLabel());
    try {
      const [userRes, summaryRes] = await Promise.all([
        apiGetMe(),
        apiDashboardSummary(),
      ]);
      if (userRes.ok && userRes.data) {
        setUser(userRes.data);
        cachedUserData = userRes.data;
      }
      if (summaryRes.ok && summaryRes.data) {
        const merged = { ...EMPTY_SUMMARY, ...summaryRes.data };
        setSummary(merged);
        cachedSummaryData = merged;
      }
    } catch (e) {
      console.warn('Failed to load dashboard:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const confirmDeleteMeal = (meal: MealItem) => {
    if (!meal.id || deletingId) return;
    const foodLabel = formatFoodLabel(meal.food_name || 'Makanan');
    Alert.alert(
      'Hapus Catatan Makan?',
      `"${foodLabel}" akan dihapus dari riwayat hari ini.`,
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
                await loadData();
              } else {
                Alert.alert('Error', 'Gagal menghapus catatan makanan.');
              }
            } catch {
              Alert.alert('Koneksi Error', 'Tidak dapat terhubung ke server.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  const target = summary.target_calories || 2000;
  const targetProtein = summary.target_protein || Math.round((target * 0.2) / 4);
  const targetCarbs = summary.target_carbs || Math.round((target * 0.5) / 4);
  const targetFat = summary.target_fat || Math.round((target * 0.3) / 9);
  const targetFiber = summary.target_fiber || Math.max(20, Math.min(45, Math.round((target / 1000) * 14)));

  const cals = Math.round((Number(summary.total_calories) || 0) * 10) / 10;
  const prot = Math.round((Number(summary.total_protein) || 0) * 10) / 10;
  const carbs = Math.round((Number(summary.total_carbs) || 0) * 10) / 10;
  const fat = Math.round((Number(summary.total_fat) || 0) * 10) / 10;
  const fiber = Math.round((Number(summary.total_fiber) || 0) * 10) / 10;

  const calPct = Math.min((cals / target) * 100, 100);
  const protPct = Math.min((prot / targetProtein) * 100, 100);
  const carbsPct = Math.min((carbs / targetCarbs) * 100, 100);
  const fatPct = Math.min((fat / targetFat) * 100, 100);

  const totalMacros = prot + carbs + fat;
  const protRatio = totalMacros > 0 ? Math.round((prot / totalMacros) * 100) : 0;
  const carbsRatio = totalMacros > 0 ? Math.round((carbs / totalMacros) * 100) : 0;
  const fatRatio = totalMacros > 0 ? Math.round((fat / totalMacros) * 100) : 0;

  const macroProgressData = [
    { name: 'Protein', value: prot, target: targetProtein, color: '#2e7d32', unit: 'g' },
    { name: 'Karbohidrat', value: carbs, target: targetCarbs, color: '#4caf50', unit: 'g' },
    { name: 'Lemak', value: fat, target: targetFat, color: '#81c784', unit: 'g' },
    { name: 'Serat', value: fiber, target: targetFiber, color: '#1b6d24', unit: 'g' },
  ];

  // Render directly from backend WIB weekly_data so non-WIB devices never shift bars
  const calorieChartDays = (summary.weekly_data || []).map((w, idx, arr) => {
    const isToday = summary.date ? w.date === summary.date : idx === arr.length - 1;
    const val = Math.round(Number(isToday ? cals : w.calories) || 0);
    return {
      key: w.date,
      day: formatCalendarWeekday(w.date, isToday),
      value: val,
      target,
      isToday,
    };
  });

  const BAR_TRACK_HEIGHT = 96;
  const maxChartCal = Math.max(target, ...calorieChartDays.map((d) => d.value), 2000);
  const targetLineBottom = Math.min((target / maxChartCal) * BAR_TRACK_HEIGHT, BAR_TRACK_HEIGHT - 2);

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
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.greetingContainer}>
          <Text style={styles.greetingTitle}>
            {greeting}, {user?.username || user?.full_name?.split(' ')[0] || 'Pengguna'}
          </Text>
          <Text style={styles.subtitle}>Pantau asupan nutrisi harian Anda untuk mencapai target kesehatan.</Text>
        </View>
        <View style={styles.dateBadge}>
          <Feather name="calendar" size={13} color="#40493d" />
          <Text style={styles.dateBadgeText}>{todayStr}</Text>
        </View>
      </View>

      {/* 4 Stat Cards in 2x2 Grid */}
      <View style={styles.statGrid}>
        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(13,99,27,0.1)' }]}>
              <Feather name="zap" size={18} color="#0d631b" />
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Kalori Hari Ini</Text>
              <Text style={styles.statValue}>{Math.round(cals)}</Text>
              <Text style={styles.statMeta}>/ {target} kkal</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${calPct}%`, backgroundColor: '#0d631b' }]} />
          </View>
        </View>

        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(46,125,50,0.08)' }]}>
              <Feather name="activity" size={18} color="#2e7d32" />
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Protein</Text>
              <Text style={styles.statValue}>{formatNumber(prot)}g</Text>
              <Text style={styles.statMeta}>/ {targetProtein}g target</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${protPct}%`, backgroundColor: '#2e7d32' }]} />
          </View>
        </View>

        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(230,81,0,0.08)' }]}>
              <Feather name="sun" size={18} color="#e65100" />
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Karbohidrat</Text>
              <Text style={styles.statValue}>{formatNumber(carbs)}g</Text>
              <Text style={styles.statMeta}>/ {targetCarbs}g target</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${carbsPct}%`, backgroundColor: '#ef6c00' }]} />
          </View>
        </View>

        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(27,109,36,0.08)' }]}>
              <Feather name="droplet" size={18} color="#1b6d24" />
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Lemak</Text>
              <Text style={styles.statValue}>{formatNumber(fat)}g</Text>
              <Text style={styles.statMeta}>/ {targetFat}g target</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${fatPct}%`, backgroundColor: '#66bb6a' }]} />
          </View>
        </View>
      </View>

      {/* Tren Kalori 7 Hari Terakhir */}
      <View style={styles.cardContainer}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Tren Kalori 7 Hari Terakhir</Text>
          <Text style={styles.cardSubtitle}>Target harian: {target} kkal (garis putus-putus)</Text>
        </View>

        <View style={styles.chartWrapper}>
          <View style={styles.chartBarsArea}>
            {/* Target reference line positioned accurately along the bar track height */}
            <View pointerEvents="none" style={[styles.chartTargetOverlay, { bottom: targetLineBottom + 22 }]}>
              <View style={styles.chartTargetDashed} />
            </View>

            <View style={styles.chartBarsContainer}>
              {calorieChartDays.map((d) => {
                const barHeightPx = d.value > 0 ? Math.max(4, Math.min((d.value / maxChartCal) * BAR_TRACK_HEIGHT, BAR_TRACK_HEIGHT)) : 0;
                const isOver = d.value > d.target;
                return (
                  <View key={d.key} style={styles.chartBarCol}>
                    <Text style={styles.chartBarValue}>{d.value > 0 ? d.value : ''}</Text>
                    <View style={[styles.chartBarTrack, { height: BAR_TRACK_HEIGHT }]}>
                      {barHeightPx > 0 && (
                        <View
                          style={[
                            styles.chartBarFill,
                            {
                              height: barHeightPx,
                              backgroundColor: isOver ? '#ef6c00' : '#2e7d32',
                            },
                          ]}
                        />
                      )}
                    </View>
                    <Text style={[styles.chartBarLabel, d.isToday && styles.chartBarLabelActive]}>
                      {d.day}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>
      </View>

      {/* Distribusi Nutrisi Hari Ini */}
      <View style={styles.cardContainer}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Distribusi Nutrisi Hari Ini</Text>
        </View>

        <View style={styles.distributionContainer}>
          <View style={styles.donutCenterCircle}>
            <Text style={styles.donutCenterVal}>{Math.round(cals)}</Text>
            <Text style={styles.donutCenterMeta}>/ {target} kkal</Text>
          </View>

          {totalMacros > 0 ? (
            <View style={styles.segmentedBar}>
              {protRatio > 0 && <View style={[styles.segmentFill, { flex: protRatio, backgroundColor: '#2e7d32' }]} />}
              {carbsRatio > 0 && <View style={[styles.segmentFill, { flex: carbsRatio, backgroundColor: '#4caf50' }]} />}
              {fatRatio > 0 && <View style={[styles.segmentFill, { flex: fatRatio, backgroundColor: '#a5d6a7' }]} />}
            </View>
          ) : (
            <View style={styles.segmentedBarEmpty} />
          )}

          <View style={styles.donutLegend}>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#2e7d32' }]} />
              <Text style={styles.legendLabel}>Protein</Text>
              <Text style={styles.legendPct}>{protRatio}% ({formatNumber(prot)}g)</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#4caf50' }]} />
              <Text style={styles.legendLabel}>Karbohidrat</Text>
              <Text style={styles.legendPct}>{carbsRatio}% ({formatNumber(carbs)}g)</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#a5d6a7' }]} />
              <Text style={styles.legendLabel}>Lemak</Text>
              <Text style={styles.legendPct}>{fatRatio}% ({formatNumber(fat)}g)</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Progress Makronutrien */}
      <View style={styles.cardContainer}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Progress Makronutrien</Text>
        </View>
        <View style={styles.macroList}>
          {macroProgressData.map((m) => {
            const pct = Math.min((m.value / m.target) * 100, 100);
            return (
              <View key={m.name} style={styles.macroProgressItem}>
                <View style={styles.macroProgressTop}>
                  <Text style={styles.macroProgressName}>{m.name}</Text>
                  <Text style={styles.macroProgressValue}>
                    {formatNumber(m.value)}{m.unit} <Text style={styles.macroProgressTarget}>/ {m.target}{m.unit}</Text>
                  </Text>
                </View>
                <View style={styles.macroTrack}>
                  <View style={[styles.macroFill, { width: `${pct}%`, backgroundColor: m.color }]} />
                </View>
              </View>
            );
          })}
        </View>
      </View>

      {/* Riwayat Makan Hari Ini */}
      <View style={styles.cardContainer}>
        <View style={styles.mealsCardHeader}>
          <View>
            <Text style={styles.cardTitle}>Riwayat Makan Hari Ini</Text>
            <Text style={styles.cardSubtitle}>{summary.meals?.length || 0} makanan tercatat</Text>
          </View>
          <TouchableOpacity
            style={styles.addMealBtn}
            onPress={() => router.push('/(tabs)/scan')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Tambah catatan makanan"
          >
            <Feather name="plus" size={14} color="#0d631b" />
            <Text style={styles.addMealText}>Tambah</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.mealsList}>
          {summary.meals && summary.meals.length > 0 ? (
            summary.meals.map((meal: MealItem, index: number) => {
              const foodName = formatFoodLabel(meal.food_name || 'Makanan');
              const time = formatTime(meal.recorded_at);
              const isDeleting = deletingId === meal.id;

              return (
                <View key={meal.id || index} style={styles.mealRow}>
                  <View style={styles.mealIconBox}>
                    <Feather name="coffee" size={16} color="#0d631b" />
                  </View>
                  <View style={styles.mealInfo}>
                    <Text style={styles.mealName} numberOfLines={1}>{foodName}</Text>
                    <Text style={styles.mealTime}>{time}</Text>
                  </View>
                  <Text style={styles.mealCal}>{Math.round(Number(meal.calories ?? 0))} kkal</Text>
                  <TouchableOpacity
                    onPress={() => confirmDeleteMeal(meal)}
                    style={styles.deleteBtn}
                    disabled={deletingId !== null}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Hapus ${foodName}`}
                  >
                    {isDeleting ? (
                      <ActivityIndicator size="small" color="#c62828" />
                    ) : (
                      <Feather name="trash-2" size={16} color="#525b50" />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })
          ) : (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>Belum ada makanan tercatat hari ini.</Text>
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
    backgroundColor: '#f9f9f9',
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f9f9f9',
  },
  header: {
    marginBottom: 20,
    gap: 12,
  },
  greetingContainer: {
    gap: 4,
  },
  greetingTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1a1c1c',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    color: '#40493d',
    lineHeight: 20,
  },
  dateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 9999,
  },
  dateBadgeText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#40493d',
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  statCard: {
    width: '48%',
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
  statCardTop: {
    gap: 10,
  },
  statIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statInfo: {
    gap: 2,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: '#40493d',
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#1a1c1c',
    lineHeight: 26,
  },
  statMeta: {
    fontSize: 11,
    color: '#525b50',
  },
  statProgressBar: {
    width: '100%',
    height: 6,
    backgroundColor: '#eeeeee',
    borderRadius: 9999,
    overflow: 'hidden',
  },
  statProgressFill: {
    height: '100%',
    borderRadius: 9999,
  },
  cardContainer: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  cardHeader: {
    marginBottom: 16,
    gap: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  cardSubtitle: {
    fontSize: 12,
    color: '#40493d',
  },
  chartWrapper: {
    marginTop: 4,
  },
  chartBarsArea: {
    position: 'relative',
  },
  chartTargetOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 2,
  },
  chartTargetDashed: {
    width: '100%',
    height: 1,
    borderWidth: 1,
    borderColor: '#e65100',
    borderStyle: 'dashed',
  },
  chartBarsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingTop: 18,
  },
  chartBarCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  chartBarValue: {
    fontSize: 9,
    color: '#525b50',
    fontWeight: '500',
    height: 12,
  },
  chartBarTrack: {
    width: 22,
    backgroundColor: '#f3f3f3',
    borderRadius: 6,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  chartBarFill: {
    width: '100%',
    borderRadius: 6,
  },
  chartBarLabel: {
    fontSize: 10,
    color: '#525b50',
    fontWeight: '500',
    height: 16,
  },
  chartBarLabelActive: {
    color: '#0d631b',
    fontWeight: '700',
  },
  distributionContainer: {
    alignItems: 'center',
    gap: 16,
  },
  donutCenterCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#f3f3f3',
    borderWidth: 6,
    borderColor: '#2e7d32',
    justifyContent: 'center',
    alignItems: 'center',
  },
  donutCenterVal: {
    fontSize: 22,
    fontWeight: '800',
    color: '#1a1c1c',
  },
  donutCenterMeta: {
    fontSize: 11,
    color: '#40493d',
  },
  segmentedBar: {
    flexDirection: 'row',
    width: '100%',
    height: 10,
    borderRadius: 9999,
    overflow: 'hidden',
    gap: 2,
  },
  segmentedBarEmpty: {
    width: '100%',
    height: 10,
    borderRadius: 9999,
    backgroundColor: '#eeeeee',
  },
  segmentFill: {
    height: '100%',
  },
  donutLegend: {
    width: '100%',
    gap: 10,
    marginTop: 4,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
    marginRight: 8,
  },
  legendLabel: {
    fontSize: 13,
    color: '#40493d',
    flex: 1,
  },
  legendPct: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  macroList: {
    gap: 14,
  },
  macroProgressItem: {
    gap: 6,
  },
  macroProgressTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  macroProgressName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  macroProgressValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  macroProgressTarget: {
    fontSize: 12,
    fontWeight: '400',
    color: '#525b50',
  },
  macroTrack: {
    width: '100%',
    height: 7,
    backgroundColor: '#eeeeee',
    borderRadius: 9999,
    overflow: 'hidden',
  },
  macroFill: {
    height: '100%',
    borderRadius: 9999,
  },
  mealsCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  addMealBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(13,99,27,0.08)',
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 8,
  },
  addMealText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0d631b',
  },
  mealsList: {
    gap: 4,
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f3f3',
    gap: 12,
  },
  mealIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#e8f5e9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealInfo: {
    flex: 1,
  },
  mealName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  mealTime: {
    fontSize: 12,
    color: '#525b50',
    marginTop: 2,
  },
  mealCal: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0d631b',
  },
  deleteBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: '#525b50',
  },
});
