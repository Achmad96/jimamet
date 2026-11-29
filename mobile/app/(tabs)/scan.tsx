import { useState, useRef, useCallback } from 'react';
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
import { apiDetectFrame, apiCreateFoodRecord } from '@/lib/api';
import { formatFoodLabel } from '@/lib/food-labels';

interface RawDetection {
  food_name?: string;
  name?: string;
  raw_label?: string;
  confidence?: number;
  portion_grams?: number;
  portion?: number;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  sugar?: number;
  recommendation?: string;
  nutrition?: {
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
    fiber?: number;
    sugar?: number;
    serving_size?: number;
    source?: string;
  };
}

interface DetectionItem {
  food_name: string;
  basePortionGrams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  confidence: number;
  nutritionUnavailable: boolean;
  tags: string[];
  recommendation: string;
}

const MIN_PORTION_GRAMS = 10;
const MAX_PORTION_GRAMS = 2000;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalizeDetection(raw: RawDetection): DetectionItem {
  const nutrition = raw.nutrition || {};
  const foodName =
    raw.food_name ||
    raw.name ||
    formatFoodLabel(raw.raw_label || 'Makanan Terdeteksi');

  const rawGrams = Number(nutrition.serving_size ?? raw.portion_grams ?? raw.portion ?? 100);
  const basePortionGrams =
    Number.isFinite(rawGrams) && rawGrams > 0
      ? Math.min(MAX_PORTION_GRAMS, Math.max(MIN_PORTION_GRAMS, Math.round(rawGrams)))
      : 100;

  const isUnavailable =
    nutrition.source === 'unavailable' ||
    nutrition.source === 'unmatched' ||
    (nutrition.calories == null && raw.calories == null);

  const safeNum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  const cal = isUnavailable ? 0 : Math.round(safeNum(nutrition.calories ?? raw.calories));
  const prot = isUnavailable ? 0 : round1(safeNum(nutrition.protein ?? raw.protein));
  const carb = isUnavailable ? 0 : round1(safeNum(nutrition.carbs ?? raw.carbs));
  const fatVal = isUnavailable ? 0 : round1(safeNum(nutrition.fat ?? raw.fat));
  const fib = isUnavailable ? 0 : round1(safeNum(nutrition.fiber ?? raw.fiber));
  const sug = isUnavailable ? 0 : round1(safeNum(nutrition.sugar ?? raw.sugar));

  const confVal =
    typeof raw.confidence === 'number'
      ? raw.confidence > 1
        ? Math.round(raw.confidence)
        : Math.round(raw.confidence * 100)
      : 0;

  const tags: string[] = [];
  if (isUnavailable) {
    tags.push('Data Tidak Tersedia');
  } else {
    if (nutrition.source === 'csv') tags.push('Dataset Gizi');
    else tags.push('Estimasi AI');
    if (prot > 10) tags.push('Tinggi Protein');
    if (fatVal < 5) tags.push('Rendah Lemak');
    if (fib > 3) tags.push('Kaya Serat');
  }

  const recommendation = isUnavailable
    ? 'Data gizi untuk hidangan ini belum tersedia. Coba ambil foto ulang dengan pencahayaan lebih jelas.'
    : raw.recommendation ||
      `Porsi standar ${basePortionGrams}g terdeteksi sekitar ${cal} kkal. Sesuaikan gram porsi di bawah bila berbeda.`;

  return {
    food_name: foodName,
    basePortionGrams,
    calories: cal,
    protein: prot,
    carbs: carb,
    fat: fatVal,
    fiber: fib,
    sugar: sug,
    confidence: confVal,
    nutritionUnavailable: isUnavailable,
    tags,
    recommendation,
  };
}

export default function ScanScreen() {
  const router = useRouter();
  const [isFocused, setIsFocused] = useState(true);
  const [activeTab, setActiveTab] = useState<'upload' | 'realtime'>('upload');
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const imageBase64Ref = useRef<string | null>(null);
  const requestIdRef = useRef(0);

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
  const [detections, setDetections] = useState<DetectionItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [portionGrams, setPortionGrams] = useState(100);

  const detection = detections[activeIndex] ?? null;

  const compressImage = async (uri: string) => {
    return ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1080 } }],
      { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
  };

  const processImageUpload = async (uri: string) => {
    const reqId = ++requestIdRef.current;
    try {
      setAnalyzing(true);
      setDetections([]);
      setActiveIndex(0);
      setSaved(false);

      const manipResult = await compressImage(uri);
      if (requestIdRef.current !== reqId) return;

      setImageUri(manipResult.uri);
      imageBase64Ref.current = manipResult.base64 || null;

      if (!manipResult.base64) {
        Alert.alert('Error', 'Gagal memproses data gambar.');
        return;
      }

      // Use full mode (fast: false) so AI portion & non-CSV nutrition estimation run on static captures
      const { ok, data } = await apiDetectFrame({
        frame: manipResult.base64,
        fast: false,
        conf: 0.30,
      });
      if (requestIdRef.current !== reqId) return;

      if (ok && data) {
        const items: RawDetection[] = Array.isArray(data.detections)
          ? data.detections
          : Array.isArray(data.data)
          ? data.data
          : [];

        if (items.length === 0) {
          Alert.alert(
            data.person_detected ? 'Bukan Makanan' : 'Tidak Ada Makanan Terdeteksi',
            data.person_detected
              ? 'Terdeteksi wajah atau tubuh manusia. Arahkan kamera ke hidangan makanan.'
              : 'AI tidak menemukan makanan pada foto ini. Pastikan hidangan tampak jelas dan pencahayaan cukup.'
          );
          return;
        }

        const sorted = [...items].sort(
          (a, b) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0)
        );
        const normalized = sorted.map(normalizeDetection);
        setDetections(normalized);
        setActiveIndex(0);
        setPortionGrams(normalized[0].basePortionGrams);
      } else {
        Alert.alert(
          'Gagal Mendeteksi',
          data?.message || data?.error || 'Tidak ada makanan terdeteksi pada gambar ini.'
        );
      }
    } catch {
      if (requestIdRef.current === reqId) {
        Alert.alert('Error', 'Gagal memproses gambar ke server.');
      }
    } finally {
      if (requestIdRef.current === reqId) {
        setAnalyzing(false);
      }
    }
  };

  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.9,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        await processImageUpload(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Error', 'Gagal membuka galeri perangkat.');
    }
  };

  const takePhoto = async () => {
    try {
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
    } catch {
      Alert.alert('Error', 'Gagal membuka kamera perangkat.');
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
    setPortionGrams((prev) =>
      Math.min(MAX_PORTION_GRAMS, Math.max(MIN_PORTION_GRAMS, prev + delta))
    );
  };

  const selectDetection = (idx: number) => {
    const target = detections[idx];
    if (!target) return;
    setActiveIndex(idx);
    setPortionGrams(target.basePortionGrams);
    setSaved(false);
  };

  const ratio = detection ? portionGrams / Math.max(1, detection.basePortionGrams) : 1;
  const currentCals = detection ? Math.round(detection.calories * ratio) : 0;
  const currentProt = detection ? round1(detection.protein * ratio) : 0;
  const currentCarbs = detection ? round1(detection.carbs * ratio) : 0;
  const currentFat = detection ? round1(detection.fat * ratio) : 0;
  const currentFiber = detection ? round1(detection.fiber * ratio) : 0;
  const currentSugar = detection ? round1(detection.sugar * ratio) : 0;

  const handleSaveToJournal = async () => {
    if (!detection || saving || saved || detection.nutritionUnavailable) return;
    setSaving(true);

    try {
      const { ok, data } = await apiCreateFoodRecord({
        food_name: formatFoodLabel(detection.food_name),
        calories: currentCals,
        protein: currentProt,
        carbs: currentCarbs,
        fat: currentFat,
        fiber: currentFiber,
        sugar: currentSugar,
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
        Alert.alert('Error', data?.error || 'Gagal menyimpan makanan ke jurnal.');
      }
    } catch {
      Alert.alert('Error', 'Terjadi kesalahan jaringan.');
    } finally {
      setSaving(false);
    }
  };

  const resetAll = () => {
    requestIdRef.current += 1;
    imageBase64Ref.current = null;
    setImageUri(null);
    setDetections([]);
    setActiveIndex(0);
    setPortionGrams(100);
    setAnalyzing(false);
    setSaved(false);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Input Makanan</Text>
        <Text style={styles.headerSubtitle}>
          Pindai atau unggah foto makanan untuk deteksi YOLOv8 dan estimasi nutrisi instan.
        </Text>
      </View>

      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'upload' && styles.tabButtonActive]}
          onPress={() => {
            setTorchOn(false);
            setCameraReady(false);
            setActiveTab('upload');
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'upload' }}
          activeOpacity={0.8}
        >
          <Feather name="image" size={16} color={activeTab === 'upload' ? '#0d631b' : '#525b50'} />
          <Text style={[styles.tabText, activeTab === 'upload' && styles.tabTextActive]}>Unggah Foto</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'realtime' && styles.tabButtonActive]}
          onPress={() => {
            if (!permission?.granted) requestPermission();
            setCameraReady(false);
            setActiveTab('realtime');
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'realtime' }}
          activeOpacity={0.8}
        >
          <Feather name="camera" size={16} color={activeTab === 'realtime' ? '#0d631b' : '#525b50'} />
          <Text style={[styles.tabText, activeTab === 'realtime' && styles.tabTextActive]}>Kamera Langsung</Text>
        </TouchableOpacity>
      </View>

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
        <View style={styles.cameraSection}>
          <View style={styles.cameraContainer}>
            {!permission?.granted ? (
              <View style={styles.permissionCard}>
                <Feather name="camera-off" size={36} color="#525b50" />
                <Text style={styles.permissionTitle}>Izin Kamera Diperlukan</Text>
                <Text style={styles.permissionSubtitle}>
                  Izinkan akses kamera untuk memotret dan mendeteksi makanan.
                </Text>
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

      {detection && !analyzing && (
        <View style={styles.resultCard}>
          {detections.length > 1 && (
            <View style={styles.dishChipsRow}>
              {detections.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <TouchableOpacity
                    key={`${item.food_name}-${idx}`}
                    style={[styles.dishChip, isSelected && styles.dishChipActive]}
                    onPress={() => selectDetection(idx)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.dishChipText, isSelected && styles.dishChipTextActive]}>
                      {formatFoodLabel(item.food_name)} ({item.confidence}%)
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <View style={styles.resultHeader}>
            <View style={styles.foodTitleContainer}>
              <Text style={styles.foodTitle}>{formatFoodLabel(detection.food_name)}</Text>
              <Text style={styles.portionLabel}>
                {portionGrams} gram (standar {detection.basePortionGrams}g)
              </Text>
            </View>
            <View style={styles.confidenceBadge}>
              <Feather name="check" size={13} color="#2e7d32" />
              <Text style={styles.confidenceText}>{detection.confidence}% akurat</Text>
            </View>
          </View>

          <View style={styles.calorieSection}>
            <View style={styles.calorieBadge}>
              <Text style={styles.calorieVal}>{currentCals}</Text>
              <Text style={styles.calorieUnit}>kkal</Text>
            </View>
            <View style={styles.tagsContainer}>
              {detection.tags.map((tag, i) => (
                <View
                  key={`${tag}-${i}`}
                  style={[styles.tagBadge, detection.nutritionUnavailable && styles.tagBadgeWarn]}
                >
                  <Text
                    style={[styles.tagText, detection.nutritionUnavailable && styles.tagTextWarn]}
                  >
                    {tag}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {detection.nutritionUnavailable && (
            <View style={styles.warningCard}>
              <Feather name="alert-triangle" size={18} color="#c2410c" />
              <View style={styles.warningContent}>
                <Text style={styles.warningTitle}>Data Nutrisi Tidak Tersedia</Text>
                <Text style={styles.warningText}>
                  Estimasi gizi tidak dapat diambil saat ini. Ambil foto ulang untuk mencoba kembali.
                </Text>
              </View>
            </View>
          )}

          {!detection.nutritionUnavailable && (
            <View style={styles.portionAdjusterCard}>
              <Text style={styles.portionAdjusterTitle}>Penyesuaian Porsi Makanan</Text>
              <View style={styles.portionControlRow}>
                <TouchableOpacity
                  style={styles.portionStepBtn}
                  onPress={() => adjustPortion(-10)}
                  accessibilityRole="button"
                  accessibilityLabel="Kurangi porsi 10 gram"
                  activeOpacity={0.8}
                >
                  <Feather name="minus" size={18} color="#1a1c1c" />
                </TouchableOpacity>
                <Text style={styles.portionValueText}>{portionGrams} g</Text>
                <TouchableOpacity
                  style={styles.portionStepBtn}
                  onPress={() => adjustPortion(10)}
                  accessibilityRole="button"
                  accessibilityLabel="Tambah porsi 10 gram"
                  activeOpacity={0.8}
                >
                  <Feather name="plus" size={18} color="#1a1c1c" />
                </TouchableOpacity>
              </View>
            </View>
          )}

          <View style={styles.nutrientsList}>
            <Text style={styles.nutrientsTitle}>Detail Nutrisi</Text>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Protein</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentProt / 50) * 100, 100)}%`, backgroundColor: '#2e7d32' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentProt} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Karbohidrat</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentCarbs / 300) * 100, 100)}%`, backgroundColor: '#ef6c00' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentCarbs} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Lemak</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentFat / 65) * 100, 100)}%`, backgroundColor: '#c62828' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentFat} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Serat</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentFiber / 25) * 100, 100)}%`, backgroundColor: '#6a1b9a' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentFiber} g</Text>
            </View>

            <View style={styles.nutrientRow}>
              <Text style={styles.nutrientName}>Gula</Text>
              <View style={styles.nutrientTrack}>
                <View style={[styles.nutrientFill, { width: `${Math.min((currentSugar / 50) * 100, 100)}%`, backgroundColor: '#ad1457' }]} />
              </View>
              <Text style={styles.nutrientVal}>{currentSugar} g</Text>
            </View>
          </View>

          <View style={styles.recoCard}>
            <Feather name="info" size={18} color="#2e7d32" style={styles.recoIcon} />
            <View style={styles.recoContent}>
              <Text style={styles.recoTitle}>Rekomendasi NutriCoach</Text>
              <Text style={styles.recoText}>{detection.recommendation}</Text>
            </View>
          </View>

          <View style={styles.resultActions}>
            <TouchableOpacity
              style={[
                styles.saveBtn,
                (saving || saved || detection.nutritionUnavailable) && styles.btnDisabled,
              ]}
              onPress={handleSaveToJournal}
              disabled={saving || saved || detection.nutritionUnavailable}
              accessibilityRole="button"
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Feather name="check" size={16} color="#fff" />
                  <Text style={styles.saveBtnText}>
                    {saved ? 'Tersimpan' : 'Simpan ke Riwayat'}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.resetBtn}
              onPress={resetAll}
              accessibilityRole="button"
              activeOpacity={0.85}
            >
              <Feather name="rotate-ccw" size={15} color="#525b50" />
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
    paddingVertical: 11,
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
    color: '#525b50',
  },
  tabTextActive: {
    color: '#0d631b',
  },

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
    color: '#525b50',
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
    color: '#525b50',
    textAlign: 'center',
  },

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
  dishChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dishChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#d9ddd8',
    backgroundColor: '#f6f8f5',
  },
  dishChipActive: {
    borderColor: '#0d631b',
    backgroundColor: '#e8f5e9',
  },
  dishChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#40493d',
  },
  dishChipTextActive: {
    color: '#0d631b',
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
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
    color: '#525b50',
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
    color: '#525b50',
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
  tagBadgeWarn: {
    backgroundColor: '#fff7ed',
  },
  tagText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#40493d',
  },
  tagTextWarn: {
    color: '#c2410c',
    fontWeight: '600',
  },

  warningCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 12,
    padding: 12,
    alignItems: 'flex-start',
  },
  warningContent: {
    flex: 1,
    gap: 2,
  },
  warningTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#c2410c',
  },
  warningText: {
    fontSize: 12,
    color: '#7c2d12',
    lineHeight: 17,
  },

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
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d9ddd8',
    justifyContent: 'center',
    alignItems: 'center',
  },
  portionValueText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },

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
    width: 54,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '600',
    color: '#1a1c1c',
  },

  recoCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#e8f5e9',
    borderRadius: 12,
    padding: 14,
    alignItems: 'flex-start',
  },
  recoIcon: {
    marginTop: 2,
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
    opacity: 0.55,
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
    borderColor: '#d9ddd8',
    borderRadius: 12,
    height: 44,
  },
  resetBtnText: {
    color: '#525b50',
    fontSize: 14,
    fontWeight: '600',
  },
});
