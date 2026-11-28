import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import { apiListFoodRecords, registerCacheReset } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';

interface MealRecord {
  id: string;
  dateStr: string;
  timeStr: string;
  rawDate: Date;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  imageUrl?: string | null;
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
  const [records, setRecords] = useState<MealRecord[]>(cachedHistoryRecords);

  const loadRecords = useCallback(async () => {
    try {
      const { ok, data } = await apiListFoodRecords();
      if (ok && Array.isArray(data)) {
        const mapped: MealRecord[] = data.map((r: any) => {
          const dateVal = new Date(r.recorded_at || r.consumed_at || r.tanggal || r.created_at || Date.now());
          const images = r.images as Record<string, unknown> | null;
          const imageUrl = (images?.file_path as string | null) || (r.image_url as string | null);

          return {
            id: r.id || r.id_analysis || String(Math.random()),
            dateStr: dateVal.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }),
            timeStr: dateVal.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
            rawDate: dateVal,
            name: formatFoodLabel(r.food_name || r.nama_makanan || 'Makanan'),
            calories: Number(r.calories || r.kalori || 0),
            protein: Number(r.protein || 0),
            carbs: Number(r.carbs || r.karbohidrat || 0),
            fat: Number(r.fat || r.lemak || 0),
            imageUrl,
          };
        });
        setRecords(mapped);
        cachedHistoryRecords = mapped;
      }
    } catch {
      // Ignore network errors gracefully
    } finally {
      setLoading(false);
      setRefreshing(false);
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

  const now = new Date();
  const todayDateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

  const filtered = records.filter((r) => {
    const matchSearch = r.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchSearch) return false;

    if (filter === 'today') {
      return r.dateStr === todayDateStr;
    }
    if (filter === 'week') {
      const diffMs = now.getTime() - r.rawDate.getTime();
      return diffMs >= 0 && diffMs <= 7 * 24 * 60 * 60 * 1000;
    }
    return true;
  });

  const totalCal = filtered.reduce((s, i) => s + i.calories, 0);
  const totalProtein = filtered.reduce((s, i) => s + i.protein, 0);
  const totalCarbs = filtered.reduce((s, i) => s + i.carbs, 0);
  const totalFat = filtered.reduce((s, i) => s + i.fat, 0);

  const grouped = filtered.reduce<Record<string, MealRecord[]>>((acc, item) => {
    if (!acc[item.dateStr]) acc[item.dateStr] = [];
    acc[item.dateStr].push(item);
    return acc;
  }, {});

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
      {/* ── Header 1:1 with Web ── */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Histori Konsumsi</Text>
        <Text style={styles.headerSubtitle}>Lihat riwayat asupan makanan Anda.</Text>
      </View>

      {/* ── 4 Summary Cards (1:1 with Web) ── */}
      <View style={styles.summaryGrid}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Total Kalori</Text>
          <Text style={[styles.summaryVal, { color: '#0d631b' }]}>{totalCal.toLocaleString()}</Text>
          <Text style={styles.summaryUnit}>kkal</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Protein</Text>
          <Text style={styles.summaryVal}>{Math.round(totalProtein)}</Text>
          <Text style={styles.summaryUnit}>gram</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Karbohidrat</Text>
          <Text style={styles.summaryVal}>{Math.round(totalCarbs)}</Text>
          <Text style={styles.summaryUnit}>gram</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Lemak</Text>
          <Text style={styles.summaryVal}>{Math.round(totalFat)}</Text>
          <Text style={styles.summaryUnit}>gram</Text>
        </View>
      </View>

      {/* ── Toolbar: Filters & Search (1:1 Web) ── */}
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
                activeOpacity={0.8}
              >
                <Text style={[styles.filterTabText, active && styles.filterTabTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.searchWrapper}>
          <Feather name="search" size={16} color="#707a6c" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari makanan..."
            placeholderTextColor="#707a6c"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Feather name="x" size={16} color="#707a6c" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* ── History List Grouped by Date (1:1 Web) ── */}
      <View style={styles.historyList}>
        {Object.entries(grouped).map(([date, items]) => {
          const dayTotalCal = items.reduce((s, m) => s + m.calories, 0);

          return (
            <View key={date} style={styles.dateGroupCard}>
              <View style={styles.dateHeader}>
                <View style={styles.dateBadge}>
                  <Text style={styles.dateBadgeText}>{date}</Text>
                </View>
                <Text style={styles.dateCalText}>{dayTotalCal.toLocaleString()} kkal</Text>
              </View>

              <View style={styles.mealsTable}>
                {items.map((meal, index) => (
                  <View key={meal.id || index} style={styles.mealRow}>
                    <Text style={styles.mealEmoji}>🍽️</Text>
                    <View style={styles.mealInfo}>
                      <Text style={styles.mealName}>{meal.name}</Text>
                      <Text style={styles.mealTime}>{meal.timeStr}</Text>
                    </View>
                    <View style={styles.nutrientPillsContainer}>
                      <View style={[styles.nutrientPill, { backgroundColor: 'rgba(46,125,50,0.08)' }]}>
                        <Text style={[styles.nutrientPillText, { color: '#2e7d32' }]}>P: {Math.round(meal.protein)}g</Text>
                      </View>
                      <View style={[styles.nutrientPill, { backgroundColor: 'rgba(76,175,80,0.08)' }]}>
                        <Text style={[styles.nutrientPillText, { color: '#4caf50' }]}>K: {Math.round(meal.carbs)}g</Text>
                      </View>
                      <View style={[styles.nutrientPill, { backgroundColor: 'rgba(255,152,0,0.08)' }]}>
                        <Text style={[styles.nutrientPillText, { color: '#f57c00' }]}>L: {Math.round(meal.fat)}g</Text>
                      </View>
                    </View>
                    <Text style={styles.mealCal}>{Math.round(meal.calories)} kkal</Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })}

        {filtered.length === 0 && (
          <View style={styles.emptyContainer}>
            <Feather name="clock" size={32} color="#707a6c" />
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

  /* Summary 4-Grid */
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
    color: '#707a6c',
  },

  /* Toolbar */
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
    paddingVertical: 8,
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
    color: '#707a6c',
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
    paddingHorizontal: 12,
    height: 44,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1a1c1c',
  },

  /* History Date Groups */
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
    gap: 8,
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
  },
  mealEmoji: {
    fontSize: 20,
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
    fontSize: 11,
    color: '#707a6c',
    marginTop: 2,
  },
  nutrientPillsContainer: {
    flexDirection: 'row',
    gap: 4,
  },
  nutrientPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  nutrientPillText: {
    fontSize: 10,
    fontWeight: '600',
  },
  mealCal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1a1c1c',
    minWidth: 55,
    textAlign: 'right',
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
    color: '#707a6c',
  },
});
