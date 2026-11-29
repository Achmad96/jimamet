import { View, Text, StyleSheet } from 'react-native';
import type { BmiResult } from './profileUtils';

export function AvatarCard({
  fullName,
  username,
}: {
  fullName: string;
  username: string;
}) {
  const displayName = fullName.trim() || username || 'Pengguna';
  const avatarInitial = displayName.charAt(0).toUpperCase();

  return (
    <View style={styles.avatarCard}>
      <View style={styles.avatarBig}>
        <Text style={styles.avatarLetter}>{avatarInitial}</Text>
      </View>
      <Text style={styles.avatarName}>{displayName}</Text>
      {username ? <Text style={styles.avatarUsername}>@{username}</Text> : null}
    </View>
  );
}

export function BmiCard({ bmi }: { bmi: BmiResult }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Indeks Massa Tubuh (BMI)</Text>
      <View style={styles.bmiDisplayRow}>
        <Text style={[styles.bmiNumber, { color: bmi.category.color }]}>{bmi.display}</Text>
        <View style={[styles.bmiBadge, { backgroundColor: `${bmi.category.color}18` }]}>
          <Text style={[styles.bmiBadgeText, { color: bmi.category.color }]}>{bmi.category.label}</Text>
        </View>
      </View>

      <View style={styles.bmiScaleWrapper}>
        <View style={styles.bmiScaleTrack}>
          <View style={[styles.bmiSegment, { flex: 3.5, backgroundColor: '#1565c0' }]} />
          <View style={[styles.bmiSegment, { flex: 6.5, backgroundColor: '#1b6d24' }]} />
          <View style={[styles.bmiSegment, { flex: 5, backgroundColor: '#b45309' }]} />
          <View style={[styles.bmiSegment, { flex: 10, backgroundColor: '#ba1a1a' }]} />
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
    <View style={styles.card}>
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
  avatarCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  avatarBig: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(46,125,50,0.1)',
    borderWidth: 2,
    borderColor: '#0d631b',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  avatarLetter: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0d631b',
  },
  avatarName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  avatarUsername: {
    fontSize: 13,
    color: '#525b50',
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 18,
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  bmiDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bmiNumber: {
    fontSize: 32,
    fontWeight: '800',
  },
  bmiBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  bmiBadgeText: {
    fontSize: 13,
    fontWeight: '700',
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
    backgroundColor: '#ffffff',
    borderWidth: 3,
    borderColor: '#1a1c1c',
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
    color: '#525b50',
  },
  calorieResultRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  calorieCurrent: {
    fontSize: 18,
    color: '#40493d',
    fontWeight: '600',
  },
  calorieTarget: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1a1c1c',
  },
  calorieUnit: {
    fontSize: 14,
    color: '#525b50',
  },
  calorieNote: {
    fontSize: 12,
    color: '#525b50',
    lineHeight: 16,
  },
});
