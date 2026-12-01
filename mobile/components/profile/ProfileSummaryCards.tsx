import { View, Text, StyleSheet } from 'react-native';
import Colors, { Fonts } from '@/constants/Colors';
import type { BmiResult } from './profileUtils';

export function AvatarCard({
  fullName,
  username,
  email,
  topInset,
}: {
  fullName: string;
  username: string;
  email: string;
  topInset: number;
}) {
  const displayName = fullName.trim() || username || 'Pengguna';
  const avatarInitial = displayName.charAt(0).toUpperCase();

  return (
    <View style={styles.accountBannerWrap}>
      <View style={[styles.accountWhiteBand, { height: topInset + 56 }]} />
      <View style={styles.accountHeroBody}>
        <View style={styles.avatarRing}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarLetter}>{avatarInitial}</Text>
          </View>
        </View>
        <Text style={styles.avatarName}>{displayName}</Text>
        <Text style={styles.avatarMeta}>
          {[username ? `@${username}` : '', email || ''].filter(Boolean).join(' · ') || 'Akun Jimamet'}
        </Text>
      </View>
    </View>
  );
}

export function BmiCard({ bmi }: { bmi: BmiResult }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Indeks Massa Tubuh (BMI)</Text>
      <View style={styles.bmiDisplayRow}>
        <Text style={[styles.bmiNumber, { color: bmi.category.color }]}>{bmi.display}</Text>
        <View style={[styles.bmiBadge, { backgroundColor: `${bmi.category.color}16` }]}>
          <Text style={[styles.bmiBadgeText, { color: bmi.category.color }]}>{bmi.category.label}</Text>
        </View>
      </View>

      <View style={styles.bmiScaleWrapper}>
        <View style={styles.bmiScaleTrack}>
          <View style={[styles.bmiSegment, { flex: 3.5, backgroundColor: Colors.info }]} />
          <View style={[styles.bmiSegment, { flex: 6.5, backgroundColor: Colors.primaryUi }]} />
          <View style={[styles.bmiSegment, { flex: 5, backgroundColor: '#D97706' }]} />
          <View style={[styles.bmiSegment, { flex: 10, backgroundColor: Colors.error }]} />
        </View>
        {bmi.percent !== null && (
          <View style={[styles.bmiIndicator, { left: `${bmi.percent}%` }]} />
        )}
      </View>
      <View style={styles.bmiScaleLabels}>
        <Text style={styles.bmiScaleText}>15</Text>
        <Text style={styles.bmiScaleText}>18.5</Text>
        <Text style={styles.bmiScaleText}>25</Text>
        <Text style={styles.bmiScaleText}>30</Text>
        <Text style={styles.bmiScaleText}>40</Text>
      </View>
    </View>
  );
}

export function CalorieTargetCard({
  todayCalories,
  estimatedCal,
}: {
  todayCalories: number;
  estimatedCal: number | null;
}) {
  return (
    <View style={styles.calorieCard}>
      <Text style={styles.cardTitle}>Target Kalori Harian</Text>
      <View style={styles.calorieResultRow}>
        <Text style={styles.calorieCurrent}>{Math.round(todayCalories).toLocaleString('id-ID')} / </Text>
        <Text style={styles.calorieTarget}>
          {estimatedCal !== null ? estimatedCal.toLocaleString('id-ID') : '-'}
        </Text>
        <Text style={styles.calorieUnit}> kkal / hari</Text>
      </View>
      <Text style={styles.calorieNote}>
        Dihitung otomatis berdasarkan berat, tinggi, jenis kelamin, dan target kesehatan Anda.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  accountBannerWrap: {
    marginHorizontal: -16,
    marginBottom: 4,
  },
  accountWhiteBand: {
    backgroundColor: Colors.surfaceCard,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  accountHeroBody: {
    alignItems: 'center',
    marginTop: -46,
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  avatarRing: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: Colors.surfaceCard,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 4,
    marginBottom: 10,
  },
  avatarCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 32,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  avatarName: {
    fontSize: 19,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  avatarMeta: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  card: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 12,
    padding: 18,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  calorieCard: {
    backgroundColor: Colors.primaryLight,
    borderRadius: 12,
    padding: 18,
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  bmiDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bmiNumber: {
    fontSize: 30,
    fontFamily: Fonts.bold,
  },
  bmiBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  bmiBadgeText: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
  },
  bmiScaleWrapper: {
    position: 'relative',
    justifyContent: 'center',
    marginTop: 4,
    height: 16,
  },
  bmiScaleTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    gap: 2,
  },
  bmiSegment: {
    height: '100%',
  },
  bmiIndicator: {
    position: 'absolute',
    top: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    marginLeft: -8,
    backgroundColor: Colors.surfaceCard,
    borderWidth: 3,
    borderColor: Colors.text,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 2,
  },
  bmiScaleLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  bmiScaleText: {
    fontSize: 11,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  calorieResultRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  calorieCurrent: {
    fontSize: 17,
    fontFamily: Fonts.semiBold,
    color: Colors.textSecondary,
  },
  calorieTarget: {
    fontSize: 28,
    fontFamily: Fonts.bold,
    color: Colors.primary,
  },
  calorieUnit: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.textSecondary,
  },
  calorieNote: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    color: Colors.primaryDark,
    lineHeight: 18,
  },
});
