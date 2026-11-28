import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import { apiGetProfile, apiUpdateProfile, apiDashboardSummary, apiLogout, registerCacheReset } from '@/lib/api';

let cachedProfileForm: any = null;
let cachedProfileCalories = 0;
registerCacheReset(() => {
  cachedProfileForm = null;
  cachedProfileCalories = 0;
});

export default function ProfileScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(!cachedProfileForm);
  const [saving, setSaving] = useState(false);
  const [todayCalories, setTodayCalories] = useState(cachedProfileCalories);

  const [form, setForm] = useState(
    cachedProfileForm || {
      fullName: '',
      username: '',
      email: '',
      age: '',
      weight: '',
      height: '',
      gender: 'male',
      activityLevel: 'moderate',
      goal: 'maintain',
    }
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      async function fetchProfile() {
        try {
          const [profRes, sumRes] = await Promise.all([
            apiGetProfile(),
            apiDashboardSummary(),
          ]);

          if (!active) return;

          if (profRes.ok && profRes.data) {
            const loadedForm = {
              fullName: profRes.data.full_name || '',
              username: profRes.data.username || '',
              email: profRes.data.email || '',
              age: profRes.data.age ? String(profRes.data.age) : '',
              weight: profRes.data.weight ? String(profRes.data.weight) : '',
              height: profRes.data.height ? String(profRes.data.height) : '',
              gender: profRes.data.gender || 'male',
              activityLevel: profRes.data.activity_level || 'moderate',
              goal: profRes.data.goal || 'maintain',
            };
            setForm(loadedForm);
            cachedProfileForm = loadedForm;
          }

          if (sumRes.ok && sumRes.data) {
            const cal = sumRes.data.total_calories || 0;
            setTodayCalories(cal);
            cachedProfileCalories = cal;
          }
        } catch (e) {
          console.warn('Failed to fetch profile:', e);
        } finally {
          if (active) setLoading(false);
        }
      }

      fetchProfile();
      return () => { active = false; };
    }, [])
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const { ok, data } = await apiUpdateProfile({
        full_name: form.fullName,
        age: form.age ? parseInt(form.age) : null,
        weight: form.weight ? parseFloat(form.weight) : null,
        height: form.height ? parseFloat(form.height) : null,
        gender: form.gender,
        activity_level: form.activityLevel,
        goal: form.goal,
      });

      if (ok) {
        cachedProfileForm = { ...form };
        Alert.alert('Sukses', 'Profil berhasil diperbarui!');
      } else {
        Alert.alert('Error', data?.error || 'Gagal menyimpan profil.');
      }
    } catch {
      Alert.alert('Error', 'Terjadi kesalahan jaringan.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert('Konfirmasi Logout', 'Apakah Anda yakin ingin keluar dari akun?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Keluar',
        style: 'destructive',
        onPress: async () => {
          await apiLogout();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  // BMI Calculation (1:1 Web)
  const w = parseFloat(form.weight);
  const h = parseFloat(form.height);
  const bmiVal = w && h ? (w / (h / 100) ** 2).toFixed(1) : null;

  const getBmiCategory = () => {
    if (!bmiVal) return { label: '—', color: '#707a6c' };
    const num = parseFloat(bmiVal);
    if (num < 18.5) return { label: 'Kurus', color: '#2196f3' };
    if (num < 25) return { label: 'Normal', color: '#2e7d32' };
    if (num < 30) return { label: 'Overweight', color: '#ff9800' };
    return { label: 'Obesitas', color: '#ba1a1a' };
  };

  const bmiCat = getBmiCategory();

  // Estimated Daily Calorie Target (1:1 Web formula)
  const estimateCalories = () => {
    const a = parseFloat(form.age);
    if (!w || !h || !a) return 2000;
    const bmr = form.gender === 'male'
      ? 10 * w + 6.25 * h - 5 * a + 5
      : 10 * w + 6.25 * h - 5 * a - 161;
    const factors: Record<string, number> = {
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      active: 1.725,
      veryActive: 1.9,
    };
    const tdee = bmr * (factors[form.activityLevel] || 1.55);
    if (form.goal === 'lose') return Math.round(tdee - 400);
    if (form.goal === 'gain') return Math.round(tdee + 400);
    return Math.round(tdee);
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0d631b" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* ── Header 1:1 with Web ── */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Kelola Profil</Text>
        <Text style={styles.headerSubtitle}>Atur informasi pribadi dan target kesehatan Anda.</Text>
      </View>

      {/* ── Avatar Profile Card (1:1 Web) ── */}
      <View style={styles.avatarCard}>
        <View style={styles.avatarBig}>
          <Text style={styles.avatarLetter}>
            {form.fullName ? form.fullName.charAt(0).toUpperCase() : form.username ? form.username.charAt(0).toUpperCase() : 'U'}
          </Text>
        </View>
        <Text style={styles.avatarName}>{form.fullName || 'Nama Lengkap'}</Text>
        <Text style={styles.avatarUsername}>@{form.username || 'username'}</Text>
      </View>

      {/* ── Card 1: Informasi Pribadi ── */}
      <View style={styles.card}>
        <View style={styles.cardTitleRow}>
          <Feather name="user" size={17} color="#0d631b" />
          <Text style={styles.cardTitle}>Informasi Pribadi</Text>
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Nama Lengkap</Text>
          <TextInput
            style={styles.fieldInput}
            value={form.fullName}
            onChangeText={(val) => setForm({ ...form, fullName: val })}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Email</Text>
          <TextInput
            style={styles.fieldInput}
            value={form.email}
            editable={false}
            keyboardType="email-address"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Username</Text>
          <TextInput
            style={styles.fieldInput}
            value={form.username}
            editable={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Usia</Text>
          <View style={styles.inputWithUnit}>
            <TextInput
              style={styles.inputInner}
              keyboardType="numeric"
              value={form.age}
              onChangeText={(val) => setForm({ ...form, age: val })}
            />
            <Text style={styles.unitText}>tahun</Text>
          </View>
        </View>
      </View>

      {/* ── Card 2: Metrik Tubuh ── */}
      <View style={styles.card}>
        <View style={styles.cardTitleRow}>
          <Feather name="activity" size={17} color="#0d631b" />
          <Text style={styles.cardTitle}>Metrik Tubuh</Text>
        </View>

        <View style={styles.row}>
          <View style={[styles.field, { flex: 1, marginRight: 8 }]}>
            <Text style={styles.fieldLabel}>Berat Badan</Text>
            <View style={styles.inputWithUnit}>
              <TextInput
                style={styles.inputInner}
                keyboardType="numeric"
                value={form.weight}
                onChangeText={(val) => setForm({ ...form, weight: val })}
              />
              <Text style={styles.unitText}>kg</Text>
            </View>
          </View>

          <View style={[styles.field, { flex: 1, marginLeft: 8 }]}>
            <Text style={styles.fieldLabel}>Tinggi Badan</Text>
            <View style={styles.inputWithUnit}>
              <TextInput
                style={styles.inputInner}
                keyboardType="numeric"
                value={form.height}
                onChangeText={(val) => setForm({ ...form, height: val })}
              />
              <Text style={styles.unitText}>cm</Text>
            </View>
          </View>
        </View>

        {/* Gender Selector */}
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Jenis Kelamin</Text>
          <View style={styles.toggleRow}>
            <TouchableOpacity
              style={[styles.toggleBtn, form.gender === 'male' && styles.toggleBtnActive]}
              onPress={() => setForm({ ...form, gender: 'male' })}
              activeOpacity={0.8}
            >
              <Text style={[styles.toggleBtnText, form.gender === 'male' && styles.toggleBtnTextActive]}>
                Laki-laki
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleBtn, form.gender === 'female' && styles.toggleBtnActive]}
              onPress={() => setForm({ ...form, gender: 'female' })}
              activeOpacity={0.8}
            >
              <Text style={[styles.toggleBtnText, form.gender === 'female' && styles.toggleBtnTextActive]}>
                Perempuan
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Activity Level Selector */}
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Tingkat Aktivitas</Text>
          <View style={styles.activityList}>
            {[
              { key: 'sedentary', label: 'Tidak aktif (banyak duduk)' },
              { key: 'light', label: 'Ringan (1-3x olahraga/minggu)' },
              { key: 'moderate', label: 'Sedang (3-5x olahraga/minggu)' },
              { key: 'active', label: 'Aktif (6-7x olahraga/minggu)' },
              { key: 'veryActive', label: 'Sangat Aktif (pekerja fisik/atlet)' },
            ].map((a) => {
              const active = form.activityLevel === a.key;
              return (
                <TouchableOpacity
                  key={a.key}
                  style={[styles.activityOption, active && styles.activityOptionActive]}
                  onPress={() => setForm({ ...form, activityLevel: a.key })}
                  activeOpacity={0.8}
                >
                  <View style={[styles.radioDot, active && styles.radioDotActive]} />
                  <Text style={[styles.activityText, active && styles.activityTextActive]}>{a.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      {/* ── Card 3: Indeks Massa Tubuh (BMI) ── */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Indeks Massa Tubuh (BMI)</Text>
        <View style={styles.bmiDisplayRow}>
          <Text style={[styles.bmiNumber, { color: bmiCat.color }]}>{bmiVal || '—'}</Text>
          <View style={[styles.bmiBadge, { backgroundColor: `${bmiCat.color}15` }]}>
            <Text style={[styles.bmiBadgeText, { color: bmiCat.color }]}>{bmiCat.label}</Text>
          </View>
        </View>

        <View style={styles.bmiScaleTrack}>
          <View style={[styles.bmiSegment, { flex: 3.5, backgroundColor: '#2196f3' }]} />
          <View style={[styles.bmiSegment, { flex: 6.5, backgroundColor: '#2e7d32' }]} />
          <View style={[styles.bmiSegment, { flex: 5, backgroundColor: '#ff9800' }]} />
          <View style={[styles.bmiSegment, { flex: 10, backgroundColor: '#ba1a1a' }]} />
        </View>
        <View style={styles.bmiScaleLabels}>
          <Text style={styles.bmiScaleText}>15</Text>
          <Text style={styles.bmiScaleText}>18.5</Text>
          <Text style={styles.bmiScaleText}>25</Text>
          <Text style={styles.bmiScaleText}>30</Text>
          <Text style={styles.bmiScaleText}>40</Text>
        </View>
      </View>

      {/* ── Card 4: Target Kesehatan (1:1 Web) ── */}
      <View style={styles.card}>
        <View style={styles.cardTitleRow}>
          <Feather name="target" size={17} color="#0d631b" />
          <Text style={styles.cardTitle}>Target Kesehatan</Text>
        </View>

        <View style={styles.goalRow}>
          {[
            { key: 'lose', label: 'Turunkan Berat', desc: 'Defisit 400 kkal/hari', icon: 'trending-down' },
            { key: 'maintain', label: 'Pertahankan', desc: 'Kalori seimbang', icon: 'minus' },
            { key: 'gain', label: 'Naikkan Berat', desc: 'Surplus 400 kkal/hari', icon: 'trending-up' },
          ].map((g) => {
            const active = form.goal === g.key;
            return (
              <TouchableOpacity
                key={g.key}
                style={[styles.goalCard, active && styles.goalCardActive]}
                onPress={() => setForm({ ...form, goal: g.key })}
                activeOpacity={0.8}
              >
                <Feather name={g.icon as any} size={20} color={active ? '#0d631b' : '#707a6c'} />
                <Text style={[styles.goalLabel, active && styles.goalLabelActive]}>{g.label}</Text>
                <Text style={styles.goalDesc}>{g.desc}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ── Card 5: Target Kalori Harian (1:1 Web) ── */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Target Kalori Harian</Text>
        <View style={styles.calorieResultRow}>
          <Text style={styles.calorieCurrent}>{todayCalories} / </Text>
          <Text style={styles.calorieTarget}>{estimateCalories()}</Text>
          <Text style={styles.calorieUnit}> kkal / hari</Text>
        </View>
        <Text style={styles.calorieNote}>
          Dihitung otomatis berdasarkan berat, tinggi, jenis kelamin, dan target kesehatan Anda.
        </Text>
      </View>

      {/* ── Action Buttons ── */}
      <View style={styles.actionButtons}>
        <TouchableOpacity
          style={[styles.saveBtn, saving && styles.btnDisabled]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Feather name="check" size={18} color="#fff" />
              <Text style={styles.saveBtnText}>Simpan Perubahan</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.85}>
          <Feather name="log-out" size={17} color="#ba1a1a" />
          <Text style={styles.logoutBtnText}>Keluar dari Akun</Text>
        </TouchableOpacity>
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

  /* Avatar Card */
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
    color: '#707a6c',
  },

  /* Card */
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
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1c1c',
  },

  /* Fields */
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#40493d',
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 10,
    backgroundColor: '#f9f9f9',
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
    color: '#1a1c1c',
  },
  inputWithUnit: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 10,
    backgroundColor: '#f9f9f9',
    paddingHorizontal: 12,
    height: 44,
  },
  inputInner: {
    flex: 1,
    fontSize: 14,
    color: '#1a1c1c',
  },
  unitText: {
    fontSize: 13,
    color: '#707a6c',
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
  },

  /* Toggles */
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: '#eeeeee',
    borderRadius: 10,
    padding: 3,
  },
  toggleBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 8,
  },
  toggleBtnActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 2,
  },
  toggleBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#707a6c',
  },
  toggleBtnTextActive: {
    color: '#0d631b',
  },

  /* Activity List */
  activityList: {
    gap: 8,
  },
  activityOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    backgroundColor: '#f9f9f9',
    gap: 10,
  },
  activityOptionActive: {
    borderColor: '#0d631b',
    backgroundColor: 'rgba(46,125,50,0.04)',
  },
  radioDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#707a6c',
  },
  radioDotActive: {
    borderColor: '#0d631b',
    backgroundColor: '#0d631b',
  },
  activityText: {
    fontSize: 13,
    color: '#40493d',
  },
  activityTextActive: {
    color: '#0d631b',
    fontWeight: '600',
  },

  /* BMI */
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
  bmiScaleTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    marginTop: 4,
    gap: 2,
  },
  bmiSegment: {
    height: '100%',
  },
  bmiScaleLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  bmiScaleText: {
    fontSize: 10,
    color: '#707a6c',
  },

  /* Goals */
  goalRow: {
    gap: 10,
  },
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    backgroundColor: '#f9f9f9',
    gap: 12,
  },
  goalCardActive: {
    borderColor: '#0d631b',
    backgroundColor: 'rgba(46,125,50,0.05)',
  },
  goalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a1c1c',
    flex: 1,
  },
  goalLabelActive: {
    color: '#0d631b',
  },
  goalDesc: {
    fontSize: 12,
    color: '#707a6c',
  },

  /* Calorie Result */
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
    color: '#707a6c',
  },
  calorieNote: {
    fontSize: 12,
    color: '#707a6c',
    lineHeight: 16,
  },

  /* Actions */
  actionButtons: {
    gap: 12,
    marginTop: 4,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0d631b',
    borderRadius: 12,
    height: 48,
  },
  btnDisabled: {
    opacity: 0.7,
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#ba1a1a',
    borderRadius: 12,
    height: 44,
  },
  logoutBtnText: {
    color: '#ba1a1a',
    fontSize: 14,
    fontWeight: '600',
  },
});
