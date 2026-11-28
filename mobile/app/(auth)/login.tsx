import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import { apiLogin, apiLogout, apiRegister, getActiveHost, getApiBaseUrl, setActiveHost, HOST_CANDIDATES } from '@/lib/api';

export default function AuthScreen() {
  const router = useRouter();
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
    const targetUrl = host ? `http://${host}:8000/api/health/` : `${getApiBaseUrl()}/health/`;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(targetUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        setConnectionStatus('connected');
        return true;
      }
    } catch {}

    if (process.env.EXPO_PUBLIC_API_URL?.trim()) {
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

  // Login form state
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });

  // Register form state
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
        age: registerForm.age ? parseInt(registerForm.age) : undefined,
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
        {/* Header / Brand */}
        <View style={styles.brandContainer}>
          <View style={styles.logoBadge}>
            <Feather name="activity" size={32} color={Colors.primary} />
          </View>
          <Text style={styles.brandTitle}>Jimamet</Text>
          <Text style={styles.brandSubtitle}>Platform Nutrisi & Analisis Makanan Klinis</Text>
        </View>

        {/* Tab Switcher */}
        <View style={styles.tabContainer}>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'login' && styles.tabButtonActive]}
            onPress={() => {
              setActiveTab('login');
              setError('');
              setSuccess('');
            }}
          >
            <Text style={[styles.tabText, activeTab === 'login' && styles.tabTextActive]}>
              Masuk
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'register' && styles.tabButtonActive]}
            onPress={() => {
              setActiveTab('register');
              setError('');
              setSuccess('');
            }}
          >
            <Text style={[styles.tabText, activeTab === 'register' && styles.tabTextActive]}>
              Daftar
            </Text>
          </TouchableOpacity>
        </View>

        {/* Messages */}
        {error ? (
          <View style={styles.errorBox}>
            <Feather name="alert-circle" size={18} color={Colors.error} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {success ? (
          <View style={styles.successBox}>
            <Feather name="check-circle" size={18} color={Colors.success} />
            <Text style={styles.successText}>{success}</Text>
          </View>
        ) : null}

        {/* Connection Status Badge */}
        <TouchableOpacity
          onPress={() => {
            if (connectionStatus === 'disconnected') {
              setShowHostModal(true);
            } else {
              checkConnection();
            }
          }}
          activeOpacity={0.8}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: 20,
            alignSelf: 'center',
            backgroundColor:
              connectionStatus === 'connected'
                ? 'rgba(46, 125, 50, 0.08)'
                : connectionStatus === 'disconnected'
                ? 'rgba(211, 47, 47, 0.08)'
                : 'rgba(0,0,0,0.04)',
          }}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              marginRight: 6,
              backgroundColor:
                connectionStatus === 'connected'
                  ? '#2e7d32'
                  : connectionStatus === 'disconnected'
                  ? '#d32f2f'
                  : '#f57c00',
            }}
          />
          <Text
            style={{
              fontSize: 12,
              fontWeight: '500',
              color:
                connectionStatus === 'connected'
                  ? '#2e7d32'
                  : connectionStatus === 'disconnected'
                  ? '#d32f2f'
                  : '#f57c00',
            }}
          >
            {connectionStatus === 'connected'
              ? `Terhubung (${currentHost}:8000)`
              : connectionStatus === 'disconnected'
              ? `Backend Terputus (${currentHost}:8000) - Tap untuk ubah`
              : 'Mengecek koneksi ke laptop...'}
          </Text>
        </TouchableOpacity>

        {/* Card Form */}
        <View style={styles.card}>
          {activeTab === 'login' ? (
            <View>
              <Text style={styles.label}>Username</Text>
              <View style={styles.inputWrapper}>
                <Feather name="user" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Masukkan username"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="none"
                  value={loginForm.username}
                  onChangeText={(val) => setLoginForm({ ...loginForm, username: val })}
                />
              </View>

              <Text style={styles.label}>Password</Text>
              <View style={styles.inputWrapper}>
                <Feather name="lock" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Masukkan password"
                  placeholderTextColor={Colors.textMuted}
                  secureTextEntry={!showPassword}
                  value={loginForm.password}
                  onChangeText={(val) => setLoginForm({ ...loginForm, password: val })}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeButton}
                >
                  <Feather name={showPassword ? 'eye-off' : 'eye'} size={18} color={Colors.textMuted} />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.primaryButton, isLoading && styles.buttonDisabled]}
                onPress={handleLogin}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Masuk ke Akun</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              <Text style={styles.label}>Nama Lengkap *</Text>
              <View style={styles.inputWrapper}>
                <Feather name="user" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Nama Lengkap"
                  placeholderTextColor={Colors.textMuted}
                  value={registerForm.full_name}
                  onChangeText={(val) => setRegisterForm({ ...registerForm, full_name: val })}
                />
              </View>

              <Text style={styles.label}>Email *</Text>
              <View style={styles.inputWrapper}>
                <Feather name="mail" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="nama@email.com"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={registerForm.email}
                  onChangeText={(val) => setRegisterForm({ ...registerForm, email: val })}
                />
              </View>

              <Text style={styles.label}>Username *</Text>
              <View style={styles.inputWrapper}>
                <Feather name="at-sign" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Username akun"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="none"
                  value={registerForm.username}
                  onChangeText={(val) => setRegisterForm({ ...registerForm, username: val })}
                />
              </View>

              <Text style={styles.label}>Password * (Min. 8 Karakter)</Text>
              <View style={styles.inputWrapper}>
                <Feather name="lock" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Buat password"
                  placeholderTextColor={Colors.textMuted}
                  secureTextEntry={!showPassword}
                  value={registerForm.password}
                  onChangeText={(val) => setRegisterForm({ ...registerForm, password: val })}
                />
              </View>

              <Text style={styles.label}>Konfirmasi Password *</Text>
              <View style={styles.inputWrapper}>
                <Feather name="check" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="Ulangi password"
                  placeholderTextColor={Colors.textMuted}
                  secureTextEntry={!showPassword}
                  value={registerForm.confirmPassword}
                  onChangeText={(val) => setRegisterForm({ ...registerForm, confirmPassword: val })}
                />
              </View>

              <View style={styles.row}>
                <View style={[styles.col, { marginRight: 8 }]}>
                  <Text style={styles.label}>Usia (Tahun)</Text>
                  <TextInput
                    style={[styles.inputWrapper, { paddingHorizontal: 12 }]}
                    placeholder="25"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="numeric"
                    value={registerForm.age}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, age: val })}
                  />
                </View>
                <View style={[styles.col, { marginHorizontal: 4 }]}>
                  <Text style={styles.label}>Tinggi (cm)</Text>
                  <TextInput
                    style={[styles.inputWrapper, { paddingHorizontal: 12 }]}
                    placeholder="170"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="numeric"
                    value={registerForm.height}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, height: val })}
                  />
                </View>
                <View style={[styles.col, { marginLeft: 8 }]}>
                  <Text style={styles.label}>Berat (kg)</Text>
                  <TextInput
                    style={[styles.inputWrapper, { paddingHorizontal: 12 }]}
                    placeholder="65"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="numeric"
                    value={registerForm.weight}
                    onChangeText={(val) => setRegisterForm({ ...registerForm, weight: val })}
                  />
                </View>
              </View>

              <TouchableOpacity
                style={[styles.primaryButton, isLoading && styles.buttonDisabled]}
                onPress={handleRegister}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Daftar Akun Baru</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
          {/* Server Host IP Indicator */}
          <View style={{ marginTop: 20, alignItems: 'center' }}>
            <TouchableOpacity
              onPress={() => {
                setCustomHostInput(getActiveHost());
                setShowHostModal(true);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: 'rgba(0,0,0,0.04)',
                paddingVertical: 6,
                paddingHorizontal: 12,
                borderRadius: 20,
              }}
            >
              <Feather name="server" size={13} color={Colors.textMuted} style={{ marginRight: 6 }} />
              <Text style={{ fontSize: 12, color: Colors.textMuted }}>
                Server: {currentHost}:8000
              </Text>
              <Feather name="edit-2" size={11} color={Colors.textMuted} style={{ marginLeft: 6 }} />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      <Modal visible={showHostModal} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 20 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 6, color: Colors.text }}>
              Pengaturan Server Backend
            </Text>
            <Text style={{ fontSize: 13, color: Colors.textSecondary, marginBottom: 16 }}>
              Pilih atau masukkan IP laptop Anda jika berpindah Wi-Fi / Hotspot.
            </Text>

            <TextInput
              style={{
                borderWidth: 1,
                borderColor: Colors.border,
                borderRadius: 10,
                padding: 12,
                fontSize: 15,
                marginBottom: 14,
              }}
              value={customHostInput}
              onChangeText={setCustomHostInput}
              placeholder="Contoh: 192.168.137.6"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={{ fontSize: 12, color: Colors.textMuted, marginBottom: 8, fontWeight: '600' }}>
              Pilihan IP Tersedia:
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 18 }}>
              {HOST_CANDIDATES.map((h) => (
                <TouchableOpacity
                  key={h}
                  onPress={() => setCustomHostInput(h)}
                  style={{
                    backgroundColor: customHostInput === h ? Colors.primary : Colors.surfaceContainer,
                    paddingVertical: 5,
                    paddingHorizontal: 10,
                    borderRadius: 6,
                  }}
                >
                  <Text style={{ fontSize: 12, color: customHostInput === h ? '#fff' : Colors.text }}>
                    {h}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setShowHostModal(false)}
                style={{ paddingVertical: 10, paddingHorizontal: 16 }}
              >
                <Text style={{ color: Colors.textSecondary, fontWeight: '600' }}>Batal</Text>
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
                style={{
                  backgroundColor: Colors.primary,
                  paddingVertical: 10,
                  paddingHorizontal: 18,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
  },
  scrollContent: {
    padding: 24,
    paddingTop: 60,
    paddingBottom: 40,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoBadge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: Colors.onPrimaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.text,
    letterSpacing: -0.5,
  },
  brandSubtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceContainer,
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabButtonActive: {
    backgroundColor: Colors.surfaceCard,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  tabTextActive: {
    color: Colors.primary,
  },
  card: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 6,
    marginTop: 10,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    paddingHorizontal: 12,
    height: 48,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: Colors.text,
  },
  eyeButton: {
    padding: 4,
  },
  row: {
    flexDirection: 'row',
    marginTop: 8,
  },
  col: {
    flex: 1,
  },
  primaryButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.errorContainer,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  errorText: {
    color: Colors.error,
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e8f5e9',
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  successText: {
    color: Colors.success,
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
});

