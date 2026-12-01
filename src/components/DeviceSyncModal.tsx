import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Laptop,
  Link2,
  Loader2,
  RefreshCw,
  Smartphone,
  Unplug,
  X,
} from 'lucide-react';
import {
  formatPairCodeDisplay,
  normalizePairCodeInput,
  SyncDeviceRole,
  SyncPeerInfo,
  SyncStatus,
} from '../hooks/useDeviceSync';

interface DeviceSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: SyncStatus;
  role: SyncDeviceRole | null;
  code: string | null;
  formattedCode: string | null;
  peers: SyncPeerInfo[];
  otherPeersCount: number;
  lastSyncedAt: string | null;
  pendingPhotosCount: number;
  downloadingPhotosCount: number;
  error: string | null;
  incomingPairCode: string | null;
  onDismissIncomingPairCode: () => void;
  onClearError: () => void;
  onStartHostSession: (role: SyncDeviceRole) => Promise<void>;
  onJoinSession: (rawCode: string, role: SyncDeviceRole) => Promise<void>;
  onEndSession: () => Promise<void>;
}

const QrCodeSvg: React.FC<{ value: string }> = ({ value }) => {
  const matrix = useMemo(() => {
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const cells: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          if (qr.modules.get(x, y)) {
            cells.push({ x, y });
          }
        }
      }
      return { size, cells };
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) return null;

  const quietZone = 2;
  const viewBoxSize = matrix.size + quietZone * 2;

  return (
    <svg
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      className="h-44 w-44 sm:h-48 sm:w-48 block"
      role="img"
      aria-label="Scan this QR code with your phone camera to connect"
      shapeRendering="crispEdges"
    >
      <rect width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
      {matrix.cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          x={cell.x + quietZone}
          y={cell.y + quietZone}
          width={1}
          height={1}
          fill="#0F2942"
        />
      ))}
    </svg>
  );
};

export const DeviceSyncModal: React.FC<DeviceSyncModalProps> = ({
  isOpen,
  onClose,
  status,
  role,
  code,
  formattedCode,
  otherPeersCount,
  lastSyncedAt,
  pendingPhotosCount,
  downloadingPhotosCount,
  error,
  incomingPairCode,
  onDismissIncomingPairCode,
  onClearError,
  onStartHostSession,
  onJoinSession,
  onEndSession,
}) => {
  const [selectedTab, setSelectedTab] = useState<'receive' | 'send'>(() => {
    if (incomingPairCode) return 'send';
    return typeof window !== 'undefined' && window.innerWidth < 1024 ? 'send' : 'receive';
  });
  const [codeInput, setCodeInput] = useState<string>(
    incomingPairCode ? formatPairCodeDisplay(incomingPairCode) : ''
  );
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);

  // Sync incoming QR code into input when detected
  useEffect(() => {
    if (incomingPairCode) {
      setSelectedTab('send');
      setCodeInput(formatPairCodeDisplay(incomingPairCode));
    }
  }, [incomingPairCode]);

  // Body scroll lock & Escape handler while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const pairUrl = useMemo(() => {
    if (!code) return '';
    try {
      const url = new URL(window.location.origin + window.location.pathname);
      url.searchParams.set('pair', code);
      return url.toString();
    } catch {
      return '';
    }
  }, [code]);

  if (!isOpen) return null;

  const isSessionActive =
    status === 'waiting' || status === 'connected' || status === 'reconnecting';
  const isBusy = status === 'creating' || status === 'joining';

  const handleCopy = async (kind: 'code' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(kind);
      window.setTimeout(() => {
        setCopiedField((curr) => (curr === kind ? null : curr));
      }, 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onJoinSession(codeInput, 'phone');
  };

  const formattedSyncTime = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end lg:items-center lg:justify-center lg:p-6">
      {/* Backdrop Scrim */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-soca-backdrop absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
      />

      {/* Responsive Container: Slide-up sheet on mobile, centered modal on desktop */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="device-sync-dialog-title"
        className="animate-soca-sheet-up relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-3xl border-t border-slate-200/90 bg-[#FCFDFE] shadow-2xl dark:border-slate-800 dark:bg-[#131D2E] lg:max-w-lg lg:rounded-2xl lg:border"
      >
        {/* Mobile Drag Handle */}
        <div className="flex justify-center pt-2.5 pb-1 lg:hidden">
          <span
            className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700"
            aria-hidden="true"
          />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 pb-3.5 pt-2 lg:pt-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="device-sync-dialog-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Phone-to-Laptop Live Sync
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Record on your phone and stream findings &amp; photos straight to your laptop
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live Sync"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-300 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {error && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200/90 bg-red-50/80 px-3.5 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-200">
              <p className="leading-relaxed">{error}</p>
              <button
                type="button"
                onClick={onClearError}
                className="shrink-0 font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {!isSessionActive ? (
            <>
              {/* Role Mode Segmented Switcher */}
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2F6] p-1 dark:bg-[#0B1220]">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTab('receive');
                    onClearError();
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedTab === 'receive'
                      ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Laptop className="h-4 w-4 shrink-0" />
                  <span>Receive on Laptop</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTab('send');
                    onClearError();
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedTab === 'send'
                      ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Smartphone className="h-4 w-4 shrink-0" />
                  <span>Send from Phone</span>
                </button>
              </div>

              {selectedTab === 'receive' ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 space-y-2 dark:border-slate-800 dark:bg-[#0B1220]/70">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Open a live receiving session on this laptop
                    </p>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Generates a private one-time QR code and 8-character pair code with no
                      login needed. Every score, note, store detail, and compressed photo you
                      record on your phone appears here automatically and saves locally for
                      PowerPoint and Excel export.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onStartHostSession('laptop')}
                    className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-60"
                  >
                    {status === 'creating' ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Creating Live Session…</span>
                      </>
                    ) : (
                      <>
                        <Laptop className="h-4 w-4" />
                        <span>Generate Pair Code &amp; QR</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleJoinSubmit} className="space-y-4">
                  {incomingPairCode && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200/90 bg-sky-50/80 px-3.5 py-2.5 text-xs text-[#0F2942] dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200">
                      <span>QR code detected. Tap Connect to pair with your laptop.</span>
                      <button
                        type="button"
                        onClick={() => {
                          onDismissIncomingPairCode();
                          setCodeInput('');
                        }}
                        className="shrink-0 font-semibold underline"
                      >
                        Clear
                      </button>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="soca-pair-code-input"
                      className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      8-Character Pair Code from Laptop
                    </label>
                    <input
                      id="soca-pair-code-input"
                      type="text"
                      inputMode="text"
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      value={codeInput}
                      onChange={(e) => {
                        onClearError();
                        setCodeInput(formatPairCodeDisplay(e.target.value));
                      }}
                      placeholder="K7M9-P4X2"
                      className="w-full min-h-[52px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/70 px-4 py-2.5 text-center font-mono text-xl font-bold tracking-[0.2em] text-slate-900 placeholder:text-slate-400 placeholder:tracking-[0.15em] focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                    />
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Or simply point your phone camera at the QR code on your laptop screen.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy || normalizePairCodeInput(codeInput).length !== 8}
                    className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-50"
                  >
                    {status === 'joining' ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Connecting to Laptop…</span>
                      </>
                    ) : (
                      <>
                        <Smartphone className="h-4 w-4" />
                        <span>Connect &amp; Sync Live</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </>
          ) : (
            /* Active Session View */
            <div className="space-y-5">
              {/* Real WebSocket Connection Status Banner */}
              <div
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 ${
                  status === 'connected'
                    ? 'border-emerald-200/90 bg-emerald-50/75 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : status === 'reconnecting'
                    ? 'border-amber-200/90 bg-amber-50/75 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
                    : 'border-slate-200/90 bg-[#F3F5F8] text-slate-800 dark:border-slate-800 dark:bg-[#0B1220] dark:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {status === 'connected' ? (
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" />
                  ) : status === 'reconnecting' ? (
                    <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-amber-600 dark:text-amber-400" />
                  ) : (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0F2942] dark:text-sky-400" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold">
                      {status === 'connected'
                        ? role === 'phone'
                          ? 'Paired with Laptop · Syncing Live'
                          : 'Phone Connected · Receiving Live'
                        : status === 'reconnecting'
                        ? 'Reconnecting… edits queued locally'
                        : 'Waiting for phone to connect…'}
                    </p>
                    <p className="text-xs opacity-80 tabular-nums">
                      {otherPeersCount > 0
                        ? `${otherPeersCount + 1} devices in session`
                        : 'Scan the QR code or enter the code below on your phone'}
                      {formattedSyncTime ? ` · Last synced ${formattedSyncTime}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Photo Transfer Activity (only when actively transferring) */}
              {(pendingPhotosCount > 0 || downloadingPhotosCount > 0) && (
                <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F2942] dark:text-sky-400" />
                  <span>
                    {pendingPhotosCount > 0
                      ? `Sending ${pendingPhotosCount} compressed photo${pendingPhotosCount === 1 ? '' : 's'}…`
                      : `Receiving ${downloadingPhotosCount} compressed photo${downloadingPhotosCount === 1 ? '' : 's'}…`}
                  </span>
                </div>
              )}

              {/* QR Code & Pair Code Card (Always visible on Host, compact code on Phone) */}
              {formattedCode && (
                <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1220]/70">
                  {role === 'laptop' && pairUrl && (
                    <div className="mb-4 flex justify-center">
                      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
                        <QrCodeSvg value={pairUrl} />
                      </div>
                    </div>
                  )}

                  <div className="text-center">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      One-Time Pair Code
                    </p>
                    <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold tracking-[0.2em] text-[#0F2942] dark:text-sky-300 tabular-nums">
                      {formattedCode}
                    </p>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy('code', formattedCode)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {copiedField === 'code' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Code Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Code</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopy('link', pairUrl)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {copiedField === 'link' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {isSessionActive && (
          <div className="border-t border-slate-200/90 bg-[#FCFDFE] px-5 pt-3.5 pb-safe lg:pb-4 dark:border-slate-800 dark:bg-[#131D2E] rounded-b-2xl">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap"
              >
                {role === 'phone' ? 'Continue Auditing' : 'Back to Workspace'}
              </button>
              <button
                type="button"
                onClick={() => void onEndSession()}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-red-200/90 bg-red-50/70 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100/80 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-300 dark:hover:bg-red-950/60 transition-colors whitespace-nowrap"
              >
                <Unplug className="h-3.5 w-3.5" />
                <span>End Sync Session</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
