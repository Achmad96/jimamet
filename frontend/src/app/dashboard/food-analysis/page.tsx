"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import styles from "./food-analysis.module.css";
import { type CatalogFoodItem, apiDetectFood, apiDetectFrame } from "@/lib/api";
import { CameraScanner } from "@/components/food-analysis/CameraScanner";
import { VideoScanner } from "@/components/food-analysis/VideoScanner";
import { ManualFoodPanel } from "@/components/food-analysis/ManualFoodPanel";
import { NutritionResultCard } from "@/components/food-analysis/NutritionResultCard";
import {
  AnalysisResult,
  CameraErrorInfo,
  DetectionBox,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  buildAnalysisResult,
  buildManualAnalysisResult,
  drawDetections,
} from "@/components/food-analysis/types";

function sortByConfidence(items: DetectionBox[]): DetectionBox[] {
  return [...items].sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
}

export default function FoodAnalysisPage() {
  const [inputMode, setInputMode] = useState<"upload" | "camera" | "manual">("upload");
  const [dragActive, setDragActive] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detections, setDetections] = useState<DetectionBox[]>([]);
  const [activeDetIndex, setActiveDetIndex] = useState(0);
  const [previewMirrored, setPreviewMirrored] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [detectionNotice, setDetectionNotice] = useState<string | null>(null);

  const [manualFood, setManualFood] = useState<CatalogFoodItem | null>(null);
  const [manualPortionGrams, setManualPortionGrams] = useState<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<CameraErrorInfo | null>(null);

  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraCaptureInputRef = useRef<HTMLInputElement>(null);
  const previewImgRef = useRef<HTMLImageElement>(null);
  const uploadCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoUrlRef = useRef<string | null>(null);

  const revokeVideoUrl = useCallback(() => {
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
  }, []);

  useEffect(() => revokeVideoUrl, [revokeVideoUrl]);

  const redrawUploadCanvas = useCallback(() => {
    const canvas = uploadCanvasRef.current;
    if (!canvas) return;
    const img = previewImgRef.current;
    const targetW = img?.naturalWidth || 640;
    const targetH = img?.naturalHeight || 480;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const activeDet = detections[activeDetIndex];
    drawDetections(canvas, detections, activeDet?.food_name ?? null, previewMirrored);
  }, [detections, activeDetIndex, previewMirrored]);

  useEffect(() => {
    if (!selectedImage || cameraActive) return;
    redrawUploadCanvas();
  }, [selectedImage, cameraActive, redrawUploadCanvas]);

  const resetAll = useCallback(() => {
    revokeVideoUrl();
    setCameraActive(false);
    setCameraError(null);
    setDetectionNotice(null);
    setSelectedImage(null);
    setSelectedFile(null);
    setFileName("");
    setVideoSrc(null);
    setVideoFile(null);
    setDetections([]);
    setActiveDetIndex(0);
    setPreviewMirrored(false);
    setManualFood(null);
    setManualPortionGrams(null);
    setResult(null);
  }, [revokeVideoUrl]);

  const handleImageFile = useCallback(
    (file: File) => {
      if (file.size > MAX_IMAGE_BYTES) {
        alert("Ukuran foto melebihi batas maksimal 10MB. Kompres atau pilih foto lain.");
        return;
      }
      revokeVideoUrl();
      setInputMode("upload");
      setCameraActive(false);
      setCameraError(null);
      setDetectionNotice(null);
      setManualFood(null);
      setManualPortionGrams(null);
      setVideoSrc(null);
      setVideoFile(null);
      setFileName(file.name);
      setSelectedFile(file);
      setDetections([]);
      setActiveDetIndex(0);
      setPreviewMirrored(false);
      setResult(null);

      const reader = new FileReader();
      reader.onload = (e) => {
        setSelectedImage((e.target?.result as string) || null);
      };
      reader.readAsDataURL(file);
    },
    [revokeVideoUrl]
  );

  const handleVideoFile = useCallback(
    (file: File) => {
      if (file.size > MAX_VIDEO_BYTES) {
        alert("Ukuran video melebihi batas maksimal 25MB. Pilih video yang lebih pendek.");
        return;
      }
      revokeVideoUrl();
      const url = URL.createObjectURL(file);
      videoUrlRef.current = url;
      setInputMode("upload");
      setCameraActive(false);
      setCameraError(null);
      setDetectionNotice(null);
      setManualFood(null);
      setManualPortionGrams(null);
      setSelectedImage(null);
      setSelectedFile(null);
      setFileName(file.name);
      setVideoFile(file);
      setVideoSrc(url);
      setDetections([]);
      setActiveDetIndex(0);
      setPreviewMirrored(false);
      setResult(null);
    },
    [revokeVideoUrl]
  );

  const handleSelectedFile = useCallback(
    (file: File) => {
      if (file.type.startsWith("video/")) {
        handleVideoFile(file);
      } else if (file.type.startsWith("image/")) {
        handleImageFile(file);
      } else {
        alert("Format file tidak didukung. Gunakan foto (JPG, PNG, WEBP) atau video (MP4, WEBM).");
      }
    },
    [handleImageFile, handleVideoFile]
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleSelectedFile(file);
  };

  const applyDetections = useCallback((items: DetectionBox[], mirrored: boolean) => {
    const sorted = sortByConfidence(items);
    setDetections(sorted);
    setActiveDetIndex(0);
    setPreviewMirrored(mirrored);
    setResult(sorted.length > 0 ? buildAnalysisResult(sorted[0]) : null);
  }, []);

  const analyzeImage = async () => {
    if (!selectedFile && !selectedImage) return;
    setIsAnalyzing(true);
    setResult(null);
    try {
      const response = selectedFile
        ? await (() => {
            const formData = new FormData();
            formData.append("image", selectedFile);
            formData.append("conf", "0.35");
            return apiDetectFood(formData, false);
          })()
        : await apiDetectFrame({
            frame: selectedImage as string,
            conf: 0.35,
            fast: false,
          });

      const { ok, data } = response;
      const items: DetectionBox[] = Array.isArray(data?.detections)
        ? data.detections
        : Array.isArray(data?.data)
        ? data.data
        : [];
      if (ok && data?.status === "success" && items.length > 0) {
        setDetectionNotice(null);
        applyDetections(items, false);
      } else if (data?.person_detected) {
        setDetections([]);
        setDetectionNotice("Terdeteksi wajah atau tubuh manusia, bukan hidangan makanan. Coba foto ulang atau cari nama makanan secara manual.");
      } else {
        setDetections([]);
        setDetectionNotice(
          data?.message || data?.error || "Makanan tidak terdeteksi oleh kamera AI. Gunakan fitur Cari Manual untuk memilih dari katalog gizi tervalidasi."
        );
      }
    } catch {
      alert("Gagal terhubung ke server AI. Pastikan koneksi dan layanan backend aktif.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleOpenCamera = useCallback(() => {
    setCameraError(null);
    setDetectionNotice(null);
    setManualFood(null);
    setManualPortionGrams(null);
    setInputMode("camera");
    setCameraActive(true);
  }, []);

  const handleSwitchMode = (mode: "upload" | "camera" | "manual") => {
    setDetectionNotice(null);
    if (mode === "camera") {
      handleOpenCamera();
      return;
    }
    setCameraActive(false);
    setInputMode(mode);
    if (mode === "manual") {
      setSelectedImage(null);
      setSelectedFile(null);
      revokeVideoUrl();
      setVideoSrc(null);
      setVideoFile(null);
      setDetections([]);
      if (!manualFood) setResult(null);
    }
  };

  const handleSelectManualFood = useCallback((item: CatalogFoodItem) => {
    const baseGrams = Math.max(10, Math.round(item.serving_grams || 100));
    setManualFood(item);
    setManualPortionGrams(baseGrams);
    setDetections([]);
    setSelectedImage(null);
    setResult(buildManualAnalysisResult(item, baseGrams));
  }, []);

  const handleAdjustManualPortion = useCallback(
    (nextGrams: number) => {
      if (!manualFood) return;
      setManualPortionGrams(nextGrams);
      setResult(buildManualAnalysisResult(manualFood, nextGrams));
    },
    [manualFood]
  );

  const handleCameraSnapshot = useCallback(
    (payload: {
      snapshotUrl: string;
      detections: DetectionBox[];
      isMirrored: boolean;
      personDetected: boolean;
    }) => {
      revokeVideoUrl();
      setInputMode("upload");
      setCameraActive(false);
      setVideoSrc(null);
      setVideoFile(null);
      setSelectedImage(payload.snapshotUrl);
      setSelectedFile(null);
      setFileName("Snapshot Kamera");

      if (payload.detections.length > 0) {
        setDetectionNotice(null);
        applyDetections(payload.detections, payload.isMirrored);
      } else {
        setDetections([]);
        setActiveDetIndex(0);
        setPreviewMirrored(false);
        setResult(null);
        setDetectionNotice(
          payload.personDetected
            ? "Terdeteksi wajah atau tubuh manusia. Arahkan lensa ke makanan atau gunakan Cari Manual."
            : "Makanan belum terdeteksi dari snapshot kamera. Klik Analisis Nutrisi atau gunakan Cari Manual."
        );
      }
    },
    [applyDetections, revokeVideoUrl]
  );

  const handleVideoCapture = useCallback(
    (snapshotUrl: string, frameDetections: DetectionBox[]) => {
      revokeVideoUrl();
      setVideoSrc(null);
      setVideoFile(null);
      setSelectedImage(snapshotUrl);
      setSelectedFile(null);
      setFileName("Frame Video");
      if (frameDetections.length > 0) {
        applyDetections(frameDetections, false);
      } else {
        setDetections([]);
        setActiveDetIndex(0);
        setPreviewMirrored(false);
        setResult(null);
      }
    },
    [applyDetections, revokeVideoUrl]
  );

  const handleSelectDetection = useCallback(
    (index: number) => {
      const target = detections[index];
      if (!target) return;
      setActiveDetIndex(index);
      setResult(buildAnalysisResult(target));
    },
    [detections]
  );

  const handleSelectVideoDish = useCallback((det: DetectionBox) => {
    setDetections([det]);
    setActiveDetIndex(0);
    setResult(buildAnalysisResult(det));
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Input Makanan</h1>
          <p className={styles.subtitle}>
            Pindai kamera langsung, unggah foto/video, atau cari manual dari katalog gizi tervalidasi.
          </p>
        </div>
      </div>

      <div className={styles.content}>
        <div className={styles.uploadSection}>
          <div className={styles.modeTabs} role="tablist" aria-label="Metode input makanan">
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "camera"}
              className={`${styles.modeTab} ${inputMode === "camera" ? styles.modeTabActive : ""}`}
              onClick={() => handleSwitchMode("camera")}
            >
              Kamera Langsung
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "upload"}
              className={`${styles.modeTab} ${inputMode === "upload" ? styles.modeTabActive : ""}`}
              onClick={() => handleSwitchMode("upload")}
            >
              Unggah Foto / Video
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "manual"}
              className={`${styles.modeTab} ${inputMode === "manual" ? styles.modeTabActive : ""}`}
              onClick={() => handleSwitchMode("manual")}
            >
              Cari Manual
            </button>
          </div>

          {detectionNotice && inputMode !== "manual" && (
            <div className={styles.cameraErrorBanner} role="alert">
              <div className={styles.warningIcon}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </div>
              <div className={styles.cameraErrorBody}>
                <h4>Makanan Tidak Terdeteksi</h4>
                <p>{detectionNotice}</p>
                <div className={styles.cameraErrorActions}>
                  <button
                    type="button"
                    className={styles.nativeCaptureBtn}
                    onClick={() => handleSwitchMode("manual")}
                  >
                    Cari Manual Makanan
                  </button>
                  <button
                    type="button"
                    className={styles.dismissBannerBtn}
                    onClick={() => setDetectionNotice(null)}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleSelectedFile(f);
              e.target.value = "";
            }}
          />
          <input
            ref={cameraCaptureInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImageFile(f);
              e.target.value = "";
            }}
          />

          {cameraError && !cameraActive && (
            <div className={styles.cameraErrorBanner} role="alert">
              <div className={styles.warningIcon}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
              <div className={styles.cameraErrorBody}>
                <h4>{cameraError.title}</h4>
                <p>{cameraError.message}</p>
                <div className={styles.cameraErrorActions}>
                  {cameraError.showNativeCapture && (
                    <button
                      type="button"
                      className={styles.nativeCaptureBtn}
                      onClick={() => cameraCaptureInputRef.current?.click()}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                      Ambil Foto dengan Kamera Perangkat
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.dismissBannerBtn}
                    onClick={() => setCameraError(null)}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          )}

          {!cameraActive && selectedImage && (
            <div className={styles.previewCard}>
              <div className={styles.previewImageWrapper}>
                <img
                  ref={previewImgRef}
                  src={selectedImage}
                  alt="Pratinjau foto makanan"
                  className={styles.previewImage}
                  onLoad={redrawUploadCanvas}
                />
                <canvas ref={uploadCanvasRef} className={styles.streamCanvas} />
                {isAnalyzing && (
                  <div className={styles.scanOverlay}>
                    <div className={styles.scanLine} />
                    <span className={styles.scanText}>Menganalisis YOLOv8...</span>
                  </div>
                )}
              </div>
              <div className={styles.previewInfo}>
                <span className={styles.previewName}>{fileName || "Foto Makanan"}</span>
                <div className={styles.previewActions}>
                  {(!result || result.nutritionUnavailable) && !isAnalyzing && (
                    <button onClick={analyzeImage} className={styles.analyzeBtn}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                      </svg>
                      Analisis Nutrisi
                    </button>
                  )}
                  <button
                    onClick={handleOpenCamera}
                    className={styles.cameraBtn}
                    style={{ padding: "8px 14px", fontSize: 13 }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                      <circle cx="12" cy="13" r="4" />
                    </svg>
                    Buka Kamera
                  </button>
                  <button onClick={resetAll} className={styles.resetBtn}>
                    Ganti File
                  </button>
                </div>
              </div>
            </div>
          )}

          {inputMode === "manual" ? (
            <ManualFoodPanel
              selectedFoodId={manualFood?.id ?? null}
              onSelectFood={handleSelectManualFood}
            />
          ) : (
            <>
              {!cameraActive && !selectedImage && !videoSrc && (
                <>
                  <div
                    className={`${styles.dropZone} ${dragActive ? styles.dropZoneActive : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div className={styles.dropIcon}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="17 8 12 3 7 8" />
                        <line x1="12" y1="3" x2="12" y2="15" />
                      </svg>
                    </div>
                    <h3>Pilih atau Ambil Foto / Video Makanan</h3>
                    <p>Seret file ke sini, gunakan kamera langsung, atau tab Cari Manual</p>
                    <span className={styles.dropFormats}>
                      Foto (JPG, PNG, WEBP) maks 10MB atau Video (MP4, WEBM) maks 25MB
                    </span>
                  </div>

                  <div className={styles.uploadButtons}>
                    <button className={styles.cameraBtn} onClick={handleOpenCamera}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                      Buka Kamera Real-Time
                    </button>
                    <button className={styles.uploadBtn} onClick={() => fileInputRef.current?.click()}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <polyline points="21 15 16 10 5 21" />
                      </svg>
                      Pilih dari Galeri
                    </button>
                  </div>
                </>
              )}

              {cameraActive && (
                <CameraScanner
                  onClose={() => {
                    setCameraActive(false);
                    setInputMode("upload");
                  }}
                  onPickGallery={() => {
                    setCameraActive(false);
                    setInputMode("upload");
                    fileInputRef.current?.click();
                  }}
                  onError={setCameraError}
                  onSnapshot={handleCameraSnapshot}
                />
              )}

              {!cameraActive && !selectedImage && videoSrc && (
                <VideoScanner
                  videoSrc={videoSrc}
                  videoFile={videoFile}
                  onCaptureFrame={handleVideoCapture}
                  onSelectDish={handleSelectVideoDish}
                  onOpenCamera={handleOpenCamera}
                  onReset={resetAll}
                />
              )}
            </>
          )}
        </div>

        <div className={styles.resultSection}>
          <NutritionResultCard
            result={result}
            detections={detections}
            activeIndex={activeDetIndex}
            isAnalyzing={isAnalyzing}
            selectedImage={selectedImage}
            inputMode={inputMode}
            portionGrams={manualFood ? manualPortionGrams : null}
            onAdjustPortion={manualFood ? handleAdjustManualPortion : undefined}
            onSelectDetection={handleSelectDetection}
            onReset={resetAll}
          />
        </div>
      </div>
    </div>
  );
}
