import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  FolderArchive,
  Laptop,
  Link2,
  Loader2,
  LogOut,
  QrCode,
  Send,
  Share2,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  CloudDropSummary,
  formatDropCode,
  normalizeDropCode,
  ReceivedAuditBanner,
  SubmitProgress,
} from '../hooks/useAuditSubmit';

interface AuditSubmitModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  // Laptop Receive props
  receiveCode: string | null;
  formattedReceiveCode: string | null;
  receiveStatus: 'idle' | 'creating' | 'waiting' | 'receiving' | 'received';
  lastReceived: ReceivedAuditBanner | null;
  recentSubmissions: CloudDropSummary[];
  importingCode: string | null;
  onCreateReceiveQr: () => Promise<void>;
  onClearReceiveSession: () => void;
  onImportCloudSubmission: (code: string) => Promise<void>;
  onDeleteCloudSubmission: (code: string) => Promise<void>;
  onOpenAuditSummary: () => void;
  // Phone Submit props
  isSubmitting: boolean;
  submitProgress: SubmitProgress | null;
  lastSubmittedCode: string | null;
  incomingSubmitCode: string | null;
  onDismissIncomingSubmitCode: () => void;
  onSubmitAuditToCode: (rawCode: string) => Promise<void>;
  // Active audit context + Offline File fallback
  activeBranchLabel: string;
  activeAuditSummaryLine: string;
  activePhotoCount: number;
  activeSubmittedAt?: string;
  isTransferringFile: boolean;
  onExportTransferFile: (preferNativeShare: boolean) => Promise<void>;
  onImportTransferFile: (file: File) => Promise<void>;
  error: string | null;
  onClearError: () => void;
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
      aria-label="Scan this QR code with your phone camera to submit your audit to this laptop"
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

type ModalTab = 'receive' | 'submit' | 'file';

export const AuditSubmitModal: React.FC<AuditSubmitModalProps> = ({
  isOpen,
  onClose,
  user,
  authReady,
  isSigningIn,
  onSignIn,
  onSignOut,
  receiveCode,
  formattedReceiveCode,
  receiveStatus,
  lastReceived,
  recentSubmissions,
  importingCode,
  onCreateReceiveQr,
  onClearReceiveSession,
  onImportCloudSubmission,
  onDeleteCloudSubmission,
  onOpenAuditSummary,
  isSubmitting,
  submitProgress,
  lastSubmittedCode,
  incomingSubmitCode,
  onDismissIncomingSubmitCode,
  onSubmitAuditToCode,
  activeBranchLabel,
  activeAuditSummaryLine,
  activePhotoCount,
  activeSubmittedAt,
  isTransferringFile,
  onExportTransferFile,
  onImportTransferFile,
  error,
  onClearError,
}) => {
  const [selectedTab, setSelectedTab] = useState<ModalTab>(() => {
    if (incomingSubmitCode) return 'submit';
    return typeof window !== 'undefined' && window.innerWidth < 1024 ? 'submit' : 'receive';
  });
  const [codeInput, setCodeInput] = useState<string>(
    incomingSubmitCode ? formatDropCode(incomingSubmitCode) : ''
  );
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const supportsFileShare = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  }, []);

  useEffect(() => {
    if (incomingSubmitCode) {
      setSelectedTab('submit');
      setCodeInput(formatDropCode(incomingSubmitCode));
    }
  }, [incomingSubmitCode]);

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

  const submitUrl = useMemo(() => {
    if (!receiveCode) return '';
    try {
      const url = new URL(window.location.origin + window.location.pathname);
      url.searchParams.set('submit', receiveCode);
      return url.toString();
    } catch {
      return '';
    }
  }, [receiveCode]);

  if (!isOpen) return null;

  const handleCopy = async (kind: 'code' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(kind);
      window.setTimeout(() => {
        setCopiedField((curr) => (curr === kind ? null : curr));
      }, 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmitAuditToCode(codeInput);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportTransferFile(file);
  };

  const submittedTimeLabel = activeSubmittedAt
    ? new Date(activeSubmittedAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const renderAuthGate = (heading: string, description: string) => (
    <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/80 p-5 space-y-4 dark:border-slate-800 dark:bg-[#0B1220]/80">
      <div className="space-y-1.5">
        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{heading}</p>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {description}
        </p>
      </div>
      <button
        type="button"
        disabled={isSigningIn || !authReady}
        onClick={() => void onSignIn()}
        className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-60"
      >
        {isSigningIn ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Signing in…</span>
          </>
        ) : (
          <span>Sign in with Google</span>
        )}
      </button>
      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        Sign in with the same Google account on your laptop and phone once. Submissions travel over
        standard HTTPS (no reconnecting loops) and stay private to your account.
      </p>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end lg:items-center lg:justify-center lg:p-6">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="animate-soca-backdrop absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-submit-dialog-title"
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
              id="audit-submit-dialog-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Phone-to-Laptop Transfer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Submit completed phone audits to your laptop via QR code or file
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Phone-to-Laptop Transfer"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-300 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#EEF2F6] p-1 dark:bg-[#0B1220]">
            <button
              type="button"
              onClick={() => {
                setSelectedTab('receive');
                onClearError();
              }}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedTab === 'receive'
                  ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Laptop className="h-3.5 w-3.5 shrink-0" />
              <span>Receive (QR)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedTab('submit');
                onClearError();
              }}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedTab === 'submit'
                  ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              <span>Submit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedTab('file');
                onClearError();
              }}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedTab === 'file'
                  ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <FolderArchive className="h-3.5 w-3.5 shrink-0" />
              <span>Offline File</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200/90 bg-red-50/80 px-3.5 py-3 text-xs text-red-900 space-y-2 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-200">
              <div className="flex items-start justify-between gap-3">
                <p className="leading-relaxed">{error}</p>
                <button
                  type="button"
                  onClick={onClearError}
                  className="shrink-0 font-semibold underline"
                >
                  Dismiss
                </button>
              </div>
              {selectedTab !== 'file' && (
                <button
                  type="button"
                  onClick={() => {
                    onClearError();
                    setSelectedTab('file');
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-300/90 bg-white px-3 py-1 text-xs font-semibold text-red-900 hover:bg-red-50 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100"
                >
                  <FolderArchive className="h-3.5 w-3.5" />
                  <span>Use Offline File Instead</span>
                </button>
              )}
            </div>
          )}

          {/* Signed-in account quiet bar */}
          {user && selectedTab !== 'file' && (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate">
                Signed in as{' '}
                <strong className="font-semibold text-slate-800 dark:text-slate-200">
                  {user.email || user.displayName}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          )}

          {/* TAB 1: RECEIVE ON LAPTOP (QR) */}
          {selectedTab === 'receive' && (
            !user ? (
              renderAuthGate(
                'Sign in to generate a Receive QR code',
                'Generate a private one-time QR code on this laptop. When you finish auditing on your phone, scan the QR code and tap Submit to deliver the full record and compressed photos over HTTPS.'
              )
            ) : (
              <div className="space-y-4">
                {receiveStatus === 'received' && lastReceived && (
                  <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/80 p-4 space-y-3 dark:border-emerald-900/60 dark:bg-emerald-950/35">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                          Audit Received on Laptop
                        </p>
                        <p className="mt-0.5 text-xs text-emerald-800 dark:text-emerald-300 tabular-nums">
                          {lastReceived.branchName} · {lastReceived.scorePercent.toFixed(1)}% ·{' '}
                          {lastReceived.photoCount} photo
                          {lastReceived.photoCount === 1 ? '' : 's'} saved locally
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAuditSummary();
                        }}
                        className="min-h-[44px] rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                      >
                        Open Audit Summary
                      </button>
                      <button
                        type="button"
                        onClick={() => void onCreateReceiveQr()}
                        className="min-h-[44px] rounded-xl border border-emerald-300/90 bg-white px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                      >
                        Generate New QR
                      </button>
                    </div>
                  </div>
                )}

                {!receiveCode || receiveStatus === 'idle' ? (
                  <div className="space-y-3.5">
                    <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 space-y-1.5 dark:border-slate-800 dark:bg-[#0B1220]/70">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Ready to receive a phone submission
                      </p>
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        Generate a one-time QR code on this laptop. Scan it with your phone after
                        recording findings and tap Submit—scores, notes, and compressed photos
                        deliver cleanly over HTTPS.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={receiveStatus === 'creating'}
                      onClick={() => void onCreateReceiveQr()}
                      className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-60"
                    >
                      {receiveStatus === 'creating' ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Generating QR Code…</span>
                        </>
                      ) : (
                        <>
                          <QrCode className="h-4 w-4" />
                          <span>Generate Receive QR</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  receiveStatus !== 'received' &&
                  formattedReceiveCode && (
                    <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 sm:p-5 space-y-4 dark:border-slate-800 dark:bg-[#0B1220]/70">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {receiveStatus === 'receiving' ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin text-[#0F2942] dark:text-sky-400" />
                              <span>Receiving audit &amp; photos from phone…</span>
                            </>
                          ) : (
                            <>
                              <QrCode className="h-4 w-4 text-[#0F2942] dark:text-sky-400" />
                              <span>Scan with phone to submit audit</span>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={onClearReceiveSession}
                          className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                          Cancel
                        </button>
                      </div>

                      {submitUrl && (
                        <div className="flex justify-center">
                          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
                            <QrCodeSvg value={submitUrl} />
                          </div>
                        </div>
                      )}

                      <div className="text-center">
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Submission Code
                        </p>
                        <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold tracking-[0.2em] text-[#0F2942] dark:text-sky-300 tabular-nums">
                          {formattedReceiveCode}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => void handleCopy('code', formattedReceiveCode)}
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
                          onClick={() => void handleCopy('link', submitUrl)}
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
                  )
                )}

                {/* Recent Submitted Audits Inbox */}
                {recentSubmissions.length > 0 && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Recent Submitted Audits
                    </p>
                    <div className="divide-y divide-slate-200/80 rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F172A]">
                      {recentSubmissions.map((item) => (
                        <div
                          key={item.code}
                          className="flex items-center justify-between gap-3 px-3.5 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                              {item.branchName}
                            </p>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {item.scorePercent.toFixed(1)}% · {item.checkedItems}/{item.totalItems}{' '}
                              · {item.photoCount} photos · {item.formattedCode}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={importingCode === item.code}
                              onClick={() => void onImportCloudSubmission(item.code)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0F2942] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap"
                            >
                              {importingCode === item.code ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="h-3.5 w-3.5" />
                              )}
                              <span>Load</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteCloudSubmission(item.code)}
                              aria-label={`Delete cloud copy ${item.formattedCode}`}
                              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-200/90 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          )}

          {/* TAB 2: SUBMIT FROM PHONE */}
          {selectedTab === 'submit' && (
            !user ? (
              renderAuthGate(
                'Sign in to submit this audit to your laptop',
                'Sign in once with the same Google account used on your laptop, then submit your completed inspection and compressed photos in one tap.'
              )
            ) : (
              <form onSubmit={handleSubmitForm} className="space-y-4">
                {/* Active Audit Summary Being Submitted */}
                <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 space-y-1 dark:border-slate-800 dark:bg-[#0B1220]/70">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Audit Ready to Submit
                  </p>
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeBranchLabel}
                  </p>
                  <p className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {activeAuditSummaryLine} · {activePhotoCount} photo
                    {activePhotoCount === 1 ? '' : 's'}
                  </p>
                  {submittedTimeLabel && (
                    <p className="pt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Submitted · {submittedTimeLabel} (local copy kept on phone)
                    </p>
                  )}
                </div>

                {lastSubmittedCode && !isSubmitting && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200/90 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <p className="leading-relaxed">
                      <strong>Submitted to Laptop ({formatDropCode(lastSubmittedCode)}).</strong>{' '}
                      Your local copy remains saved on this phone and marked as Submitted.
                    </p>
                  </div>
                )}

                {incomingSubmitCode && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200/90 bg-sky-50/80 px-3.5 py-2.5 text-xs text-[#0F2942] dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200">
                    <span>Laptop QR code detected. Tap Submit below to send your audit.</span>
                    <button
                      type="button"
                      onClick={() => {
                        onDismissIncomingSubmitCode();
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
                    htmlFor="soca-submit-code-input"
                    className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    8-Character Receive Code from Laptop
                  </label>
                  <input
                    id="soca-submit-code-input"
                    type="text"
                    inputMode="text"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={isSubmitting}
                    value={codeInput}
                    onChange={(e) => {
                      onClearError();
                      setCodeInput(formatDropCode(e.target.value));
                    }}
                    placeholder="K7M9-P4X2"
                    className="w-full min-h-[52px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/70 px-4 py-2.5 text-center font-mono text-xl font-bold tracking-[0.2em] text-slate-900 placeholder:text-slate-400 placeholder:tracking-[0.15em] focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-sky-400 dark:focus:ring-sky-400/20 disabled:opacity-60"
                  />
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Scan the QR code on your laptop screen to pre-fill this automatically.
                  </p>
                </div>

                {submitProgress && (
                  <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 px-3.5 py-3 dark:border-slate-800 dark:bg-[#0B1220]/80">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      <span className="flex items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F2942] dark:text-sky-400" />
                        {submitProgress.label}
                      </span>
                      {submitProgress.total > 0 && (
                        <span className="font-mono">
                          {submitProgress.current}/{submitProgress.total}
                        </span>
                      )}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-[#0F2942] dark:bg-sky-400 transition-all duration-200"
                        style={{
                          width: `${Math.max(
                            12,
                            Math.round((submitProgress.current / Math.max(1, submitProgress.total)) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || normalizeDropCode(codeInput).length !== 8}
                  className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Submitting to Laptop…</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span>Submit Audit to Laptop</span>
                    </>
                  )}
                </button>
              </form>
            )
          )}

          {/* TAB 3: OFFLINE FILE (.soca.json) */}
          {selectedTab === 'file' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 space-y-2.5 dark:border-slate-800 dark:bg-[#0B1220]/70">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Export from Phone (Zero Account Required)
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Packages{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {activeBranchLabel}
                  </strong>{' '}
                  ({activeAuditSummaryLine}) plus all compressed photos into one{' '}
                  <span className="font-mono">.soca.json</span> file.
                </p>
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  {supportsFileShare && (
                    <button
                      type="button"
                      disabled={isTransferringFile}
                      onClick={() => void onExportTransferFile(true)}
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {isTransferringFile ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Share2 className="h-4 w-4" />
                      )}
                      <span>Share Audit File</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isTransferringFile}
                    onClick={() => void onExportTransferFile(false)}
                    className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                      supportsFileShare
                        ? 'border border-slate-300/90 bg-[#FCFDFE] text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800'
                        : 'sm:col-span-2 bg-[#0F2942] text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400'
                    }`}
                  >
                    {isTransferringFile ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    <span>Download .soca.json</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-[#F3F5F8]/70 p-4 space-y-2.5 dark:border-slate-800 dark:bg-[#0B1220]/70">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Import onto Laptop
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Open a <span className="font-mono">.soca.json</span> file from your phone to load
                  all scores, notes, store info, and evidence photos ready for PowerPoint and Excel
                  export.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.soca.json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isTransferringFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
                >
                  {isTransferringFile ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileUp className="h-4 w-4 text-[#0F2942] dark:text-sky-400" />
                  )}
                  <span>Choose .soca.json File to Import</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
