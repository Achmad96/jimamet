"use client";

import { useFoodAnalysis } from "@/hooks/useFoodAnalysis";
import { CameraErrorBanner } from "./CameraErrorBanner";
import { PhotoPreviewSection } from "./PhotoPreviewSection";
import { MediaDropzoneSection } from "./MediaDropzoneSection";
import { CameraLiveStreamSection } from "./CameraLiveStreamSection";
import { VideoPlaybackSection } from "./VideoPlaybackSection";
import { VideoReportSection } from "./VideoReportSection";
import { NutritionResultCard } from "./NutritionResultCard";
import { AnalysisStatusState } from "./AnalysisStatusState";
import { ManualFoodPanel } from "./ManualFoodPanel";

const PORTION_PRESETS = [50, 100, 150, 200, 250];

export function FoodAnalysisClient() {
  const {
    camera,
    video,
    inputMode,
    switchInputMode,
    selectedCatalogFood,
    manualGrams,
    selectCatalogFood,
    updateManualGrams,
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

  const { state: cameraState, cameraVideoRef, cameraCanvasRef, startCamera, stopCameraStream, toggleCameraFacing, setResolutionPreset, setCameraError } = camera;

  const { state: videoState, videoElementRef, videoCanvasRef, toggleVideoPlay } = video;

  return (
    <div className="flex flex-col gap-5">
      {/* ── Input Mode Switcher (AI Scan vs Validated Manual Catalog) ── */}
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
          Scan AI (Foto / Kamera / Video)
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
            LEFT COLUMN: AI MEDIA INPUT OR MANUAL CATALOG
           ═══════════════════════════════════════════════════ */}
        <div className="flex flex-col gap-4">
          {inputMode === "manual" ? (
            <>
              <ManualFoodPanel
                selectedFoodId={selectedCatalogFood?.id ?? null}
                onSelectFood={selectCatalogFood}
              />

              {selectedCatalogFood && (
                <div className="flex flex-col gap-3 rounded-xl border border-primary/25 bg-surface-lowest p-5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="manual-portion-grams" className="font-headline text-sm font-bold text-on-surface">
                      Sesuaikan Berat Porsi (gram)
                    </label>
                    <span className="font-mono text-xs font-semibold text-primary">
                      Standar: {selectedCatalogFood.serving_grams || 100}g
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      id="manual-portion-grams"
                      type="number"
                      min={10}
                      max={2000}
                      step={5}
                      value={manualGrams}
                      onChange={(e) => updateManualGrams(Number(e.target.value))}
                      className="w-28 rounded-md border border-surface-high bg-surface-low px-3 py-2 font-mono text-sm font-semibold text-on-surface outline-none focus:border-primary focus:bg-surface-lowest"
                    />
                    <span className="text-xs text-on-surface-variant">gram</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PORTION_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateManualGrams(preset)}
                        className={`cursor-pointer rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                          manualGrams === preset
                            ? "bg-primary text-on-primary"
                            : "border border-surface-high bg-surface-low text-on-surface-variant hover:bg-surface-high hover:text-on-surface"
                        }`}
                      >
                        {preset}g
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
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

              {/* ── Camera / Secure Context Notice Banner ── */}
              {cameraState.cameraError && !cameraState.cameraActive && (
                <CameraErrorBanner
                  cameraError={cameraState.cameraError}
                  cameraCaptureInputRef={cameraCaptureInputRef}
                  onClose={() => setCameraError(null)}
                />
              )}

              {/* ── 1. PHOTO PREVIEW STATE ── */}
              {!cameraState.cameraActive && selectedImage && (
                <PhotoPreviewSection
                  selectedImage={selectedImage}
                  fileName={fileName}
                  uploadCanvasRef={uploadCanvasRef}
                  isAnalyzing={isAnalyzing}
                  hasResult={Boolean(result)}
                  onAnalyze={analyzeImage}
                  onOpenCamera={() => startCamera()}
                  onReset={resetAll}
                />
              )}

              {/* ── 2. DEFAULT UNIFIED DROPZONE & ACTIONS ── */}
              {!cameraState.cameraActive && !selectedImage && !videoState.videoSrc && (
                <MediaDropzoneSection
                  dragActive={dragActive}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onPickFile={() => fileInputRef.current?.click()}
                  onOpenCamera={() => startCamera()}
                />
              )}

              {/* ── 3. REAL-TIME CAMERA ── */}
              {cameraState.cameraActive && (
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
                  onClose={stopCameraStream}
                  onToggleResolution={() => setResolutionPreset(cameraState.resolutionPreset === 480 ? 640 : 480)}
                  onCapture={captureCameraSnapshot}
                  onToggleFacing={toggleCameraFacing}
                  onOpenGallery={() => {
                    stopCameraStream();
                    fileInputRef.current?.click();
                  }}
                />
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
                  onOpenCamera={() => startCamera()}
                  onReset={resetAll}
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
