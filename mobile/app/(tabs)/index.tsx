import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Animated,
  Easing,
  AccessibilityInfo,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors, { Fonts } from '@/constants/Colors';
import { showDialog } from '@/components/AppDialog';
import { apiDashboardSummary, apiGetMe, apiDeleteFoodRecord, registerCacheReset } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';
import { formatTime } from '@/components/coach/types';
import { round1 } from '@/components/profile/profileUtils';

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

function formatNumber(val: number): string {
  const rounded = round1(val);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function AnimatedProgressBar({
  percent,
  color,
  style,
  delay = 0,
  animKey,
  reducedMotion,
}: {
  percent: number;
  color: string;
  style?: StyleProp<ViewStyle>;
  delay?: number;
  animKey: number;
  reducedMotion: boolean;
}) {
  const anim = useRef(new Animated.Value(0)).current;
  const lastKeyRef = useRef(-1);

  useEffect(() => {
    const clamped = Math.max(0, Math.min(100, percent));
    if (reducedMotion) {
      anim.setValue(clamped);
      lastKeyRef.current = animKey;
      return;
    }
    if (lastKeyRef.current !== animKey) {
      anim.setValue(0);
      lastKeyRef.current = animKey;
    }
    const animation = Animated.timing(anim, {
      toValue: clamped,
      duration: 580,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [percent, delay, animKey, reducedMotion, anim]);

  const width = anim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  return <Animated.View style={[style, { width, backgroundColor: color }]} />;
}

function AnimatedChartBar({
  heightPx,
  color,
  delay,
  animKey,
  reducedMotion,
}: {
  heightPx: number;
  color: string;
  delay: number;
  animKey: number;
  reducedMotion: boolean;
}) {
  const anim = useRef(new Animated.Value(0)).current;
  const lastKeyRef = useRef(-1);

  useEffect(() => {
    if (reducedMotion) {
      anim.setValue(heightPx);
      lastKeyRef.current = animKey;
      return;
    }
    if (lastKeyRef.current !== animKey) {
      anim.setValue(0);
      lastKeyRef.current = animKey;
    }
    const animation = Animated.timing(anim, {
      toValue: heightPx,
      duration: 540,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [heightPx, delay, animKey, reducedMotion, anim]);

  return (
    <Animated.View
      style={[
        styles.chartBarFill,
        {
          height: anim,
          backgroundColor: color,
        },
      ]}
    />
  );
}

let cachedSummaryData: DashboardSummary | null = null;
let cachedUserData: { full_name?: string; username?: string } | null = null;
registerCacheReset(() => {
  cachedSummaryData = null;
  cachedUserData = null;
});

export default function DashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(!cachedSummaryData);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [greeting, setGreeting] = useState(() => getGreetingByHour(new Date().getHours()));
  const [todayStr, setTodayStr] = useState(() => getTodayLabel());
  const [user, setUser] = useState<{ full_name?: string; username?: string } | null>(cachedUserData);
  const [summary, setSummary] = useState<DashboardSummary>(cachedSummaryData || EMPTY_SUMMARY);
  const [animKey, setAnimKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [displayCals, setDisplayCals] = useState(() =>
    Math.round(Number(cachedSummaryData?.total_calories) || 0)
  );

  const sectionAnims = useRef(Array.from({ length: 6 }, () => new Animated.Value(0))).current;
  const donutScale = useRef(new Animated.Value(0.9)).current;
  const calAnim = useRef(new Animated.Value(Math.round(Number(cachedSummaryData?.total_calories) || 0))).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReducedMotion)
      .catch(() => {});
  }, []);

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
      setAnimKey((k) => k + 1);
    }, [loadData])
  );

  useEffect(() => {
    if (loading) return;
    if (reducedMotion) {
      sectionAnims.forEach((v) => v.setValue(1));
      donutScale.setValue(1);
      return;
    }
    sectionAnims.forEach((v) => v.setValue(0));
    donutScale.setValue(0.88);

    const entrance = Animated.parallel([
      Animated.stagger(
        65,
        sectionAnims.map((v) =>
          Animated.timing(v, {
            toValue: 1,
            duration: 360,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          })
        )
      ),
      Animated.spring(donutScale, {
        toValue: 1,
        delay: 220,
        damping: 16,
        stiffness: 180,
        mass: 0.8,
        useNativeDriver: true,
      }),
    ]);
    entrance.start();
    return () => entrance.stop();
  }, [loading, animKey, reducedMotion, sectionAnims, donutScale]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const confirmDeleteMeal = (meal: MealItem) => {
    if (!meal.id || deletingId) return;
    const foodLabel = formatFoodLabel(meal.food_name || 'Makanan');
    showDialog({
      title: 'Hapus Catatan Makan?',
      message: `"${foodLabel}" akan dihapus dari riwayat hari ini.`,
      tone: 'danger',
      icon: 'trash-2',
      buttons: [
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
                showDialog({
                  title: 'Gagal Menghapus',
                  message: 'Gagal menghapus catatan makanan.',
                  tone: 'danger',
                });
              }
            } catch {
              showDialog({
                title: 'Koneksi Error',
                message: 'Tidak dapat terhubung ke server.',
                tone: 'danger',
              });
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    });
  };

  const target = summary.target_calories || 2000;
  const targetProtein = summary.target_protein || Math.round((target * 0.2) / 4);
  const targetCarbs = summary.target_carbs || Math.round((target * 0.5) / 4);
  const targetFat = summary.target_fat || Math.round((target * 0.3) / 9);
  const targetFiber = summary.target_fiber || Math.max(20, Math.min(45, Math.round((target / 1000) * 14)));

  const cals = round1(Number(summary.total_calories) || 0);
  const roundedCals = Math.round(cals);

  useEffect(() => {
    if (loading) return;
    if (reducedMotion) {
      calAnim.setValue(roundedCals);
      setDisplayCals(roundedCals);
      return;
    }
    const listenerId = calAnim.addListener(({ value }) => {
      setDisplayCals(Math.round(value));
    });
    const animation = Animated.timing(calAnim, {
      toValue: roundedCals,
      duration: 550,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
      calAnim.removeListener(listenerId);
    };
  }, [roundedCals, loading, animKey, reducedMotion, calAnim]);

  const sectionStyle = (idx: number) => ({
    opacity: sectionAnims[idx],
    transform: [
      {
        translateY: sectionAnims[idx].interpolate({
          inputRange: [0, 1],
          outputRange: [14, 0],
        }),
      },
    ],
  });

  const prot = round1(Number(summary.total_protein) || 0);
  const carbs = round1(Number(summary.total_carbs) || 0);
  const fat = round1(Number(summary.total_fat) || 0);
  const fiber = round1(Number(summary.total_fiber) || 0);

  const calPct = Math.min((cals / target) * 100, 100);
  const calRemaining = Math.round(target - cals);
  const protPct = Math.min((prot / targetProtein) * 100, 100);
  const carbsPct = Math.min((carbs / targetCarbs) * 100, 100);
  const fatPct = Math.min((fat / targetFat) * 100, 100);

  const totalMacros = prot + carbs + fat;
  const protRatio = totalMacros > 0 ? Math.round((prot / totalMacros) * 100) : 0;
  const carbsRatio = totalMacros > 0 ? Math.round((carbs / totalMacros) * 100) : 0;
  const fatRatio = totalMacros > 0 ? Math.round((fat / totalMacros) * 100) : 0;

  const macroProgressData = [
    { name: 'Protein', value: prot, target: targetProtein, color: Colors.primary, unit: 'g' },
    { name: 'Karbohidrat', value: carbs, target: targetCarbs, color: '#D97706', unit: 'g' },
    { name: 'Lemak', value: fat, target: targetFat, color: Colors.primaryUi, unit: 'g' },
    { name: 'Serat', value: fiber, target: targetFiber, color: '#1D4ED8', unit: 'g' },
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
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.primary]} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Crisp White Top Header Bar */}
      <View style={[styles.topHeader, { paddingTop: Math.max(insets.top + 14, 48) }]}>
        <Text style={styles.greetingTitle}>
          {greeting}, {user?.username || user?.full_name?.split(' ')[0] || 'Pengguna'}
        </Text>
        <Text style={styles.subtitle}>Pantau asupan nutrisi harian Anda untuk mencapai target kesehatan.</Text>
        <View style={styles.dateBadge}>
          <Feather name="calendar" size={13} color={Colors.primary} />
          <Text style={styles.dateBadgeText}>{todayStr}</Text>
        </View>
      </View>

      <View style={styles.body}>
        {/* Primary Hero Card: Daily Calories */}
        <Animated.View style={sectionStyle(0)}>
          <LinearGradient
            colors={Colors.primaryGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroCard}
          >
            <View style={styles.heroTopRow}>
              <View>
                <Text style={styles.heroLabel}>Kalori Hari Ini</Text>
                <View style={styles.heroValueRow}>
                  <Text style={styles.heroValue}>{displayCals.toLocaleString('id-ID')}</Text>
                  <Text style={styles.heroTarget}>/ {target.toLocaleString('id-ID')} kkal</Text>
                </View>
              </View>
              <View style={styles.heroPctBadge}>
                <Text style={styles.heroPctText}>{Math.round(calPct)}%</Text>
              </View>
            </View>

            <View style={styles.heroProgressTrack}>
              <AnimatedProgressBar
                percent={calPct}
                color="#FFFFFF"
                style={styles.heroProgressFill}
                delay={100}
                animKey={animKey}
                reducedMotion={reducedMotion}
              />
            </View>

            <Text style={styles.heroFootNote}>
              {calRemaining >= 0
                ? `Sisa ${calRemaining.toLocaleString('id-ID')} kkal menuju target harian.`
                : `Melebihi target harian sebesar ${Math.abs(calRemaining).toLocaleString('id-ID')} kkal.`}
            </Text>
          </LinearGradient>
        </Animated.View>

        {/* 3 Pastel-Circle Macro Cards */}
        <Animated.View style={[styles.macroRow, sectionStyle(1)]}>
          <View style={styles.macroCard}>
            <View style={[styles.macroCircle, { backgroundColor: Colors.primaryLight }]}>
              <Feather name="activity" size={18} color={Colors.primary} />
            </View>
            <Text style={styles.macroCardLabel}>Protein</Text>
            <Text style={styles.macroCardVal}>{formatNumber(prot)}g</Text>
            <Text style={styles.macroCardMeta}>/ {targetProtein}g</Text>
            <View style={styles.miniTrack}>
              <AnimatedProgressBar
                percent={protPct}
                color={Colors.primary}
                style={styles.miniFill}
                delay={140}
                animKey={animKey}
                reducedMotion={reducedMotion}
              />
            </View>
          </View>

          <View style={styles.macroCard}>
            <View style={[styles.macroCircle, { backgroundColor: '#FFF4E5' }]}>
              <Feather name="sun" size={18} color="#B45309" />
            </View>
            <Text style={styles.macroCardLabel}>Karbo</Text>
            <Text style={styles.macroCardVal}>{formatNumber(carbs)}g</Text>
            <Text style={styles.macroCardMeta}>/ {targetCarbs}g</Text>
            <View style={styles.miniTrack}>
              <AnimatedProgressBar
                percent={carbsPct}
                color="#D97706"
                style={styles.miniFill}
                delay={200}
                animKey={animKey}
                reducedMotion={reducedMotion}
              />
            </View>
          </View>

          <View style={styles.macroCard}>
            <View style={[styles.macroCircle, { backgroundColor: '#EBF5FF' }]}>
              <Feather name="droplet" size={18} color={Colors.info} />
            </View>
            <Text style={styles.macroCardLabel}>Lemak</Text>
            <Text style={styles.macroCardVal}>{formatNumber(fat)}g</Text>
            <Text style={styles.macroCardMeta}>/ {targetFat}g</Text>
            <View style={styles.miniTrack}>
              <AnimatedProgressBar
                percent={fatPct}
                color={Colors.info}
                style={styles.miniFill}
                delay={260}
                animKey={animKey}
                reducedMotion={reducedMotion}
              />
            </View>
          </View>
        </Animated.View>

        {/* Tren Kalori 7 Hari Terakhir */}
        <Animated.View style={[styles.cardContainer, sectionStyle(2)]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Tren Kalori 7 Hari Terakhir</Text>
            <Text style={styles.cardSubtitle}>Target harian: {target.toLocaleString('id-ID')} kkal (garis putus-putus)</Text>
          </View>

          <View style={styles.chartWrapper}>
            <View style={styles.chartBarsArea}>
              <View pointerEvents="none" style={[styles.chartTargetOverlay, { bottom: targetLineBottom + 22 }]}>
                <View style={styles.chartTargetDashed} />
              </View>

              <View style={styles.chartBarsContainer}>
                {calorieChartDays.map((d, idx) => {
                  const barHeightPx =
                    d.value > 0
                      ? Math.max(4, Math.min((d.value / maxChartCal) * BAR_TRACK_HEIGHT, BAR_TRACK_HEIGHT))
                      : 0;
                  const isOver = d.value > d.target;
                  const barColor = isOver
                    ? '#D97706'
                    : d.isToday
                    ? Colors.primary
                    : Colors.primaryUi;
                  return (
                    <View key={d.key} style={styles.chartBarCol}>
                      <Text style={styles.chartBarValue}>{d.value > 0 ? d.value : ''}</Text>
                      <View style={[styles.chartBarTrack, { height: BAR_TRACK_HEIGHT }]}>
                        {barHeightPx > 0 && (
                          <AnimatedChartBar
                            heightPx={barHeightPx}
                            color={barColor}
                            delay={140 + idx * 45}
                            animKey={animKey}
                            reducedMotion={reducedMotion}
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
        </Animated.View>

        {/* Distribusi Nutrisi Hari Ini */}
        <Animated.View style={[styles.cardContainer, sectionStyle(3)]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Distribusi Nutrisi Hari Ini</Text>
          </View>

          <View style={styles.distributionContainer}>
            <Animated.View style={[styles.donutCenterCircle, { transform: [{ scale: donutScale }] }]}>
              <Text style={styles.donutCenterVal}>{displayCals}</Text>
              <Text style={styles.donutCenterMeta}>/ {target} kkal</Text>
            </Animated.View>

            {totalMacros > 0 ? (
              <View style={styles.segmentedBar}>
                {protRatio > 0 && <View style={[styles.segmentFill, { flex: protRatio, backgroundColor: Colors.primary }]} />}
                {carbsRatio > 0 && <View style={[styles.segmentFill, { flex: carbsRatio, backgroundColor: '#D97706' }]} />}
                {fatRatio > 0 && <View style={[styles.segmentFill, { flex: fatRatio, backgroundColor: Colors.primarySoft }]} />}
              </View>
            ) : (
              <View style={styles.segmentedBarEmpty} />
            )}

            <View style={styles.donutLegend}>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: Colors.primary }]} />
                <Text style={styles.legendLabel}>Protein</Text>
                <Text style={styles.legendPct}>{protRatio}% ({formatNumber(prot)}g)</Text>
              </View>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: '#D97706' }]} />
                <Text style={styles.legendLabel}>Karbohidrat</Text>
                <Text style={styles.legendPct}>{carbsRatio}% ({formatNumber(carbs)}g)</Text>
              </View>
              <View style={styles.legendRow}>
                <View style={[styles.legendDot, { backgroundColor: Colors.primarySoft }]} />
                <Text style={styles.legendLabel}>Lemak</Text>
                <Text style={styles.legendPct}>{fatRatio}% ({formatNumber(fat)}g)</Text>
              </View>
            </View>
          </View>
        </Animated.View>

        {/* Progress Makronutrien */}
        <Animated.View style={[styles.cardContainer, sectionStyle(4)]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Progress Makronutrien</Text>
          </View>
          <View style={styles.macroList}>
            {macroProgressData.map((m, idx) => {
              const pct = Math.min((m.value / m.target) * 100, 100);
              return (
                <View key={m.name} style={styles.macroProgressItem}>
                  <View style={styles.macroProgressTop}>
                    <Text style={styles.macroProgressName}>{m.name}</Text>
                    <Text style={styles.macroProgressValue}>
                      {formatNumber(m.value)}{m.unit}{' '}
                      <Text style={styles.macroProgressTarget}>/ {m.target}{m.unit}</Text>
                    </Text>
                  </View>
                  <View style={styles.macroTrack}>
                    <AnimatedProgressBar
                      percent={pct}
                      color={m.color}
                      style={styles.macroFill}
                      delay={160 + idx * 60}
                      animKey={animKey}
                      reducedMotion={reducedMotion}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        </Animated.View>

        {/* Riwayat Makan Hari Ini */}
        <Animated.View style={sectionStyle(5)}>
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={styles.sectionTitle}>Riwayat Makan Hari Ini</Text>
              <Text style={styles.sectionSub}>{summary.meals?.length || 0} makanan tercatat</Text>
            </View>
            <TouchableOpacity
              style={styles.addMealBtn}
              onPress={() => router.push('/(tabs)/scan')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Tambah catatan makanan"
            >
              <Feather name="plus" size={14} color={Colors.primary} />
              <Text style={styles.addMealText}>Tambah</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.mealsList, { marginTop: 12 }]}>
            {summary.meals && summary.meals.length > 0 ? (
              summary.meals.map((meal: MealItem, index: number) => {
                const foodName = formatFoodLabel(meal.food_name || 'Makanan');
                const time = formatTime(meal.recorded_at) || '-';
                const isDeleting = deletingId === meal.id;

                return (
                  <View key={meal.id || index} style={styles.mealCard}>
                    <View style={styles.mealIconBox}>
                      <Feather name="coffee" size={18} color={Colors.primary} />
                    </View>
                    <View style={styles.mealInfo}>
                      <Text style={styles.mealName} numberOfLines={1}>{foodName}</Text>
                      <Text style={styles.mealTime}>{time} WIB</Text>
                    </View>
                    <Text style={styles.mealCal}>{Math.round(Number(meal.calories ?? 0))} kkal</Text>
                    <TouchableOpacity
                      onPress={() => confirmDeleteMeal(meal)}
                      style={styles.deleteBtn}
                      disabled={deletingId !== null}
                      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Hapus ${foodName}`}
                    >
                      {isDeleting ? (
                        <ActivityIndicator size="small" color={Colors.error} />
                      ) : (
                        <Feather name="trash-2" size={16} color={Colors.textMuted} />
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })
            ) : (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconCircle}>
                  <Feather name="coffee" size={22} color={Colors.primary} />
                </View>
                <Text style={styles.emptyTitle}>Belum ada makanan tercatat hari ini</Text>
                <Text style={styles.emptyText}>Ketuk tombol Scan AI di tengah bawah untuk mencatat makanan pertama Anda.</Text>
              </View>
            )}
          </View>
        </Animated.View>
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
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 6,
  },
  greetingTitle: {
    fontSize: 21,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    lineHeight: 19,
  },
  dateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 4,
  },
  dateBadgeText: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    color: Colors.primary,
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  heroCard: {
    borderRadius: 14,
    padding: 18,
    gap: 12,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 4,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  heroLabel: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    color: Colors.primaryLight,
  },
  heroValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 2,
  },
  heroValue: {
    fontSize: 30,
    fontFamily: Fonts.bold,
    color: '#FFFFFF',
    lineHeight: 36,
  },
  heroTarget: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.primaryLight,
  },
  heroPctBadge: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  heroPctText: {
    fontSize: 12,
    fontFamily: Fonts.semiBold,
    color: '#FFFFFF',
  },
  heroProgressTrack: {
    width: '100%',
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.25)',
    borderRadius: 999,
    overflow: 'hidden',
  },
  heroProgressFill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
  },
  heroFootNote: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.primaryLight,
  },
  macroRow: {
    flexDirection: 'row',
    gap: 10,
  },
  macroCard: {
    flex: 1,
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    gap: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
  },
  macroCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  macroCardLabel: {
    fontSize: 11,
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
  },
  macroCardVal: {
    fontSize: 16,
    fontFamily: Fonts.bold,
    color: Colors.text,
    lineHeight: 20,
  },
  macroCardMeta: {
    fontSize: 11,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  miniTrack: {
    width: '100%',
    height: 5,
    backgroundColor: Colors.surface,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 4,
  },
  miniFill: {
    height: '100%',
    borderRadius: 999,
  },
  cardContainer: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
  },
  cardHeader: {
    marginBottom: 14,
    gap: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  cardSubtitle: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  chartWrapper: {
    marginTop: 2,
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
    borderColor: '#D97706',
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
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
    height: 13,
  },
  chartBarTrack: {
    width: 22,
    backgroundColor: Colors.surface,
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
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
    height: 16,
  },
  chartBarLabelActive: {
    color: Colors.primary,
    fontFamily: Fonts.semiBold,
  },
  distributionContainer: {
    alignItems: 'center',
    gap: 14,
  },
  donutCenterCircle: {
    width: 118,
    height: 118,
    borderRadius: 59,
    backgroundColor: Colors.primaryLight,
    borderWidth: 6,
    borderColor: Colors.primaryUi,
    justifyContent: 'center',
    alignItems: 'center',
  },
  donutCenterVal: {
    fontSize: 22,
    fontFamily: Fonts.bold,
    color: Colors.text,
  },
  donutCenterMeta: {
    fontSize: 11,
    fontFamily: Fonts.medium,
    color: Colors.textSecondary,
  },
  segmentedBar: {
    flexDirection: 'row',
    width: '100%',
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
    gap: 2,
  },
  segmentedBarEmpty: {
    width: '100%',
    height: 10,
    borderRadius: 999,
    backgroundColor: Colors.surface,
  },
  segmentFill: {
    height: '100%',
  },
  donutLegend: {
    width: '100%',
    gap: 10,
    marginTop: 2,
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
    fontFamily: Fonts.regular,
    color: Colors.textSecondary,
    flex: 1,
  },
  legendPct: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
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
    fontFamily: Fonts.medium,
    color: Colors.text,
  },
  macroProgressValue: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  macroProgressTarget: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  macroTrack: {
    width: '100%',
    height: 7,
    backgroundColor: Colors.surface,
    borderRadius: 999,
    overflow: 'hidden',
  },
  macroFill: {
    height: '100%',
    borderRadius: 999,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  sectionSub: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  addMealBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 10,
  },
  addMealText: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  mealsList: {
    gap: 10,
  },
  mealCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 8,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  mealIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealInfo: {
    flex: 1,
  },
  mealName: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  mealTime: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    marginTop: 1,
  },
  mealCal: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  deleteBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  emptyCard: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 14,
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
