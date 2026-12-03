import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Grid3X3,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';

interface SquareCameraModalProps {
  itemCode: string;
  itemTitle: string;
  onCaptureFile: (file: File) => Promise<void>;
  onFallbackFiles: (files: FileList | null) => Promise<void>;
  onClose: () => void;
}

const SQUARE_CAPTURE_EDGE = 1080;

export const SquareCameraModal: React.FC<SquareCameraModalProps> = ({
  itemCode,
  itemTitle,
  onCaptureFile,
  onFallbackFiles,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const startSeqRef = useRef<number>(0);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isStarting, setIsStarting] = useState<boolean>(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [flashVisible, setFlashVisible] = useState<boolean>(false);
  const [captured, setCaptured] = useState<{ file: File; previewUrl: string } | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedCount, setSavedCount] = useState<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const stopStream = useCallback(() => {
    startSeqRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (targetFacing: 'environment' | 'user') => {
      stopStream();
      const seq = startSeqRef.current;
      setIsStarting(true);
      setCameraError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setIsStarting(false);
        setCameraError(
          'Live camera preview is not supported in this browser. Use your device camera below—your photo will still be automatically cropped to a 1:1 square.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1920 },
              height: { ideal: 1920 },
            },
          });
        } catch {
          // Fallback to any available camera if the preferred facing mode fails
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        }

        if (!mountedRef.current || seq !== startSeqRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if (mountedRef.current && seq === startSeqRef.current) {
          setIsStarting(false);
        }
      } catch (err) {
        if (!mountedRef.current || seq !== startSeqRef.current) return;
        stopStream();
        setIsStarting(false);
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser settings, or use the device camera button below (auto-cropped to 1:1 square).'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'No camera was detected on this device. You can still use the device camera button below.'
          );
        } else {
          setCameraError(
            'Could not open the live camera viewfinder. Use your device camera below—the photo will still be automatically cropped to a 1:1 square.'
          );
        }
      }
    },
    [stopStream]
  );

  // Start live stream whenever modal opens, facingMode changes, or user returns from preview
  useEffect(() => {
    if (captured) {
      stopStream();
      return;
    }
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [captured, facingMode, startCamera, stopStream]);

  // Lock body scroll and close on Escape
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        stopStream();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSaving, onClose, stopStream]);

  const handleSnapSquarePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const squareEdge = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - squareEdge) / 2);
    const sy = Math.floor((srcH - squareEdge) / 2);
    const outEdge = Math.min(SQUARE_CAPTURE_EDGE, squareEdge);

    const canvas = document.createElement('canvas');
    canvas.width = outEdge;
    canvas.height = outEdge;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, outEdge, outEdge);

    // Match front-facing mirrored preview so captured photo looks identical to viewfinder
    if (facingMode === 'user') {
      ctx.save();
      ctx.translate(outEdge, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, sx, sy, squareEdge, squareEdge, 0, 0, outEdge, outEdge);
      ctx.restore();
    } else {
      ctx.drawImage(video, sx, sy, squareEdge, squareEdge, 0, 0, outEdge, outEdge);
    }

    setFlashVisible(true);
    window.setTimeout(() => setFlashVisible(false), 140);

    const previewUrl = canvas.toDataURL('image/jpeg', 0.86);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const safeCode = itemCode.replace(/[^a-zA-Z0-9_-]/g, '_');
        const file = new File([blob], `SOCA_${safeCode}_1x1_${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        setCaptured({ file, previewUrl });
      },
      'image/jpeg',
      0.86
    );
  };

  const handleConfirmPhoto = async (takeAnother: boolean) => {
    if (!captured || isSaving) return;
    setIsSaving(true);
    try {
      await onCaptureFile(captured.file);
      if (takeAnother) {
        setSavedCount((c) => c + 1);
        setCaptured(null);
      } else {
        stopStream();
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleFallbackInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsSaving(true);
    try {
      await onFallbackFiles(files);
      stopStream();
      onClose();
    } finally {
      setIsSaving(false);
      e.target.value = '';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="square-camera-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 lg:p-6"
    >
      <div className="flex h-[100dvh] w-full flex-col bg-[#0B1220] text-slate-100 lg:h-auto lg:max-h-[92dvh] lg:max-w-lg lg:overflow-hidden lg:rounded-3xl lg:border lg:border-slate-800 lg:shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2
              id="square-camera-title"
              className="truncate text-sm font-bold text-white"
            >
              Square Photo (1:1) · {itemCode}
            </h2>
            <p className="truncate text-xs text-slate-400">
              {itemTitle}
              {savedCount > 0 ? ` · ${savedCount} saved` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Close camera"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-700/90 bg-slate-900/90 text-slate-200 hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Center 1:1 Square Viewfinder / Preview Stage */}
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-4 sm:px-6">
          <div className="relative aspect-square w-full max-w-[min(100%,440px,58dvh)] overflow-hidden rounded-2xl border border-slate-700/80 bg-black shadow-xl">
            {captured ? (
              <img
                src={captured.previewUrl}
                alt={`Captured square evidence photo for ${itemCode}`}
                className="h-full w-full object-cover"
              />
            ) : cameraError ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
                <Camera className="h-10 w-10 text-slate-400" />
                <p className="text-xs sm:text-sm leading-relaxed text-slate-300">
                  {cameraError}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => fallbackInputRef.current?.click()}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    {isSaving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4" />
                    )}
                    <span>Use Device Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />

                {isStarting && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950/80 text-xs text-slate-300">
                    <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                    <span>Opening camera…</span>
                  </div>
                )}

                {/* Optional Rule-of-Thirds Alignment Grid */}
                {showGrid && !isStarting && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                  >
                    <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
                    <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
                    <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
                    <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
                  </div>
                )}

                {/* Subtle Square Framing Corner Brackets */}
                {!isStarting && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-3"
                  >
                    <span className="absolute top-0 left-0 h-5 w-5 border-t-2 border-l-2 border-white/80 rounded-tl-sm" />
                    <span className="absolute top-0 right-0 h-5 w-5 border-t-2 border-r-2 border-white/80 rounded-tr-sm" />
                    <span className="absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-white/80 rounded-bl-sm" />
                    <span className="absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-white/80 rounded-br-sm" />
                  </div>
                )}

                {/* Compositor-only shutter flash */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 bg-white transition-opacity duration-150 ${
                    flashVisible ? 'opacity-70' : 'opacity-0'
                  }`}
                />
              </>
            )}
          </div>

          <p className="mt-3 text-center text-xs text-slate-400">
            {captured
              ? 'Framed as exact 1:1 square · Ready to attach'
              : 'Align the finding inside the square frame'}
          </p>
        </div>

        {/* Hidden Native Camera Fallback Input (auto-cropped to 1:1 square) */}
        <input
          ref={fallbackInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleFallbackInputChange}
        />

        {/* Bottom Thumb-Zone Controls */}
        <div className="border-t border-slate-800/80 bg-[#0F172A] px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {captured ? (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleConfirmPhoto(false)}
                className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-60"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                <span>Use Square Photo</span>
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setCaptured(null)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleConfirmPhoto(true)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  <span>Save &amp; Take Another</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-4">
              {/* Left: Toggle 3x3 Grid */}
              <button
                type="button"
                onClick={() => setShowGrid((v) => !v)}
                aria-label={showGrid ? 'Hide alignment grid' : 'Show alignment grid'}
                aria-pressed={showGrid}
                className={`inline-flex min-h-[48px] min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-xl border px-3 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  showGrid
                    ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Grid3X3 className="h-4 w-4" />
                <span>Grid</span>
              </button>

              {/* Center: Tactile Shutter Button */}
              <button
                type="button"
                disabled={isStarting || Boolean(cameraError)}
                onClick={handleSnapSquarePhoto}
                aria-label="Capture 1:1 square photo"
                className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full border-4 border-white/90 p-1 transition-transform active:scale-95 disabled:opacity-40"
              >
                <span className="h-full w-full rounded-full bg-white hover:bg-slate-100 transition-colors" />
              </button>

              {/* Right: Switch Camera (Rear / Front) */}
              <button
                type="button"
                disabled={isStarting || Boolean(cameraError)}
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                aria-label="Switch camera"
                className="inline-flex min-h-[48px] min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap disabled:opacity-40"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Flip</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
