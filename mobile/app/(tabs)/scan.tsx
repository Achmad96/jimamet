import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import { apiDetectFrame, apiCreateFoodRecord } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';

interface DetectionItem {
  food_name: string;
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  sugar?: number;
  portion?: number;
  confidence?: number;
  tags?: string[];
  recommendation?: string;
}

export default function ScanScreen() {
  const router = useRouter();
  const [isFocused, setIsFocused] = useState(true);
  const [activeTab, setActiveTab] = useState<'upload' | 'realtime'>('upload');
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const imageBase64Ref = useRef<string | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => {
        setIsFocused(false);
        setTorchOn(false);
        setCameraReady(false);
      };
    }, [])
  );
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [detection, setDetection] = useState<DetectionItem | null>(null);
  const [portionGrams, setPortionGrams] = useState(100);

  // Compress image to JPEG and generate base64 payload
  const compressImage = async (uri: string) => {
    const manipResult = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1080 } }],
      { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    return manipResult;
  };

  const processImageUpload = async (uri: string) => {
    try {
      setAnalyzing(true);
      setDetection(null);
      setSaved(false);

      const manipResult = await compressImage(uri);
      setImageUri(manipResult.uri);
      imageBase64Ref.current = manipResult.base64 || null;

      if (!manipResult.base64) {
        Alert.alert('Error', 'Gagal memproses data gambar.');
        return;
      }

      // Send via JSON base64 frame endpoint (robust across iOS/Android, avoids RN 0.88 FormDataPart bug)
      const { ok, data } = await apiDetectFrame({
        frame: manipResult.base64,
        fast: true,
        conf: 0.30,
      });

      if (ok && data) {
        const items = Array.isArray(data.detections)
          ? data.detections
          : Array.isArray(data.data)
          ? data.data
          : [];

        if (items.length === 0) {
          Alert.alert(
            'Tidak Ada Makanan Terdeteksi',
            'AI tidak menemukan makanan pada foto ini. Pastikan hidangan tampak jelas dan pencahayaan cukup.'
          );
          return;
        }

        const top = items[0];
        const nutrition = top.nutrition || {};
        const foodName = top.food_name || top.name || formatFoodLabel(top.raw_label || 'Makanan Terdeteksi');
        const grams = Math.round(nutrition.serving_size || top.portion_grams || top.portion || 100);
        setPortionGrams(grams);

        const cal = Math.round(nutrition.calories ?? top.calories ?? 165);
        const prot = Math.round(nutrition.protein ?? top.protein ?? 8);
        const carb = Math.round(nutrition.carbs ?? top.carbs ?? 15);
        const fatVal = Math.round(nutrition.fat ?? top.fat ?? 5);
        const fib = Math.round(nutrition.fiber ?? top.fiber ?? 2);
        const confVal = typeof top.confidence === 'number'
          ? (top.confidence > 1 ? Math.round(top.confidence) : Math.round(top.confidence * 100))
          : 90;

        const tags: string[] = [];
        if (prot > 10) tags.push('Tinggi Protein');
        if (fatVal < 5) tags.push('Rendah Lemak');
        if (fib > 3) tags.push('Kaya Serat');
        if (tags.length === 0) tags.push('Nutrisi Seimbang');

        setDetection({
          food_name: foodName,
          calories: cal,
          protein: prot,
          carbs: carb,
          fat: fatVal,
          fiber: fib,
          confidence: confVal,
          tags,
          recommendation:
            top.recommendation ||
            `Porsi ${grams}g ini terdeteksi dengan estimasi ${cal} kkal. Anda dapat menyesuaikan porsi di bawah jika diperlukan.`,
        });
      } else {
        Alert.alert('Gagal Mendeteksi', data?.message || data?.error || 'Tidak ada makanan terdeteksi pada gambar ini.');
      }
    } catch {
      Alert.alert('Error', 'Gagal memproses gambar ke server.');
    } finally {
      setAnalyzing(false);
    }
  };

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.9,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      await processImageUpload(result.assets[0].uri);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Izin Dibutuhkan', 'Aplikasi memerlukan izin kamera untuk mengambil foto makanan.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      quality: 0.9,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      await processImageUpload(result.assets[0].uri);
    }
  };

  const captureRealtime = async () => {
    if (!cameraRef.current || !cameraReady || capturing) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (photo?.uri) {
        setTorchOn(false);
        setCameraReady(false);
        setActiveTab('upload');
        await processImageUpload(photo.uri);
      }
    } catch {
      Alert.alert('Error', 'Gagal mengambil gambar dari kamera.');
    } finally {
      setCapturing(false);
    }
  };

  const adjustPortion = (delta: number) => {
    setPortionGrams((prev) => Math.max(10, prev + delta));
  };

  const handleSaveToJournal = async () => {
    if (!detection) return;
    setSaving(true);

    try {
      const ratio = portionGrams / 100;
      const { ok } = await apiCreateFoodRecord({
        food_name: detection.food_name,
        calories: Math.round(detection.calories * ratio),
        protein: Math.round((detection.protein || 0) * ratio),
        carbs: Math.round((detection.carbs || 0) * ratio),
        fat: Math.round((detection.fat || 0) * ratio),
        fiber: Math.round((detection.fiber || 0) * ratio),
        consumed_at: new Date().toISOString(),
        image_url: imageBase64Ref.current
          ? `data:image/jpeg;base64,${imageBase64Ref.current}`
          : undefined,
      });

      if (ok) {
        setSaved(true);
        Alert.alert('Sukses', 'Makanan berhasil dicatat ke riwayat!', [
          {
            text: 'Lihat Dashboard',
            onPress: () => router.push('/(tabs)'),
          },
          { text: 'OK' },
        ]);
      } else {
        Alert.alert('Error', 'Gagal menyimpan makanan ke jurnal.');
      }
    } catch {
      Alert.alert('Error', 'Terjadi kesalahan jaringan.');
    } finally {
      setSaving(false);
    }
  };

  const resetAll = () => {
    imageBase64Ref.current = null;
    setImageUri(null);
    setDetection(null);
    setSaved(false);
  };

  const ratio = portionGrams / 100;
  const currentCals = detection ? Math.round(detection.calories * ratio) : 0;
  const currentProt = detection ? Math.round((detection.protein || 0) * ratio) : 0;
  const currentCarbs = detection ? Math.round((detection.carbs || 0) * ratio) : 0;
  const currentFat = detection ? Math.round((detection.fat || 0) * ratio) : 0;
  const currentFiber = detection ? Math.round((detection.fiber || 0) * ratio) : 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* ── Header 1:1 with Web ── */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Input Makanan</Text>
        <Text style={styles.headerSubtitle}>Pindai atau unggah foto makanan untuk deteksi YOLOv8 & estimasi nutrisi instan.</Text>
      </View>

      {/* ── Mode Switcher Tab (1:1 Web) ── */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'upload' && styles.tabButtonActive]}
          onPress={() => {
            setTorchOn(false);
            setCameraReady(false);
            setActiveTab('upload');
          }}
          activeOpacity={0.8}
        >
          <Feather name="image" size={16} color={activeTab === 'upload' ? '#0d631b' : '#707a6c'} />
          <Text style={[styles.tabText, activeTab === 'upload' && styles.tabTextActive]}>Unggah Foto</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'realtime' && styles.tabButtonActive]}
          onPress={() => {
            if (!permission?.granted) requestPermission();
            setCameraReady(false);
            setActiveTab('realtime');
          }}
          activeOpacity={0.8}
        >
          <Feather name="camera" size={16} color={activeTab === 'realtime' ? '#0d631b' : '#707a6c'} />
          <Text style={[styles.tabText, activeTab === 'realtime' && styles.tabTextActive]}>Kamera Langsung</Text>
        </TouchableOpacity>
      </View>

      {/* ── Tab 1: Upload / Snapshot ── */}
      {activeTab === 'upload' ? (
        <View>
          {imageUri ? (
            <View style={styles.previewCard}>
              <Image source={{ uri: imageUri }} style={styles.previewImage} resizeMode="cover" />
              {analyzing && (
                <View style={styles.analyzingOverlay}>
                  <ActivityIndicator size="large" color="#ffffff" />
                  <Text style={styles.analyzingText}>Menganalisis Makanan dengan YOLOv8 AI...</Text>
                </View>
              )}
            </View>
          ) : (
            <View style={styles.uploadCard}>
              <View style={styles.uploadIconBadge}>
                <Feather name="camera" size={32} color="#0d631b" />
              </View>
              <Text style={styles.uploadTitle}>Pindai Makanan Anda</Text>
              <Text style={styles.uploadSubtitle}>
                Ambil foto hidangan Anda untuk mendeteksi jenis makanan, kalori, dan makronutrien secara otomatis.
              </Text>

              <View style={styles.buttonRow}>
                <TouchableOpacity style={styles.primaryBtn} onPress={takePhoto} activeOpacity={0.85}>
                  <Feather name="camera" size={16} color="#fff" />
                  <Text style={styles.primaryBtnText}>Buka Kamera</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.outlineBtn} onPress={pickImage} activeOpacity={0.85}>
                  <Feather name="image" size={16} color="#0d631b" />
                  <Text style={styles.outlineBtnText}>Pilih Galeri</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Buttons if image selected */}
          {imageUri && !analyzing && (
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.outlineBtn} onPress={takePhoto} activeOpacity={0.85}>
                <Feather name="camera" size={15} color="#0d631b" />
                <Text style={styles.outlineBtnText}>Foto Ulang</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBtn} onPress={pickImage} activeOpacity={0.85}>
                <Feather name="image" size={15} color="#0d631b" />
                <Text style={styles.outlineBtnText}>Ganti Galeri</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : (
        /* ── Tab 2: Live Camera Viewfinder (CameraView must have no children in expo-camera v15+) ── */
        <View style={styles.cameraSection}>
          <View style={styles.cameraContainer}>
            {!permission?.granted ? (
              <View style={styles.permissionCard}>
                <Feather name="camera-off" size={36} color="#707a6c" />
                <Text style={styles.permissionTitle}>Izin Kamera Diperlukan</Text>
                <Text style={styles.permissionSubtitle}>Izinkan akses kamera untuk memotret dan mendeteksi makanan.</Text>
                <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission} activeOpacity={0.85}>
                  <Text style={styles.primaryBtnText}>Izinkan Kamera</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.viewfinderWrapper}>
                {isFocused && (
                  <CameraView
                    ref={cameraRef}
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    enableTorch={torchOn}
                    onCameraReady={() => setCameraReady(true)}
                  />
                )}
                <View style={styles.cameraOverlay} pointerEvents="box-none">
                  <View style={styles.cameraTopBar}>
                    <View style={styles.cameraHintPill}>
                      <Text style={styles.cameraHintText}>
                        {capturing ? 'Memotret...' : 'Posisikan makanan di dalam bingkai'}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.torchBtn, torchOn && styles.torchBtnActive]}
                      onPress={() => setTorchOn((v) => !v)}
                      accessibilityRole="button"
                      accessibilityLabel={torchOn ? 'Matikan lampu kilat' : 'Nyalakan lampu kilat'}
                      activeOpacity={0.8}
                    >
                      <Feather name="zap" size={18} color={torchOn ? '#0d631b' : '#ffffff'} />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.viewfinderFrame} pointerEvents="none" />

                  <TouchableOpacity
                    style={[styles.captureCircle, (!cameraReady || capturing) && styles.btnDisabled]}
                    onPress={captureRealtime}
                    disabled={!cameraReady || capturing}
                    accessibilityRole="button"
                    accessibilityLabel="Ambil foto makanan"
                    activeOpacity={0.85}
                  >
                    <View style={styles.captureInnerCircle}>
                      {capturing && <ActivityIndicator size="small" color="#0d631b" />}
                    </View>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
          {permission?.granted && (
            <Text style={styles.cameraFooterHint}>
              Ketuk tombol putih di atas untuk memotret dan menganalisis nutrisi otomatis.
            </Text>
          )}
        </View>
      )}

      {/* ── Result Card 1:1 with Web ── */}
      {detection && !analyzing && (
        <View style={styles.resultCard}>
          {/* Result Header */}
          <View style={styles.resultHeader}>
            <View style={styles.foodTitleContainer}>
              <Text style={styles.foodTitle}>{formatFoodLabel(detection.food_name)}</Text>
              <Text style={styles.portionLabel}>{portionGrams} gram</Text>
            </View>
            <View style={styles.confidenceBadge}>
              <Feather name="check" size={13} color="#2e7d32" />
              <Text style={styles.confidenceText}>{detection.confidence}% akurat</Text>
            </View>
          </View>

          {/* Calorie Section & Tags */}
          <View style={styles.calorieSection}>
            <View style={styles.calorieBadge}>
              <Text style={styles.calorieVal}>{currentCals}</Text>
              <Text style={styles.calorieUnit}>kkal</Text>
            </View>
            <View style={styles.tagsContainer}>
              {detection.tags?.map((tag, i) => (
                <View key={i} style={styles.tagBadge}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Portion Adjuster */}
          <View style={styles.portionAdjusterCard}>
            <Text style={styles.portionAdjusterTitle}>Penyesuaian Porsi Makanan</Text>
            <View style={styles.portionControlRow}>
              <TouchableOpacity style={styles.portionStepBtn} onPress={() => adjustPortion(-10)} activeOpacity={0.8}>
                <Feather name="minus" size={16} color="#1a1c1c" />
              </TouchableOpacity>
              <Text style={styles.portionValueText}>{portionGrams} g</Text>
              <TouchableOpacity style={styles.portionStepBtn} onPress={() => adjustPortion(10)} activeOpacity={0.8}>
                <Feather name="plus" size={16} color="#1a1c1c" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Nutrients List (1:1 Web) */}
          <View style={styles.nutrientsList}>
            <Text style={styles.nutrientsTitle}>Detail Nutrisi</Text>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Protein</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentProt / 40) * 100, 100)}%`, backgroundColor: '#2e7d32' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentProt} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Karbohidrat</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentCarbs / 100) * 100, 100)}%`, backgroundColor: '#4caf50' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentCarbs} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Lemak</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentFat / 40) * 100, 100)}%`, backgroundColor: '#a5d6a7' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentFat} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Serat</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentFiber / 15) * 100, 100)}%`, backgroundColor: '#1b6d24' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentFiber} g</Text>
            </View>
          </View>

          {/* NutriCoach Recommendation */}
          <View style={styles.recoCard}>
            <Text style={styles.recoEmoji}>💡</Text>
            <View style={styles.recoContent}>
              <Text style={styles.recoTitle}>Rekomendasi NutriCoach</Text>
              <Text style={styles.recoText}>{detection.recommendation}</Text>
            </View>
          </View>

          {/* Action Buttons */}
          <View style={styles.resultActions}>
            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.btnDisabled]}
              onPress={handleSaveToJournal}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Feather name="check" size={16} color="#fff" />
                  <Text style={styles.saveBtnText}>{saved ? 'Tersimpan ✓' : 'Simpan ke Riwayat'}</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.resetBtn} onPress={resetAll} activeOpacity={0.85}>
              <Feather name="rotate-ccw" size={15} color="#707a6c" />
              <Text style={styles.resetBtnText}>Foto Ulang</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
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
    lineHeight: 20,
  },

  /* Tabs */
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: '#eeeeee',
    borderRadius: 12,
    padding: 4,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  tabButtonActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 2,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#707a6c',
  },
  tabTextActive: {
    color: '#0d631b',
  },

  /* Upload Card */
  uploadCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  uploadIconBadge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: 'rgba(46,125,50,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  uploadTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  uploadSubtitle: {
    fontSize: 13,
    color: '#40493d',
    textAlign: 'center',
    lineHeight: 18,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
    marginTop: 8,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0d631b',
    borderRadius: 12,
    height: 46,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  outlineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#0d631b',
    borderRadius: 12,
    height: 46,
  },
  outlineBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0d631b',
  },

  /* Preview */
  previewCard: {
    borderRadius: 16,
    overflow: 'hidden',
    height: 240,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: '#e8e8e8',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  analyzingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  analyzingText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },

  /* Camera */
  cameraSection: {
    gap: 10,
  },
  cameraContainer: {
    height: 430,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  permissionCard: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: 24,
    gap: 12,
  },
  permissionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  permissionSubtitle: {
    fontSize: 13,
    color: '#707a6c',
    textAlign: 'center',
  },
  viewfinderWrapper: {
    flex: 1,
    position: 'relative',
  },
  cameraOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  cameraTopBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cameraHintPill: {
    backgroundColor: 'rgba(0,0,0,0.58)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  cameraHintText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  torchBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  torchBtnActive: {
    backgroundColor: '#ffffff',
  },
  viewfinderFrame: {
    width: '82%',
    height: '58%',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
    borderRadius: 18,
  },
  captureCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(255,255,255,0.32)',
    borderWidth: 2,
    borderColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  captureInnerCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraFooterHint: {
    fontSize: 12,
    color: '#707a6c',
    textAlign: 'center',
  },

  /* Result Card (1:1 Web) */
  resultCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 20,
    gap: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  foodTitleContainer: {
    gap: 2,
    flex: 1,
  },
  foodTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1a1c1c',
  },
  portionLabel: {
    fontSize: 13,
    color: '#707a6c',
  },
  confidenceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#e8f5e9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  confidenceText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2e7d32',
  },

  /* Calorie & Tags */
  calorieSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f3f3',
  },
  calorieBadge: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  calorieVal: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1a1c1c',
  },
  calorieUnit: {
    fontSize: 14,
    color: '#707a6c',
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  tagBadge: {
    backgroundColor: '#f3f3f3',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#40493d',
  },

  /* Portion Adjuster */
  portionAdjusterCard: {
    backgroundColor: '#f9f9f9',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  portionAdjusterTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#40493d',
  },
  portionControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  portionStepBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    justifyContent: 'center',
    alignItems: 'center',
  },
  portionValueText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },

  /* Nutrients List */
  nutrientsList: {
    gap: 10,
  },
  nutrientsTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  nutrientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  nutrientName: {
    width: 85,
    fontSize: 13,
    color: '#40493d',
  },
  nutrientTrack: {
    flex: 1,
    height: 6,
    backgroundColor: '#eeeeee',
    borderRadius: 9999,
    overflow: 'hidden',
  },
  nutrientFill: {
    height: '100%',
    borderRadius: 9999,
  },
  nutrientVal: {
    width: 50,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '600',
    color: '#1a1c1c',
  },

  /* Recommendation */
  recoCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#e8f5e9',
    borderRadius: 12,
    padding: 14,
    alignItems: 'flex-start',
  },
  recoEmoji: {
    fontSize: 20,
  },
  recoContent: {
    flex: 1,
    gap: 2,
  },
  recoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2e7d32',
  },
  recoText: {
    fontSize: 12,
    color: '#2e7d32',
    lineHeight: 18,
  },

  /* Action Buttons */
  resultActions: {
    gap: 10,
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
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 12,
    height: 42,
  },
  resetBtnText: {
    color: '#707a6c',
    fontSize: 14,
    fontWeight: '600',
  },
});
