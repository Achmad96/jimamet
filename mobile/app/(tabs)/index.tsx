import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import { apiDashboardSummary, apiGetMe, apiDeleteFoodRecord, registerCacheReset } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';

interface MealItem {
  id: string;
  food_name?: string;
  nama_makanan?: string;
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  consumed_at?: string;
  tanggal?: string;
  recorded_at?: string;
}

let cachedSummaryData: any = null;
let cachedUserData: any = null;
registerCacheReset(() => {
  cachedSummaryData = null;
  cachedUserData = null;
});

export default function DashboardScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(!cachedSummaryData);
  const [refreshing, setRefreshing] = useState(false);
  const [greeting, setGreeting] = useState('Selamat Pagi');
  const [user, setUser] = useState<{ full_name?: string; username?: string } | null>(cachedUserData);

  const [summary, setSummary] = useState(
    cachedSummaryData || {
      total_calories: 0,
      target_calories: 2000,
      total_protein: 0,
      total_carbs: 0,
      total_fat: 0,
      total_fiber: 0,
      meals: [] as MealItem[],
      weekly_data: [] as { date: string; calories: number }[],
    }
  );

  const loadData = useCallback(async () => {
    try {
      const [userRes, summaryRes] = await Promise.all([
        apiGetMe(),
        apiDashboardSummary(),
      ]);
      if (userRes.ok) {
        setUser(userRes.data);
        cachedUserData = userRes.data;
      }
      if (summaryRes.ok) {
        setSummary(summaryRes.data);
        cachedSummaryData = summaryRes.data;
      }
    } catch (e) {
      console.warn('Failed to load dashboard:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const h = new Date().getHours();
    if (h >= 5 && h < 11) setGreeting('Selamat Pagi');
    else if (h >= 11 && h < 15) setGreeting('Selamat Siang');
    else if (h >= 15 && h < 18) setGreeting('Selamat Sore');
    else setGreeting('Selamat Malam');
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

  const handleDeleteMeal = async (mealId: string) => {
    const { ok } = await apiDeleteFoodRecord(mealId);
    if (ok) {
      loadData();
    }
  };

  // Standard Nutrition Targets (1:1 with Web)
  const DEFAULT_CALORIE_TARGET = 2000;
  const DEFAULT_PROTEIN_TARGET = 60;
  const DEFAULT_CARB_TARGET = 200;
  const DEFAULT_FAT_TARGET = 60;
  const DEFAULT_FIBER_TARGET = 25;

  const target = summary.target_calories || DEFAULT_CALORIE_TARGET;
  const cals = summary.total_calories || 0;
  const calPct = Math.min((cals / target) * 100, 100);

  const prot = Number(summary.total_protein) || 0;
  const protPct = Math.min((prot / DEFAULT_PROTEIN_TARGET) * 100, 100);

  const carbs = Number(summary.total_carbs) || 0;
  const carbsPct = Math.min((carbs / DEFAULT_CARB_TARGET) * 100, 100);

  const fat = Number(summary.total_fat) || 0;
  const fatPct = Math.min((fat / DEFAULT_FAT_TARGET) * 100, 100);
  const fiber = Number(summary.total_fiber) || 0;

  const totalMacros = prot + carbs + fat || 1;
  const protRatio = Math.round((prot / totalMacros) * 100);
  const carbsRatio = Math.round((carbs / totalMacros) * 100);
  const fatRatio = Math.round((fat / totalMacros) * 100);

  const macroProgressData = [
    { name: 'Protein', value: prot, target: DEFAULT_PROTEIN_TARGET, color: '#2e7d32', unit: 'g' },
    { name: 'Karbo', value: carbs, target: DEFAULT_CARB_TARGET, color: '#4caf50', unit: 'g' },
    { name: 'Lemak', value: fat, target: DEFAULT_FAT_TARGET, color: '#a5d6a7', unit: 'g' },
    { name: 'Serat', value: fiber, target: DEFAULT_FIBER_TARGET, color: '#1b6d24', unit: 'g' },
  ];

  // 7-day Weekly Calorie Chart (1:1 with Web)
  const calorieChartDays = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const offset = d.getTimezoneOffset();
    const localDate = new Date(d.getTime() - offset * 60 * 1000);
    const isoDate = localDate.toISOString().split('T')[0];
    const dayName = i === 6 ? 'Hari Ini' : d.toLocaleDateString('id-ID', { weekday: 'short' });
    const apiDay = summary.weekly_data?.find((w: any) => w.date === isoDate);
    const val = apiDay ? apiDay.calories : i === 6 ? cals : 0;
    return { day: dayName, value: val, target };
  });

  const maxChartCal = Math.max(target, ...calorieChartDays.map((d) => d.value), 2000);

  const todayStr = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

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
      {/* ── Header Matching Web ── */}
      <View style={styles.header}>
        <View style={styles.greetingContainer}>
          <Text style={styles.greetingTitle}>
            {greeting}, {user?.username || user?.full_name?.split(' ')[0] || 'User'}! 👋
          </Text>
          <Text style={styles.subtitle}>Pantau asupan nutrisi harian Anda untuk mencapai target kesehatan.</Text>
        </View>
        <View style={styles.dateBadge}>
          <Text style={styles.dateBadgeText}>📅 {todayStr}</Text>
        </View>
      </View>

      {/* ── 4 Stat Cards in 2x2 Grid (1:1 Web) ── */}
      <View style={styles.statGrid}>
        {/* Card 1: Kalori */}
        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(46,125,50,0.08)' }]}>
              <Text style={styles.statEmoji}>🔥</Text>
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Kalori Hari Ini</Text>
              <Text style={styles.statValue}>{Math.round(cals)}</Text>
              <Text style={styles.statMeta}>/ {target} kkal</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${calPct}%`, backgroundColor: '#2e7d32' }]} />
          </View>
        </View>

        {/* Card 2: Protein */}
        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(76,175,80,0.08)' }]}>
              <Text style={styles.statEmoji}>🥩</Text>
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Protein</Text>
              <Text style={styles.statValue}>{Math.round(prot)}g</Text>
              <Text style={styles.statMeta}>/ {DEFAULT_PROTEIN_TARGET}g target</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${protPct}%`, backgroundColor: '#4caf50' }]} />
          </View>
        </View>

        {/* Card 3: Karbohidrat */}
        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(255,152,0,0.08)' }]}>
              <Text style={styles.statEmoji}>🍞</Text>
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Karbohidrat</Text>
              <Text style={styles.statValue}>{Math.round(carbs)}g</Text>
              <Text style={styles.statMeta}>/ {DEFAULT_CARB_TARGET}g target</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${carbsPct}%`, backgroundColor: '#ff9800' }]} />
          </View>
        </View>

        {/* Card 4: Lemak */}
        <View style={styles.statCard}>
          <View style={styles.statCardTop}>
            <View style={[styles.statIconBadge, { backgroundColor: 'rgba(233,30,99,0.08)' }]}>
              <Text style={styles.statEmoji}>🥑</Text>
            </View>
            <View style={styles.statInfo}>
              <Text style={styles.statLabel}>Lemak</Text>
              <Text style={styles.statValue}>{Math.round(fat)}g</Text>
              <Text style={styles.statMeta}>/ {DEFAULT_FAT_TARGET}g target</Text>
            </View>
          </View>
          <View style={styles.statProgressBar}>
            <View style={[styles.statProgressFill, { width: `${fatPct}%`, backgroundColor: '#a5d6a7' }]} />
          </View>
        </View>
      </View>

      {/* ── Tren Kalori 7 Hari Terakhir (1:1 Web Bar Chart) ── */}
      <View style={styles.cardContainer}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Tren Kalori 7 Hari Terakhir</Text>
          <Text style={styles.cardSubtitle}>Target harian: {target} kkal</Text>
        </View>

        <View style={styles.chartWrapper}>
          <View style={styles.chartBarsContainer}>
            {calorieChartDays.map((d, index) => {
              const barHeightPct = Math.min((d.value / maxChartCal) * 100, 100);
              const isOver = d.value > d.target;
              return (
                <View key={index} style={styles.chartBarCol}>
                  <Text style={styles.chartBarValue}>{d.value > 0 ? d.value : ''}</Text>
                  <View style={styles.chartBarTrack}>
                    <View
                      style={[
                        styles.chartBarFill,
                        {
                          height: `${Math.max(barHeightPct, 4)}%`,
                          backgroundColor: isOver ? '#ff9800' : '#2e7d32',
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.chartBarLabel, d.day === 'Hari Ini' && styles.chartBarLabelActive]}>
                    {d.day}
                  </Text>
                </View>
              );
            })}
          </View>
          <View style={styles.chartTargetLine}>
            <View style={styles.chartTargetDashed} />
            <Text style={styles.chartTargetText}>{target} kkal</Text>
          </View>
        </View>
      </View>

      {/* ── Distribusi Nutrisi Hari Ini (1:1 Web Donut/Macro) ── */}
      <View style={styles.cardContainer}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Distribusi Nutrisi Hari Ini</Text>
        </View>

        <View style={styles.distributionContainer}>
          {/* Circular Center Metric */}
          <View style={styles.donutCenterCircle}>
            <Text style={styles.donutCenterVal}>{Math.round(cals)}</Text>
            <Text style={styles.donutCenterMeta}>/ {target} kkal</Text>
          </View>

          {/* Segmented Macro Bar */}
          <View style={styles.segmentedBar}>
            <View style={[styles.segmentFill, { flex: protRatio || 1, backgroundColor: '#2e7d32' }]} />
            <View style={[styles.segmentFill, { flex: carbsRatio || 1, backgroundColor: '#4caf50' }]} />
            <View style={[styles.segmentFill, { flex: fatRatio || 1, backgroundColor: '#a5d6a7' }]} />
          </View>

          {/* Legend Items */}
          <View style={styles.donutLegend}>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#2e7d32' }]} />
              <Text style={styles.legendLabel}>Protein</Text>
              <Text style={styles.legendPct}>{protRatio}% ({Math.round(prot)}g)</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#4caf50' }]} />
              <Text style={styles.legendLabel}>Karbohidrat</Text>
              <Text style={styles.legendPct}>{carbsRatio}% ({Math.round(carbs)}g)</Text>
            </View>
            <View style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: '#a5d6a7' }]} />
              <Text style={styles.legendLabel}>Lemak</Text>
              <Text style={styles.legendPct}>{fatRatio}% ({Math.round(fat)}g)</Text>
            </View>
          </View>
        </View>
      </View>

      {/* ── Progress Makronutrien (1:1 Web) ── */}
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
                    {m.value}{m.unit} <Text style={styles.macroProgressTarget}>/ {m.target}{m.unit}</Text>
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

      {/* ── Riwayat Makan Hari Ini (1:1 Web) ── */}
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
          >
            <Feather name="plus" size={14} color="#2e7d32" />
            <Text style={styles.addMealText}>Tambah</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.mealsList}>
          {summary.meals && summary.meals.length > 0 ? (
            summary.meals.map((meal: MealItem, index: number) => {
              const foodName = formatFoodLabel(meal.food_name || meal.nama_makanan || 'Makanan');
              const rawTime = meal.consumed_at || meal.tanggal || meal.recorded_at;
              const time = rawTime
                ? new Date(rawTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                : '-';

              return (
                <View key={meal.id || index} style={styles.mealRow}>
                  <Text style={styles.mealEmoji}>🍽️</Text>
                  <View style={styles.mealInfo}>
                    <Text style={styles.mealName}>{foodName}</Text>
                    <Text style={styles.mealTime}>{time}</Text>
                  </View>
                  <Text style={styles.mealCal}>{Math.round(meal.calories)} kkal</Text>
                  <TouchableOpacity
                    onPress={() => handleDeleteMeal(meal.id)}
                    style={styles.deleteBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Feather name="trash-2" size={15} color={Colors.textMuted} />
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

  /* Header */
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

  /* Stat Cards Grid (2x2) */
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
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statEmoji: {
    fontSize: 18,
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
    color: '#707a6c',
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

  /* Card Container */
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

  /* Bar Chart */
  chartWrapper: {
    marginTop: 8,
    gap: 8,
  },
  chartBarsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 140,
    paddingTop: 20,
  },
  chartBarCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  chartBarValue: {
    fontSize: 9,
    color: '#707a6c',
    fontWeight: '500',
    height: 12,
  },
  chartBarTrack: {
    width: 22,
    height: 90,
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
    color: '#707a6c',
    fontWeight: '500',
  },
  chartBarLabelActive: {
    color: '#0d631b',
    fontWeight: '700',
  },
  chartTargetLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  chartTargetDashed: {
    flex: 1,
    height: 1,
    borderWidth: 1,
    borderColor: '#ff9800',
    borderStyle: 'dashed',
  },
  chartTargetText: {
    fontSize: 10,
    color: '#ff9800',
    fontWeight: '600',
  },

  /* Donut / Distribution */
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

  /* Progress Makronutrien */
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
    color: '#707a6c',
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

  /* Meals List */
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
    backgroundColor: 'rgba(46,125,50,0.08)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addMealText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2e7d32',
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
  mealEmoji: {
    fontSize: 22,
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
    color: '#707a6c',
    marginTop: 2,
  },
  mealCal: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2e7d32',
  },
  deleteBtn: {
    padding: 6,
  },
  emptyContainer: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: '#707a6c',
  },
});
