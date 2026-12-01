"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import styles from "@/app/dashboard/food-analysis/food-analysis.module.css";
import { apiDetectFrame, apiGetWsToken, getWsDetectUrl, isDetectWsSupported } from "@/lib/api";
import { formatFoodLabel } from "@/lib/food-labels";
import {
  CameraErrorInfo,
  DetectionBox,
  drawDetections,
  hasUserMediaSupport,
  requestCameraStream,
} from "./types";

interface CameraScannerProps {
  onClose: () => void;
  onPickGallery: () => void;
  onError: (info: CameraErrorInfo) => void;
  onSnapshot: (payload: {
    snapshotUrl: string;
    detections: DetectionBox[];
    isMirrored: boolean;
    personDetected: boolean;
  }) => void;
}

export function CameraScanner({
  onClose,
  onPickGallery,
  onError,
  onSnapshot,
}: CameraScannerProps) {
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [isFlipping, setIsFlipping] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [resolutionPreset, setResolutionPreset] = useState<480 | 640>(480);
  const [cameraFps, setCameraFps] = useState(0);
  const [cameraLatency, setCameraLatency] = useState(0);
  const [cameraDetections, setCameraDetections] = useState<DetectionBox[]>([]);
  const [cameraPersonDetected, setCameraPersonDetected] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionIdRef = useRef(0);
  const inFlightRef = useRef(false);
  const inFlightSinceRef = useRef(0);
  const lastHttpSentRef = useRef(0);
  const httpBackoffUntilRef = useRef(0);
  const resolutionRef = useRef<480 | 640>(480);
  const facingRef = useRef<"environment" | "user">("environment");
  const fpsHistoryRef = useRef<number[]>([]);
  const lastFrameTimeRef = useRef(0);

  useEffect(() => {
    resolutionRef.current = resolutionPreset;
    facingRef.current = cameraFacing;
  }, [resolutionPreset, cameraFacing]);

  const stopHardware = useCallback(() => {
    sessionIdRef.current += 1;
    if (typeof window !== "undefined") {
      document.body.style.overflow = "";
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const s = videoRef.current.srcObject as MediaStream;
      s.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    inFlightRef.current = false;
  }, []);

  const startStream = useCallback(
    async (facing: "environment" | "user", deviceId?: string) => {
      if (!hasUserMediaSupport()) {
        const isInsecure = typeof window !== "undefined" && window.isSecureContext === false;
        const httpsUrl = typeof window !== "undefined" ? `https://${window.location.host}${window.location.pathname}` : "";
        onError({
          title: isInsecure
            ? "Kamera Real-Time Membutuhkan Koneksi Aman (HTTPS)"
            : "Kamera Real-Time Tidak Tersedia di Browser Ini",
          message: isInsecure
            ? `Browser memblokir streaming kamera pada alamat HTTP jaringan lokal (${window.location.origin}). Jalankan mode HTTPS (start-all.bat https) lalu buka ${httpsUrl}, atau ambil foto langsung di bawah.`
            : "Browser pada perangkat ini tidak menyediakan akses streaming kamera. Anda tetap dapat memotret makanan secara langsung menggunakan tombol di bawah.",
          showNativeCapture: true,
        });
        onClose();
        return;
      }

      stopHardware();
      const mySession = sessionIdRef.current;

      if (typeof window !== "undefined" && window.innerWidth <= 768) {
        document.body.style.overflow = "hidden";
      }

      try {
        const idealW = resolutionRef.current === 640 ? 1280 : 854;
        const idealH = resolutionRef.current === 640 ? 720 : 480;
        let stream: MediaStream;

        try {
          stream = await requestCameraStream({
            video: deviceId
              ? { deviceId: { exact: deviceId }, width: { ideal: idealW }, height: { ideal: idealH } }
              : { facingMode: { ideal: facing }, width: { ideal: idealW }, height: { ideal: idealH } },
            audio: false,
          });
        } catch (err) {
          const errName = (err as { name?: string })?.name;
          if (
            errName === "NotAllowedError" ||
            errName === "PermissionDeniedError" ||
            errName === "SecurityError" ||
            errName === "InsecureContextError" ||
            errName === "MediaDevicesUnavailableError"
          ) {
            throw err;
          }
          try {
            stream = await requestCameraStream({ video: { facingMode: facing }, audio: false });
          } catch (fbErr) {
            const fbName = (fbErr as { name?: string })?.name;
            if (fbName === "NotAllowedError" || fbName === "PermissionDeniedError") throw fbErr;
            stream = await requestCameraStream({ video: true, audio: false });
          }
        }

        // Cancel cleanly if user closed/flipped/unmounted while getUserMedia was pending
        if (sessionIdRef.current !== mySession) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }

        if (navigator.mediaDevices?.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              if (sessionIdRef.current !== mySession) return;
              const videoDevs = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
              if (videoDevs.length > 0) setVideoDevices(videoDevs);
            })
            .catch(() => {});
        }

        let ws: WebSocket | null = null;
        let useFallback = !isDetectWsSupported();

        if (!useFallback) {
          try {
            const wsToken = await apiGetWsToken();
            if (sessionIdRef.current !== mySession) return;
            const candidate = new WebSocket(getWsDetectUrl(wsToken));
            ws = candidate;
            wsRef.current = candidate;

            candidate.onerror = () => {
              useFallback = true;
              inFlightRef.current = false;
            };
            candidate.onclose = () => {
              useFallback = true;
              inFlightRef.current = false;
            };
            candidate.onmessage = (event) => {
              if (sessionIdRef.current !== mySession) return;
              try {
                const res = JSON.parse(event.data);
                if (res.status === "success") {
                  const dets: DetectionBox[] = res.detections || [];
                  setCameraDetections(dets);
                  setCameraPersonDetected(Boolean(res.person_detected));
                  if (res.ts) setCameraLatency(Date.now() - res.ts);
                  if (canvasRef.current && videoRef.current) {
                    canvasRef.current.width = videoRef.current.videoWidth || 640;
                    canvasRef.current.height = videoRef.current.videoHeight || 480;
                    drawDetections(canvasRef.current, dets, null, facingRef.current === "user");
                  }
                }
              } catch {
              } finally {
                inFlightRef.current = false;
              }
            };
          } catch {
            useFallback = true;
          }
        }

        if (sessionIdRef.current !== mySession) return;

        const offscreen = document.createElement("canvas");
        const offCtx = offscreen.getContext("2d", { willReadFrequently: true });

        intervalRef.current = setInterval(async () => {
          if (sessionIdRef.current !== mySession) return;
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;

          const now = Date.now();
          if (inFlightRef.current) {
            if (now - inFlightSinceRef.current > 5000) {
              inFlightRef.current = false;
            } else {
              return;
            }
          }

          const usingWs = Boolean(ws && ws.readyState === WebSocket.OPEN && !useFallback);
          // Throttle HTTP fallback to ~2 FPS (<180/min) and respect 429 backoff
          if (!usingWs) {
            if (now < httpBackoffUntilRef.current || now - lastHttpSentRef.current < 500) {
              return;
            }
            lastHttpSentRef.current = now;
          }

          const targetW = resolutionRef.current;
          const aspect = (video.videoHeight || 360) / (video.videoWidth || 480);
          offscreen.width = targetW;
          offscreen.height = Math.round(targetW * aspect);
          offCtx?.drawImage(video, 0, 0, offscreen.width, offscreen.height);

          const frameData = offscreen.toDataURL("image/jpeg", 0.65);
          const sendTs = Date.now();

          const prev = lastFrameTimeRef.current;
          lastFrameTimeRef.current = sendTs;
          if (prev > 0 && sendTs > prev) {
            fpsHistoryRef.current.push(1000 / (sendTs - prev));
            if (fpsHistoryRef.current.length > 10) fpsHistoryRef.current.shift();
            const avg = fpsHistoryRef.current.reduce((a, b) => a + b, 0) / fpsHistoryRef.current.length;
            setCameraFps(Math.round(avg * 10) / 10);
          }

          inFlightRef.current = true;
          inFlightSinceRef.current = sendTs;

          if (usingWs && ws) {
            ws.send(JSON.stringify({ frame: frameData, ts: sendTs, conf: 0.35, imgsz: targetW, fast: true }));
          } else {
            try {
              const { ok, status, data } = await apiDetectFrame({
                frame: frameData,
                conf: 0.35,
                imgsz: targetW,
                fast: true,
              });
              if (sessionIdRef.current !== mySession) return;
              if (status === 429) {
                httpBackoffUntilRef.current = Date.now() + 2500;
                return;
              }
              if (ok && data?.status === "success") {
                const dets: DetectionBox[] = data.detections || [];
                setCameraDetections(dets);
                setCameraPersonDetected(Boolean(data.person_detected));
                setCameraLatency(Date.now() - sendTs);
                if (canvasRef.current && videoRef.current) {
                  canvasRef.current.width = videoRef.current.videoWidth || 640;
                  canvasRef.current.height = videoRef.current.videoHeight || 480;
                  drawDetections(canvasRef.current, dets, null, facingRef.current === "user");
                }
              }
            } catch {
            } finally {
              inFlightRef.current = false;
            }
          }
        }, 90);
      } catch (err: unknown) {
        if (sessionIdRef.current !== mySession) return;
        const e = err as { name?: string; message?: string };
        stopHardware();
        if (e?.name === "NotAllowedError" || e?.name === "PermissionDeniedError") {
          onError({
            title: "Izin Kamera Ditolak",
            message: "Izin akses kamera ditolak oleh browser. Aktifkan izin kamera pada pengaturan situs atau ambil foto langsung dari perangkat.",
            showNativeCapture: true,
          });
        } else if (e?.name === "NotFoundError" || e?.name === "DevicesNotFoundError") {
          onError({
            title: "Kamera Tidak Ditemukan",
            message: "Tidak ada perangkat kamera yang terdeteksi. Pastikan kamera terhubung atau unggah foto makanan dari galeri.",
            showNativeCapture: false,
          });
        } else if (e?.name === "NotReadableError" || e?.name === "TrackStartError") {
          onError({
            title: "Kamera Sedang Digunakan",
            message: "Kamera sedang dipakai oleh aplikasi atau tab lain. Tutup aplikasi lain lalu coba lagi.",
            showNativeCapture: true,
          });
        } else {
          onError({
            title: "Tidak Dapat Mengakses Kamera",
            message: e?.message || "Pastikan izin kamera telah diberikan pada pengaturan browser.",
            showNativeCapture: true,
          });
        }
        onClose();
      }
    },
    [onClose, onError, stopHardware]
  );

  useEffect(() => {
    startStream("environment");
    return () => stopHardware();
  }, [startStream, stopHardware]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopHardware();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, stopHardware]);

  const toggleFacing = async () => {
    setIsFlipping(true);
    setTimeout(() => setIsFlipping(false), 500);
    const nextFacing = cameraFacing === "environment" ? "user" : "environment";
    setCameraFacing(nextFacing);

    let nextDeviceId: string | undefined;
    if (videoDevices.length > 1) {
      const currIdx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
      const nextIdx = (currIdx + 1) % videoDevices.length;
      nextDeviceId = videoDevices[nextIdx]?.deviceId;
      if (nextDeviceId) setSelectedDeviceId(nextDeviceId);
    }
    await startStream(nextFacing, nextDeviceId);
  };

  const captureSnapshot = () => {
    const video = videoRef.current;
    if (!video) return;
    const c = document.createElement("canvas");
    c.width = video.videoWidth || 640;
    c.height = video.videoHeight || 480;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    const mirrored = cameraFacing === "user";
    if (mirrored) {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, c.width, c.height);

    const snapshotUrl = c.toDataURL("image/jpeg", 0.88);
    const detsCopy = [...cameraDetections];
    const hadPerson = cameraPersonDetected;
    stopHardware();
    onSnapshot({
      snapshotUrl,
      detections: detsCopy,
      isMirrored: mirrored,
      personDetected: hadPerson,
    });
  };

  return (
    <div className={styles.streamCard}>
      <div className={styles.streamWrapper}>
        <video
          ref={(el) => {
            videoRef.current = el;
            if (el && streamRef.current && el.srcObject !== streamRef.current) {
              el.srcObject = streamRef.current;
              el.play().catch(() => {});
            }
          }}
          playsInline
          muted
          autoPlay
          className={`${styles.streamVideo} ${cameraFacing === "user" ? styles.streamVideoMirrored : ""}`}
        />
        <canvas ref={canvasRef} className={styles.streamCanvas} />

        <div className={styles.scannerReticle}>
          <span className={`${styles.reticleCorner} ${styles.reticleTL}`} />
          <span className={`${styles.reticleCorner} ${styles.reticleTR}`} />
          <span className={`${styles.reticleCorner} ${styles.reticleBL}`} />
          <span className={`${styles.reticleCorner} ${styles.reticleBR}`} />
        </div>

        <div className={styles.cameraTopBar}>
          <button
            onClick={() => {
              stopHardware();
              onClose();
            }}
            className={styles.glassCircleBtn}
            title="Tutup Kamera (Esc)"
            aria-label="Tutup Kamera"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          <div className={styles.cameraLiveBadge}>
            <span className={styles.pulseDot} />
            <span className={styles.liveText}>LIVE</span>
            {cameraFps > 0 && <span className={styles.liveFps}>{cameraFps} FPS</span>}
            {cameraLatency > 0 && <span className={styles.liveMs}>{cameraLatency}ms</span>}
          </div>

          <button
            onClick={() => setResolutionPreset((prev) => (prev === 480 ? 640 : 480))}
            className={styles.glassPillBtn}
            title="Kualitas Deteksi: 480p / 640p"
          >
            {resolutionPreset === 640 ? "HD" : "SD"}
          </button>
        </div>

        <div className={styles.floatingBannerArea}>
          {cameraDetections.length > 0 ? (
            <button
              type="button"
              className={styles.floatingDetectionCard}
              onClick={captureSnapshot}
              title="Klik untuk analisis dan simpan nutrisi"
            >
              <div className={styles.floatingDetectionInfo}>
                <span className={styles.floatingDot} />
                <span className={styles.floatingName}>{formatFoodLabel(cameraDetections[0].food_name)}</span>
                <span className={styles.floatingConf}>{Math.round(cameraDetections[0].confidence)}%</span>
                {cameraDetections[0].nutrition?.calories ? (
                  <span className={styles.floatingCal}>{Math.round(cameraDetections[0].nutrition.calories)} kkal</span>
                ) : null}
              </div>
              <span className={styles.floatingCta}>Ambil Foto</span>
            </button>
          ) : cameraPersonDetected ? (
            <div className={styles.floatingPersonAlert}>
              <span>Wajah terdeteksi. Arahkan lensa ke makanan.</span>
            </div>
          ) : (
            <div className={styles.floatingHintPill}>
              <span>Arahkan kamera ke hidangan makanan</span>
            </div>
          )}
        </div>

        <div className={styles.cameraBottomBar}>
          <button
            onClick={() => {
              stopHardware();
              onPickGallery();
            }}
            className={styles.cameraSideBtn}
            title="Pilih dari Galeri"
            aria-label="Pilih dari Galeri"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
          </button>

          <button onClick={captureSnapshot} className={styles.shutterBtn} title="Ambil Foto & Analisis" aria-label="Ambil Foto">
            <div className={styles.shutterBtnInner} />
          </button>

          <button onClick={toggleFacing} className={styles.cameraSideBtn} title="Ganti Kamera Depan / Belakang" aria-label="Ganti Kamera">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={isFlipping ? styles.rotatingIcon : ""}>
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 21h5v-5" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
