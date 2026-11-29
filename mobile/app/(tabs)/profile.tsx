import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { apiGetProfile, apiUpdateProfile, apiDashboardSummary, apiLogout, registerCacheReset } from '@/lib/api';
import {
  type ProfileForm,
  EMPTY_FORM,
  ACTIVITY_OPTIONS,
  GOAL_OPTIONS,
  profileResponseToForm,
  validateProfileForm,
  computeBmi,
  computeEstimatedCalories,
} from '@/components/profile/profileUtils';
import { AvatarCard, BmiCard, CalorieTargetCard } from '@/components/profile/ProfileSummaryCards';

let cachedProfileForm: ProfileForm | null = null;
let cachedProfileCalories = 0;
registerCacheReset(() => {
  cachedProfileForm = null;
  cachedProfileCalories = 0;
});

export default function ProfileScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(!cachedProfileForm);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(!!cachedProfileForm);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [todayCalories, setTodayCalories] = useState(cachedProfileCalories);
  const [form, setForm] = useState<ProfileForm>(cachedProfileForm || EMPTY_FORM);

  const isDirtyRef = useRef(false);
  const reqIdRef = useRef(0);

  const fetchProfile = useCallback(async (forceReload = false) => {
    const reqId = ++reqIdRef.current;
    if (forceReload && !cachedProfileForm) {
      setLoading(true);
    }
    try {
      const [profRes, sumRes] = await Promise.all([
        apiGetProfile(),
        apiDashboardSummary(),
      ]);

      if (reqId !== reqIdRef.current) return;

      if (profRes.ok && profRes.data) {
        const loadedForm = profileResponseToForm(profRes.data);
        cachedProfileForm = loadedForm;
        setProfileLoaded(true);
        setLoadError(null);
        if (!isDirtyRef.current || forceReload) {
          setForm(loadedForm);
          if (forceReload) isDirtyRef.current = false;
        }
      } else {
        setLoadError(profRes.data?.error || 'Gagal memuat data profil. Periksa koneksi Anda.');
        if (!cachedProfileForm) setProfileLoaded(false);
      }

      if (sumRes.ok && sumRes.data) {
        const cal = Number(sumRes.data.total_calories) || 0;
        setTodayCalories(cal);
        cachedProfileCalories = cal;
      }
    } catch {
      if (reqId !== reqIdRef.current) return;
      setLoadError('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
      if (!cachedProfileForm) setProfileLoaded(false);
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchProfile(false);
      return () => {
        reqIdRef.current += 1;
      };
    }, [fetchProfile])
  );

  const updateField = (field: keyof ProfileForm, value: string) => {
    isDirtyRef.current = true;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    if (!profileLoaded || saving) return;

    const validation = validateProfileForm(form);
    if ('error' in validation) {
      Alert.alert('Validasi', validation.error);
      return;
    }

    setSaving(true);
    try {
      const { ok, data } = await apiUpdateProfile(validation.payload);

      if (ok) {
        const syncedForm =
          data?.data && typeof data.data === 'object'
            ? profileResponseToForm(data.data, form)
            : profileResponseToForm(validation.payload, form);
        setForm(syncedForm);
        cachedProfileForm = syncedForm;
        isDirtyRef.current = false;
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

  const handleLogout = () => {
    if (loggingOut) return;
    Alert.alert('Konfirmasi Logout', 'Apakah Anda yakin ingin keluar dari akun?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Keluar',
        style: 'destructive',
        onPress: async () => {
          if (loggingOut) return;
          setLoggingOut(true);
          try {
            await apiLogout();
            router.replace('/(auth)/login');
          } catch {
            Alert.alert('Error', 'Gagal keluar dari akun. Silakan coba lagi.');
            setLoggingOut(false);
          }
        },
      },
    ]);
  };

  const bmi = computeBmi(form.weight, form.height);
  const estimatedCal = computeEstimatedCalories(form);

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0d631b" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Kelola Profil</Text>
          <Text style={styles.headerSubtitle}>Atur informasi pribadi dan target kesehatan Anda.</Text>
        </View>

        {loadError && (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorBannerText}>{loadError}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => fetchProfile(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang profil"
            >
              <Text style={styles.retryBtnText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        )}

        <AvatarCard fullName={form.fullName} username={form.username} />

        {/* Card 1: Informasi Pribadi */}
        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Feather name="user" size={17} color="#0d631b" />
            <Text style={styles.cardTitle}>Informasi Pribadi</Text>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Nama Lengkap</Text>
            <TextInput
              style={styles.fieldInput}
              accessibilityLabel="Nama Lengkap"
              maxLength={120}
              value={form.fullName}
              onChangeText={(val) => updateField('fullName', val)}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Email</Text>
            <TextInput
              style={[styles.fieldInput, styles.fieldInputDisabled]}
              accessibilityLabel="Email"
              value={form.email}
              editable={false}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Username</Text>
            <TextInput
              style={[styles.fieldInput, styles.fieldInputDisabled]}
              accessibilityLabel="Username"
              value={form.username}
              editable={false}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Usia</Text>
            <View style={styles.inputWithUnit}>
              <TextInput
                style={styles.inputInner}
                accessibilityLabel="Usia dalam tahun"
                keyboardType="number-pad"
                value={form.age}
                onChangeText={(val) => updateField('age', val)}
              />
              <Text style={styles.unitText}>tahun</Text>
            </View>
          </View>
        </View>

        {/* Card 2: Metrik Tubuh */}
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
                  accessibilityLabel="Berat badan dalam kilogram"
                  keyboardType="decimal-pad"
                  value={form.weight}
                  onChangeText={(val) => updateField('weight', val)}
                />
                <Text style={styles.unitText}>kg</Text>
              </View>
            </View>

            <View style={[styles.field, { flex: 1, marginLeft: 8 }]}>
              <Text style={styles.fieldLabel}>Tinggi Badan</Text>
              <View style={styles.inputWithUnit}>
                <TextInput
                  style={styles.inputInner}
                  accessibilityLabel="Tinggi badan dalam sentimeter"
                  keyboardType="decimal-pad"
                  value={form.height}
                  onChangeText={(val) => updateField('height', val)}
                />
                <Text style={styles.unitText}>cm</Text>
              </View>
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Jenis Kelamin</Text>
            <View style={styles.toggleRow} accessibilityRole="radiogroup">
              <TouchableOpacity
                style={[styles.toggleBtn, form.gender === 'male' && styles.toggleBtnActive]}
                onPress={() => updateField('gender', 'male')}
                activeOpacity={0.8}
                accessibilityRole="radio"
                accessibilityState={{ selected: form.gender === 'male' }}
              >
                <Text style={[styles.toggleBtnText, form.gender === 'male' && styles.toggleBtnTextActive]}>
                  Laki-laki
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.toggleBtn, form.gender === 'female' && styles.toggleBtnActive]}
                onPress={() => updateField('gender', 'female')}
                activeOpacity={0.8}
                accessibilityRole="radio"
                accessibilityState={{ selected: form.gender === 'female' }}
              >
                <Text style={[styles.toggleBtnText, form.gender === 'female' && styles.toggleBtnTextActive]}>
                  Perempuan
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Tingkat Aktivitas</Text>
            <View style={styles.activityList} accessibilityRole="radiogroup">
              {ACTIVITY_OPTIONS.map((opt) => {
                const active = form.activityLevel === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.activityOption, active && styles.activityOptionActive]}
                    onPress={() => updateField('activityLevel', opt.key)}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                  >
                    <View style={[styles.radioDot, active && styles.radioDotActive]} />
                    <Text style={[styles.activityText, active && styles.activityTextActive]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <BmiCard bmi={bmi} />

        {/* Card 4: Target Kesehatan */}
        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Feather name="target" size={17} color="#0d631b" />
            <Text style={styles.cardTitle}>Target Kesehatan</Text>
          </View>

          <View style={styles.goalRow} accessibilityRole="radiogroup">
            {GOAL_OPTIONS.map((g) => {
              const active = form.goal === g.key;
              return (
                <TouchableOpacity
                  key={g.key}
                  style={[styles.goalCard, active && styles.goalCardActive]}
                  onPress={() => updateField('goal', g.key)}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Feather name={g.icon} size={20} color={active ? '#0d631b' : '#525b50'} />
                  <Text style={[styles.goalLabel, active && styles.goalLabelActive]}>{g.label}</Text>
                  <Text style={styles.goalDesc}>{g.desc}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <CalorieTargetCard todayCalories={todayCalories} estimatedCal={estimatedCal} />

        {/* Action Buttons */}
        <View style={styles.actionButtons}>
          <TouchableOpacity
            style={[styles.saveBtn, (saving || !profileLoaded) && styles.btnDisabled]}
            onPress={handleSave}
            disabled={saving || !profileLoaded}
            activeOpacity={0.85}
            accessibilityRole="button"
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

          <TouchableOpacity
            style={[styles.logoutBtn, loggingOut && styles.btnDisabled]}
            onPress={handleLogout}
            disabled={loggingOut}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            {loggingOut ? (
              <ActivityIndicator color="#ba1a1a" />
            ) : (
              <>
                <Feather name="log-out" size={17} color="#ba1a1a" />
                <Text style={styles.logoutBtnText}>Keluar dari Akun</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
    gap: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: '#991b1b',
  },
  retryBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#991b1b',
    backgroundColor: '#ffffff',
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991b1b',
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
  fieldInputDisabled: {
    backgroundColor: '#f1f3f1',
    color: '#525b50',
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
    color: '#525b50',
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
  },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: '#eeeeee',
    borderRadius: 10,
    padding: 3,
  },
  toggleBtn: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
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
    color: '#525b50',
  },
  toggleBtnTextActive: {
    color: '#0d631b',
  },
  activityList: {
    gap: 8,
  },
  activityOption: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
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
    borderColor: '#525b50',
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
  goalRow: {
    gap: 10,
  },
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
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
    color: '#525b50',
  },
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
    opacity: 0.6,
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
