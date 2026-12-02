import { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors, { Fonts } from '@/constants/Colors';
import { PrimaryButton } from '@/components/PrimaryButton';
import {
  IS_DEV_MODE,
  apiLogin,
  apiLogout,
  apiRegister,
  getActiveHost,
  getApiBaseUrl,
  setActiveHost,
  HOST_CANDIDATES,
} from '@/lib/api';

export default function AuthScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [currentHost, setCurrentHost] = useState(getActiveHost());
  const [showHostModal, setShowHostModal] = useState(false);
  const [customHostInput, setCustomHostInput] = useState(getActiveHost());
  const [connectionStatus, setConnectionStatus] = useState<'checking' | 'connected' | 'disconnected'>('checking');

  const checkConnection = async (host?: string) => {
    setConnectionStatus('checking');
    const baseUrl = getApiBaseUrl();
    const targetUrl = IS_DEV_MODE && host ? `http://${host}:8000/api/health/` : baseUrl ? `${baseUrl}/health/` : '';
    if (!targetUrl) {
      setConnectionStatus('disconnected');
      return false;
    }
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(targetUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        setConnectionStatus('connected');
        return true;
      }
    } catch {}

    if (!IS_DEV_MODE || process.env.EXPO_PUBLIC_API_URL?.trim()) {
      setConnectionStatus('disconnected');
      return false;
    }

    const target = host || getActiveHost();
    // Auto-probe other candidates if primary failed
    for (const cand of HOST_CANDIDATES) {
      if (cand === target) continue;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1500);
        const res = await fetch(`http://${cand}:8000/api/health/`, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (res.ok) {
          setActiveHost(cand);
          setCurrentHost(cand);
          setConnectionStatus('connected');
          return true;
        }
      } catch {}
    }

    setConnectionStatus('disconnected');
    return false;
  };

  useEffect(() => {
    checkConnection();
  }, []);

  const [loginForm, setLoginForm] = useState({ username: '', password: '' });

  const [registerForm, setRegisterForm] = useState({
    full_name: '',
    email: '',
    username: '',
    password: '',
    confirmPassword: '',
    age: '',
    weight: '',
    height: '',
    activity_level: 'moderate',
  });

  const switchTab = (tab: 'login' | 'register') => {
    setActiveTab(tab);
    setError('');
    setSuccess('');
  };

  const handleLogin = async () => {
    if (!loginForm.username || !loginForm.password) {
      setError('Harap isi username dan password.');
      return;
    }
    setError('');
    setIsLoading(true);

    try {
      const { ok, data } = await apiLogin(loginForm);
      if (ok) {
        if (data?.role === 'ahli_gizi' || data?.role === 'nutritionist') {
          await apiLogout();
          setError('Akun Ahli Gizi hanya dapat diakses melalui Portal Web Jimamet.');
          return;
        }
        setSuccess('Login berhasil! Mengalihkan...');
        setTimeout(() => {
          router.replace('/(tabs)');
        }, 600);
      } else {
        setError(data?.error || data?.detail || 'Username atau password salah.');
      }
    } catch {
      setError(`Tidak dapat terhubung ke server (${currentHost}:8000). Pastikan HP & Laptop di jaringan Wi-Fi yang sama.`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!registerForm.full_name || !registerForm.email || !registerForm.username || !registerForm.password) {
      setError('Harap isi semua kolom wajib.');
      return;
    }
    if (registerForm.password !== registerForm.confirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    if (registerForm.password.length < 8) {
      setError('Password minimal 8 karakter.');
      return;
    }

    setError('');
    setIsLoading(true);

    try {
      const { ok, data } = await apiRegister({
        full_name: registerForm.full_name,
        email: registerForm.email,
        username: registerForm.username,
        password: registerForm.password,
        age: registerForm.age ? parseInt(registerForm.age, 10) : undefined,
        weight: registerForm.weight ? parseFloat(registerForm.weight) : undefined,
        height: registerForm.height ? parseFloat(registerForm.height) : undefined,
        activity_level: registerForm.activity_level,
      });

      if (ok) {
        setSuccess('Pendaftaran berhasil! Mengalihkan ke dashboard...');
        setTimeout(() => {
          router.replace('/(tabs)');
        }, 800);
      } else {
        setError(data?.error || 'Pendaftaran gagal. Periksa kembali data Anda.');
      }
    } catch {
      setError(`Tidak dapat terhubung ke server (${currentHost}:8000). Pastikan HP & Laptop di jaringan Wi-Fi yang sama.`);
    } finally {
      setIsLoading(false);
    }
  };

  const statusColor =
    connectionStatus === 'connected'
      ? Colors.primary
      : connectionStatus === 'disconnected'
      ? Colors.error
      : Colors.warning;

  const statusBg =
    connectionStatus === 'connected'
      ? Colors.primaryLight
      : connectionStatus === 'disconnected'
      ? Colors.errorContainer
      : Colors.warningContainer;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Clean Brand Header */}
        <View style={[styles.brandHeader, { paddingTop: Math.max(insets.top + 20, 48) }]}>
          <View style={styles.logoBadge}>
            <Feather name="activity" size={30} color={Colors.primary} />
          </View>
          <Text style={styles.brandTitle}>Jimamet</Text>
          <Text style={styles.brandSubtitle}>Platform Nutrisi & Analisis Makanan Klinis</Text>

          <TouchableOpacity
            onPress={() => {
              if (IS_DEV_MODE && connectionStatus === 'disconnected') {
                setCustomHostInput(getActiveHost());
                setShowHostModal(true);
              } else {
                checkConnection();
              }
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Status koneksi server backend"
            style={[styles.statusChip, { backgroundColor: statusBg }]}
          >
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusChipText, { color: statusColor }]}>
              {connectionStatus === 'connected'
                ? IS_DEV_MODE
                  ? `Terhubung (${currentHost}:8000)`
                  : 'Terhubung ke Server'
                : connectionStatus === 'disconnected'
                ? IS_DEV_MODE
                  ? `Backend Terputus (${currentHost}:8000) - Ketuk untuk ubah`
                  : 'Server Tidak Terjangkau - Ketuk untuk coba lagi'
                : 'Mengecek koneksi server...'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Form Body on Figma #F4F5F9 Canvas */}
        <View style={styles.formSheet}>
          <View style={styles.welcomeBlock}>
            <Text style={styles.welcomeTitle}>
              {activeTab === 'login' ? 'Selamat datang kembali' : 'Buat akun baru'}
            </Text>
            <Text style={styles.welcomeSub}>
              {activeTab === 'login'
                ? 'Masuk ke akun Jimamet untuk memantau asupan harian Anda.'
                : 'Lengkapi data dasar agar target kalori harian dihitung akurat.'}
            </Text>
          </View>

          <View style={styles.tabContainer}>
            <TouchableOpacity
              style={[styles.tabButton, activeTab === 'login' && styles.tabButtonActive]}
              onPress={() => switchTab('login')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'login' }}
              activeOpacity={0.85}
            >
              <Text style={[styles.tabText, activeTab === 'login' && styles.tabTextActive]}>
                Masuk
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabButton, activeTab === 'register' && styles.tabButtonActive]}
              onPress={() => switchTab('register')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'register' }}
              activeOpacity={0.85}
            >
              <Text style={[styles.tabText, activeTab === 'register' && styles.tabTextActive]}>
                Daftar
              </Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <Feather name="alert-circle" size={18} color={Colors.error} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {success ? (
            <View style={styles.successBox} accessibilityRole="alert">
              <Feather name="check-circle" size={18} color={Colors.primary} />
              <Text style={styles.successText}>{success}</Text>
            </View>
          ) : null}

          {activeTab === 'login' ? (
            <View style={styles.fieldsStack}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Username</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="user" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Masukkan username"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Username"
                    autoCapitalize="none"
                    value={loginForm.username}
                    onChangeText={(val) => setLoginForm({ ...loginForm, username: val })}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Password</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="lock" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Masukkan password"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Password"
                    secureTextEntry={!showPassword}
                    value={loginForm.password}
                    onChangeText={(val) => setLoginForm({ ...loginForm, password: val })}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                    style={styles.eyeButton}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    <Feather name={showPassword ? 'eye-off' : 'eye'} size={18} color={Colors.textMuted} />
                  </TouchableOpacity>
                </View>
              </View>

              <PrimaryButton
                label="Masuk ke Akun"
                onPress={handleLogin}
                loading={isLoading}
                style={styles.submitBtn}
              />

              <View style={styles.switchPrompt}>
                <Text style={styles.switchPromptText}>Belum punya akun?</Text>
                <TouchableOpacity
                  onPress={() => switchTab('register')}
                  style={styles.switchPromptBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.switchPromptLink}>Daftar</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.fieldsStack}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Nama Lengkap *</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="user" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Nama Lengkap"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Nama Lengkap"
                    value={registerForm.full_name}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, full_name: val })}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Email *</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="mail" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="nama@email.com"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Email"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={registerForm.email}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, email: val })}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Username *</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="at-sign" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Username akun"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Username"
                    autoCapitalize="none"
                    value={registerForm.username}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, username: val })}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Password * (Min. 8 Karakter)</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="lock" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Buat password"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Password"
                    secureTextEntry={!showPassword}
                    value={registerForm.password}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, password: val })}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                    style={styles.eyeButton}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    <Feather name={showPassword ? 'eye-off' : 'eye'} size={18} color={Colors.textMuted} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Konfirmasi Password *</Text>
                <View style={styles.inputWrapper}>
                  <Feather name="check" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                  <TextInput
                    style={styles.input}
                    placeholder="Ulangi password"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Konfirmasi Password"
                    secureTextEntry={!showPassword}
                    value={registerForm.confirmPassword}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, confirmPassword: val })}
                  />
                </View>
              </View>

              <View style={styles.metricsRow}>
                <View style={styles.metricCol}>
                  <Text style={styles.label}>Usia (Thn)</Text>
                  <TextInput
                    style={[styles.inputWrapper, styles.compactInput]}
                    placeholder="25"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Usia dalam tahun"
                    keyboardType="numeric"
                    value={registerForm.age}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, age: val })}
                  />
                </View>
                <View style={styles.metricCol}>
                  <Text style={styles.label}>Tinggi (cm)</Text>
                  <TextInput
                    style={[styles.inputWrapper, styles.compactInput]}
                    placeholder="170"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Tinggi badan dalam sentimeter"
                    keyboardType="numeric"
                    value={registerForm.height}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, height: val })}
                  />
                </View>
                <View style={styles.metricCol}>
                  <Text style={styles.label}>Berat (kg)</Text>
                  <TextInput
                    style={[styles.inputWrapper, styles.compactInput]}
                    placeholder="65"
                    placeholderTextColor={Colors.textMuted}
                    accessibilityLabel="Berat badan dalam kilogram"
                    keyboardType="numeric"
                    value={registerForm.weight}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, weight: val })}
                  />
                </View>
              </View>

              <PrimaryButton
                label="Daftar Akun Baru"
                onPress={handleRegister}
                loading={isLoading}
                style={styles.submitBtn}
              />

              <View style={styles.switchPrompt}>
                <Text style={styles.switchPromptText}>Sudah punya akun?</Text>
                <TouchableOpacity
                  onPress={() => switchTab('login')}
                  style={styles.switchPromptBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.switchPromptLink}>Masuk</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Server Host IP Control (dev builds only; production enforces fixed HTTPS URL) */}
          {IS_DEV_MODE && (
            <View style={styles.serverFooter}>
              <TouchableOpacity
                onPress={() => {
                  setCustomHostInput(getActiveHost());
                  setShowHostModal(true);
                }}
                style={styles.serverBtn}
                accessibilityRole="button"
                accessibilityLabel="Ubah alamat IP server backend"
              >
                <Feather name="server" size={14} color={Colors.textMuted} />
                <Text style={styles.serverBtnText}>Server: {currentHost}:8000</Text>
                <Feather name="edit-2" size={12} color={Colors.textMuted} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>

      {IS_DEV_MODE && (
        <Modal visible={showHostModal} transparent animationType="fade" onRequestClose={() => setShowHostModal(false)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Pengaturan Server Backend</Text>
              <Text style={styles.modalSubtitle}>
                Pilih atau masukkan IP laptop Anda jika berpindah Wi-Fi / Hotspot.
              </Text>

              <TextInput
                style={styles.modalInput}
                value={customHostInput}
                onChangeText={setCustomHostInput}
                placeholder="Contoh: 192.168.137.6"
                placeholderTextColor={Colors.textMuted}
                accessibilityLabel="Alamat IP server backend"
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.modalSectionLabel}>Pilihan IP Tersedia:</Text>
              <View style={styles.hostChips}>
                {HOST_CANDIDATES.map((h) => {
                  const selected = customHostInput === h;
                  return (
                    <TouchableOpacity
                      key={h}
                      onPress={() => setCustomHostInput(h)}
                      style={[styles.hostChip, selected && styles.hostChipActive]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.hostChipText, selected && styles.hostChipTextActive]}>{h}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  onPress={() => setShowHostModal(false)}
                  style={styles.modalCancelBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.modalCancelText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    if (customHostInput.trim()) {
                      const clean = customHostInput.trim();
                      setActiveHost(clean);
                      setCurrentHost(getActiveHost());
                      setError('');
                      checkConnection(clean);
                    }
                    setShowHostModal(false);
                  }}
                  style={styles.modalSaveBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.modalSaveText}>Simpan</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 36,
  },
  brandHeader: {
    backgroundColor: Colors.surfaceCard,
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 24,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  logoBadge: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  brandTitle: {
    fontSize: 24,
    fontFamily: Fonts.bold,
    color: Colors.text,
    letterSpacing: -0.3,
  },
  brandSubtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 999,
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusChipText: {
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
  formSheet: {
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  welcomeBlock: {
    marginBottom: 18,
    gap: 2,
  },
  welcomeTitle: {
    fontSize: 22,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  welcomeSub: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    lineHeight: 20,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceCard,
    borderRadius: 10,
    padding: 4,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tabButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  tabButtonActive: {
    backgroundColor: Colors.primaryLight,
  },
  tabText: {
    fontSize: 14,
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
  },
  tabTextActive: {
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  fieldsStack: {
    gap: 12,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.textSecondary,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: Colors.surfaceCard,
    paddingHorizontal: 14,
    height: 54,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  compactInput: {
    paddingHorizontal: 12,
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Colors.text,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.regular,
    color: Colors.text,
  },
  eyeButton: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricCol: {
    flex: 1,
    gap: 6,
  },
  submitBtn: {
    marginTop: 8,
  },
  switchPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    gap: 4,
  },
  switchPromptText: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  switchPromptBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  switchPromptLink: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.errorContainer,
    borderWidth: 1,
    borderColor: Colors.errorBorder,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  errorText: {
    color: Colors.error,
    fontSize: 13,
    fontFamily: Fonts.medium,
    flex: 1,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primaryLight,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  successText: {
    color: Colors.primary,
    fontSize: 13,
    fontFamily: Fonts.medium,
    flex: 1,
  },
  serverFooter: {
    marginTop: 18,
    alignItems: 'center',
  },
  serverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceCard,
    borderWidth: 1,
    borderColor: Colors.border,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    gap: 6,
  },
  serverBtnText: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17,20,17,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 14,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
    marginBottom: 14,
    lineHeight: 19,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    borderRadius: 8,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 14,
    fontFamily: Fonts.regular,
    color: Colors.text,
    marginBottom: 14,
  },
  modalSectionLabel: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  hostChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  hostChip: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  hostChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  hostChipText: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    color: Colors.text,
  },
  hostChipTextActive: {
    color: '#FFFFFF',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancelBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  modalCancelText: {
    fontSize: 14,
    fontFamily: Fonts.medium,
    color: Colors.textSecondary,
  },
  modalSaveBtn: {
    backgroundColor: Colors.primary,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  modalSaveText: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
    color: '#FFFFFF',
  },
});
