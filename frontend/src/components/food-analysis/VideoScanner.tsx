"use client";

import { useState, useRef, useEffect } from "react";
import styles from "@/app/dashboard/food-analysis/food-analysis.module.css";
import { apiDetectFrame, apiDetectVideo } from "@/lib/api";
import { formatFoodLabel } from "@/lib/food-labels";
import { DetectionBox, VideoReport, VideoSummaryItem, drawDetections } from "./types";

interface VideoScannerProps {
  videoSrc: string;
  videoFile: File | null;
  onCaptureFrame: (snapshotUrl: string, detections: DetectionBox[]) => void;
  onSelectDish: (det: DetectionBox) => void;
  onOpenCamera: () => void;
  onReset: () => void;
}

function summaryItemToDetection(item: VideoSummaryItem): DetectionBox {
  return {
    class_id: 0,
    raw_label: item.raw_label,
    food_name: item.food_name,
    confidence: item.max_confidence,
    bbox_normalized: [0, 0, 1, 1],
    nutrition: item.nutrition,
  };
}

export function VideoScanner({
  videoSrc,
  videoFile,
  onCaptureFrame,
  onSelectDish,
  onOpenCamera,
  onReset,
}: VideoScannerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [detections, setDetections] = useState<DetectionBox[]>([]);
  const [report, setReport] = useState<VideoReport | null>(null);
  const [selectedDishName, setSelectedDishName] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inFlightRef = useRef(false);
  const lastSentRef = useRef(0);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setIsPlaying(false);
      setCurrentTime(0);
      setDetections([]);
      setReport(null);
      setSelectedDishName(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [videoSrc]);

  // Throttled live detection (~2 FPS) while video plays so 180/min rate limit is respected
  useEffect(() => {
    if (!isPlaying) return;
    let cancelled = false;
    let animId = 0;
    const offscreen = document.createElement("canvas");
    const offCtx = offscreen.getContext("2d", { willReadFrequently: true });

    const tick = async () => {
      if (cancelled) return;
      const v = videoRef.current;
      if (v && !v.paused && !v.ended) {
        setCurrentTime(v.currentTime);
        const now = Date.now();
        if (!inFlightRef.current && v.readyState >= 2 && now - lastSentRef.current >= 500) {
          inFlightRef.current = true;
          lastSentRef.current = now;
          const targetW = 384;
          const aspect = (v.videoHeight || 360) / (v.videoWidth || 480);
          offscreen.width = targetW;
          offscreen.height = Math.round(targetW * aspect);
          offCtx?.drawImage(v, 0, 0, offscreen.width, offscreen.height);

          try {
            const { ok, data } = await apiDetectFrame({
              frame: offscreen.toDataURL("image/jpeg", 0.6),
              conf: 0.35,
              imgsz: 384,
              fast: true,
            });
            if (!cancelled && ok && data?.status === "success") {
              const dets: DetectionBox[] = data.detections || [];
              setDetections(dets);
              if (canvasRef.current && videoRef.current) {
                canvasRef.current.width = videoRef.current.videoWidth || 640;
                canvasRef.current.height = videoRef.current.videoHeight || 480;
                drawDetections(canvasRef.current, dets);
              }
            }
          } catch {
          } finally {
            inFlightRef.current = false;
          }
        }
      }
      if (!cancelled) animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
    };
  }, [isPlaying]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (isPlaying) {
      v.pause();
      setIsPlaying(false);
    } else {
      v.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const handleCapture = () => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    setIsPlaying(false);

    const c = document.createElement("canvas");
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 480;
    const ctx = c.getContext("2d");
    ctx?.drawImage(v, 0, 0, c.width, c.height);
    onCaptureFrame(c.toDataURL("image/jpeg", 0.88), [...detections]);
  };

  const scanEntireVideo = async () => {
    if (!videoFile || isScanning) return;
    videoRef.current?.pause();
    setIsPlaying(false);
    setIsScanning(true);
    setReport(null);

    try {
      const formData = new FormData();
      formData.append("video", videoFile);
      formData.append("sample_fps", "2.0");
      formData.append("conf", "0.35");

      const { ok, data } = await apiDetectVideo(formData);
      if (ok && data?.status === "success") {
        setReport(data);
        if (Array.isArray(data.summary) && data.summary.length > 0) {
          const first: VideoSummaryItem = data.summary[0];
          setSelectedDishName(first.food_name);
          onSelectDish(summaryItemToDetection(first));
        }
      } else {
        alert("Gagal memproses video: " + (data?.message || data?.error || "Format video tidak didukung."));
      }
    } catch {
      alert("Gagal menghubungi server analisis video.");
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <>
      <div className={styles.streamCard}>
        <div className={styles.streamWrapper}>
          <video
            ref={videoRef}
            src={videoSrc}
            playsInline
            className={styles.streamVideo}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
            onEnded={() => setIsPlaying(false)}
          />
          <canvas ref={canvasRef} className={styles.streamCanvas} />

          <div className={styles.cameraTopBar}>
            <div className={styles.cameraLiveBadge}>
              {isPlaying && <span className={styles.pulseDot} />}
              <span className={styles.liveText} style={!isPlaying ? { color: "#d1d5db" } : undefined}>
                {isPlaying ? "PLAYING" : "PAUSED"}
              </span>
            </div>
            <div className={styles.cameraLiveBadge}>
              <span>{detections.length} Makanan Terdeteksi</span>
            </div>
          </div>
        </div>

        <div className={styles.videoControlsBar}>
          <button onClick={togglePlay} className={styles.playToggleBtn} aria-label={isPlaying ? "Jeda video" : "Putar video"}>
            {isPlaying ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
            )}
          </button>

          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              setCurrentTime(val);
              if (videoRef.current) videoRef.current.currentTime = val;
            }}
            className={styles.videoScrubber}
            aria-label="Posisi waktu video"
          />

          <span className={styles.timeDisplay}>
            {Math.floor(currentTime)}s / {Math.floor(duration)}s
          </span>
        </div>

        <div className={styles.videoActionsRow}>
          <button onClick={handleCapture} className={styles.captureFrameBtn}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            Ambil Frame Ini
          </button>

          <button onClick={scanEntireVideo} disabled={isScanning} className={styles.scanVideoBtn}>
            {isScanning ? "Memindai Video..." : "Scan Seluruh Video"}
          </button>

          <button
            onClick={() => {
              videoRef.current?.pause();
              setIsPlaying(false);
              onOpenCamera();
            }}
            className={styles.uploadBtn}
            style={{ padding: "8px 14px", fontSize: 13 }}
          >
            Buka Kamera
          </button>

          <button
            onClick={() => {
              videoRef.current?.pause();
              setIsPlaying(false);
              onReset();
            }}
            className={styles.resetBtn}
          >
            Ganti File
          </button>
        </div>
      </div>

      {report && (
        <div className={styles.videoReportCard}>
          <div className={styles.videoReportHeader}>
            <div>
              <h3 className={styles.videoReportTitle}>Ringkasan Deteksi Video</h3>
              <span className={styles.videoMetaBadge}>
                Durasi: {report.video_info.duration_sec}s | {report.video_info.sampled_frames} frame dianalisis
              </span>
            </div>
          </div>

          <div className={styles.videoMacroGrid}>
            <div className={styles.videoMacroBox}>
              <span className={styles.videoMacroLabel}>Total Kalori</span>
              <div className={styles.videoMacroVal} style={{ color: "#2e7d32" }}>
                {report.total_nutrition.calories} kkal
              </div>
            </div>
            <div className={styles.videoMacroBox}>
              <span className={styles.videoMacroLabel}>Protein</span>
              <div className={styles.videoMacroVal}>{report.total_nutrition.protein}g</div>
            </div>
            <div className={styles.videoMacroBox}>
              <span className={styles.videoMacroLabel}>Karbohidrat</span>
              <div className={styles.videoMacroVal}>{report.total_nutrition.carbs}g</div>
            </div>
            <div className={styles.videoMacroBox}>
              <span className={styles.videoMacroLabel}>Lemak</span>
              <div className={styles.videoMacroVal}>{report.total_nutrition.fat}g</div>
            </div>
          </div>

          <div>
            <h4 className={styles.videoDishesTitle}>
              Hidangan Ditemukan ({report.summary.length})
            </h4>
            <div className={styles.videoDishesList}>
              {report.summary.map((item, i) => {
                const isSelected = selectedDishName === item.food_name;
                return (
                  <button
                    key={`${item.food_name}-${i}`}
                    type="button"
                    className={styles.videoDishItem}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      cursor: "pointer",
                      borderColor: isSelected ? "#2e7d32" : undefined,
                      background: isSelected ? "rgba(46,125,50,0.06)" : undefined,
                    }}
                    onClick={() => {
                      setSelectedDishName(item.food_name);
                      onSelectDish(summaryItemToDetection(item));
                    }}
                  >
                    <div className={styles.dishInfo}>
                      <span className={styles.dishName}>{formatFoodLabel(item.food_name)}</span>
                      <span className={styles.dishTimeline}>
                        Muncul di {item.first_seen}s - {item.last_seen}s ({item.appearances}x) | Akurasi: {Math.round(item.max_confidence)}%
                      </span>
                    </div>
                    <div className={styles.dishMacros}>
                      <div className={styles.dishCalories}>{item.nutrition.calories || 0} kkal</div>
                      <span className={styles.dishNutrients}>
                        P: {item.nutrition.protein || 0}g | C: {item.nutrition.carbs || 0}g
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
