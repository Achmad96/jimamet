"use client";

import { useFoodAnalysis } from "@/hooks/useFoodAnalysis";
import { PhotoPreviewSection } from "./PhotoPreviewSection";
import { CameraLiveStreamSection } from "./CameraLiveStreamSection";
import { VideoPlaybackSection } from "./VideoPlaybackSection";
import { VideoReportSection } from "./VideoReportSection";
import { NutritionResultCard } from "./NutritionResultCard";
import { AnalysisStatusState } from "./AnalysisStatusState";
import { ManualFoodPanel } from "./ManualFoodPanel";

export function FoodAnalysisClient() {
  const {
    camera,
    video,
    inputMode,
    switchInputMode,
    openCamera,
    pauseCamera,
    selectedCatalogFood,
    selectCatalogFood,
    portionGrams,
    basePortionGrams,
    updatePortionGrams,
    selectedImage,
    fileName,
    isAnalyzing,
    dragActive,
    setDragActive,
    result,
    saveStatus,
    fileInputRef,
    cameraCaptureInputRef,
    uploadCanvasRef,
    handleFile,
    handleDrop,
    analyzeImage,
    captureCameraSnapshot,
    captureVideoFrame,
    scanEntireVideo,
    saveToHistory,
    resetAll,
  } = useFoodAnalysis();

  const {
    state: cameraState,
    cameraVideoRef,
    cameraCanvasRef,
    toggleCameraFacing,
    setResolutionPreset,
  } = camera;

  const { state: videoState, videoElementRef, videoCanvasRef, toggleVideoPlay } = video;

  return (
    <div className="flex flex-col gap-5">
      {/* ── Input Mode Switcher (Live Camera vs Validated Manual Catalog) ── */}
      <div className="inline-flex w-full sm:w-fit rounded-lg border border-surface-high bg-surface-container p-1">
        <button
          type="button"
          onClick={() => switchInputMode("ai")}
          className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 cursor-pointer rounded-md px-4 py-2 font-headline text-xs font-semibold transition-all ${
            inputMode === "ai"
              ? "bg-surface-lowest text-primary shadow-2xs"
              : "bg-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
          Kamera Real-Time
        </button>
        <button
          type="button"
          onClick={() => switchInputMode("manual")}
          className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 cursor-pointer rounded-md px-4 py-2 font-headline text-xs font-semibold transition-all ${
            inputMode === "manual"
              ? "bg-surface-lowest text-primary shadow-2xs"
              : "bg-transparent text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          Input Manual (Katalog Gizi)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-7 items-start">
        {/* ═══════════════════════════════════════════════════
            LEFT COLUMN: REAL-TIME CAMERA OR MANUAL CATALOG
           ═══════════════════════════════════════════════════ */}
        <div className="flex flex-col gap-4">
          {inputMode === "manual" ? (
            <ManualFoodPanel
              selectedFoodId={selectedCatalogFood?.id ?? null}
              onSelectFood={selectCatalogFood}
            />
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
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
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
              />

              {/* ── 1. PHOTO PREVIEW STATE ── */}
              {!cameraState.cameraActive && selectedImage && (
                <PhotoPreviewSection
                  selectedImage={selectedImage}
                  fileName={fileName}
                  uploadCanvasRef={uploadCanvasRef}
                  isAnalyzing={isAnalyzing}
                  hasResult={Boolean(result)}
                  onAnalyze={analyzeImage}
                  onOpenCamera={openCamera}
                  onReset={() => fileInputRef.current?.click()}
                />
              )}

              {/* ── 2. REAL-TIME CAMERA PREVIEW (DEFAULT) ── */}
              {!selectedImage && !videoState.videoSrc && cameraState.cameraActive && (
                <CameraLiveStreamSection
                  cameraVideoRef={cameraVideoRef}
                  cameraCanvasRef={cameraCanvasRef}
                  facing={cameraState.cameraFacing}
                  fps={cameraState.cameraFps}
                  latency={cameraState.cameraLatency}
                  resolutionPreset={cameraState.resolutionPreset}
                  detections={cameraState.cameraDetections}
                  personDetected={cameraState.cameraPersonDetected}
                  isFlipping={cameraState.isFlipping}
                  dragActive={dragActive}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onClose={pauseCamera}
                  onToggleResolution={() => setResolutionPreset(cameraState.resolutionPreset === 480 ? 640 : 480)}
                  onCapture={captureCameraSnapshot}
                  onToggleFacing={toggleCameraFacing}
                  onOpenGallery={() => fileInputRef.current?.click()}
                />
              )}

              {/* ── 3. CAMERA LOADING / PAUSED / PERMISSION FALLBACK (WITH BOTTOM-LEFT UPLOAD) ── */}
              {!selectedImage && !videoState.videoSrc && !cameraState.cameraActive && (
                <div
                  className={`relative w-full aspect-3/4 sm:aspect-4/3 min-h-95 rounded-lg overflow-hidden border transition-colors bg-inverse-surface text-white flex flex-col items-center justify-center p-6 text-center ${
                    dragActive ? "border-primary ring-2 ring-primary/30" : "border-surface-high"
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                >
                  {cameraState.cameraLoading ? (
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-10 h-10 rounded-full border-2 border-white/25 border-t-emerald-400 animate-spin" />
                      <p className="font-headline text-sm font-semibold text-white">
                        Menyiapkan Kamera Real-Time...
                      </p>
                      <p className="text-xs text-white/70 max-w-xs">
                        Izinkan akses kamera pada browser untuk mulai mendeteksi makanan secara langsung.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 max-w-sm">
                      <div className="w-13 h-13 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white/85">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                          <circle cx="12" cy="13" r="4" />
                        </svg>
                      </div>
                      <h3 className="font-headline text-base font-bold text-white">
                        {cameraState.cameraError ? cameraState.cameraError.title : "Kamera Real-Time Dijeda"}
                      </h3>
                      <p className="text-xs leading-relaxed text-white/75">
                        {cameraState.cameraError
                          ? cameraState.cameraError.message
                          : "Aktifkan kembali kamera untuk deteksi makanan secara langsung, atau unggah foto/video lewat tombol kiri bawah."}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                        <button
                          type="button"
                          onClick={openCamera}
                          className="inline-flex items-center gap-2 py-2.5 px-4 bg-primary hover:bg-primary-container text-on-primary border-none rounded-md font-headline text-xs font-semibold cursor-pointer transition-colors"
                        >
                          Aktifkan Kamera Real-Time
                        </button>
                        {cameraState.cameraError?.showNativeCapture && (
                          <button
                            type="button"
                            onClick={() => cameraCaptureInputRef.current?.click()}
                            className="inline-flex items-center gap-2 py-2.5 px-3.5 bg-white/12 hover:bg-white/20 text-white border border-white/20 rounded-md font-headline text-xs font-semibold cursor-pointer transition-colors"
                          >
                            Kamera Perangkat
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Bottom-Left Upload Media Button always accessible in camera preview */}
                  <div className="absolute bottom-5 left-6 z-10">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-black/55 hover:bg-black/80 border border-white/25 text-white text-xs font-headline font-semibold cursor-pointer backdrop-blur-md transition-colors"
                      title="Unggah Media (Foto / Video)"
                      aria-label="Unggah Media (Foto atau Video)"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <polyline points="21 15 16 10 5 21" />
                      </svg>
                      Unggah Media
                    </button>
                  </div>
                </div>
              )}

              {/* ── 4. VIDEO PLAYBACK STATE ── */}
              {!cameraState.cameraActive && !selectedImage && videoState.videoSrc && (
                <VideoPlaybackSection
                  videoElementRef={videoElementRef}
                  videoCanvasRef={videoCanvasRef}
                  videoSrc={videoState.videoSrc}
                  isVideoPlaying={videoState.isVideoPlaying}
                  videoCurrentTime={videoState.videoCurrentTime}
                  videoDuration={videoState.videoDuration}
                  videoDetectionsCount={videoState.videoDetections.length}
                  isScanningVideo={videoState.isScanningVideo}
                  onTogglePlay={toggleVideoPlay}
                  onSeek={(val) => {
                    if (videoElementRef.current) videoElementRef.current.currentTime = val;
                  }}
                  onCaptureFrame={captureVideoFrame}
                  onScanEntireVideo={scanEntireVideo}
                  onOpenCamera={openCamera}
                  onReset={() => fileInputRef.current?.click()}
                />
              )}

              {/* ── VIDEO ANALYSIS SUMMARY REPORT ── */}
              {videoState.videoReport && <VideoReportSection videoReport={videoState.videoReport} />}
            </>
          )}
        </div>

        {/* ═══════════════════════════════════════════════════
            RIGHT COLUMN: NUTRITION RESULTS CARD
           ═══════════════════════════════════════════════════ */}
        <div>
          {!result && <AnalysisStatusState isAnalyzing={isAnalyzing} />}

          {result && (
            <NutritionResultCard
              result={result}
              portionGrams={portionGrams}
              basePortionGrams={basePortionGrams}
              onPortionChange={updatePortionGrams}
              saveStatus={saveStatus}
              onSave={saveToHistory}
              onReset={resetAll}
            />
          )}
        </div>
      </div>
    </div>
  );
}
