import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { PWAInstallState, useOnlineStatus } from '../hooks/usePWAInstall';

interface InstallGuideModalProps {
  isOpen: boolean;
  isIOS: boolean;
  onClose: () => void;
}

export const InstallGuideModal: React.FC<InstallGuideModalProps> = ({
  isOpen,
  isIOS,
  onClose,
}) => {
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

  if (!isOpen) return null;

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
        aria-labelledby="pwa-install-guide-title"
        className="animate-soca-sheet-up relative z-10 w-full rounded-t-3xl border-t border-slate-200/90 bg-[#FCFDFE] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 dark:bg-[#131D2E] lg:max-w-md lg:rounded-2xl lg:border lg:p-6"
      >
        <div className="mb-3 flex justify-center lg:hidden">
          <span
            className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700"
            aria-hidden="true"
          />
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="SOCA app icon"
              className="h-11 w-11 shrink-0 rounded-xl border border-slate-200/80 dark:border-slate-700"
            />
            <div className="min-w-0">
              <h2
                id="pwa-install-guide-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {isIOS ? 'Install SOCA on iPhone / iPad' : 'Install SOCA App'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Launch full-screen from your home screen, even offline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          {isIOS ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 p-3.5 dark:border-slate-800 dark:bg-[#0B1220]/80">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F2942] text-white dark:bg-sky-500 dark:text-slate-950">
                  <Share className="h-4 w-4" />
                </span>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    1. Tap the Share button
                  </strong>{' '}
                  in Safari&apos;s bottom toolbar (the square with an upward arrow).
                </p>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 p-3.5 dark:border-slate-800 dark:bg-[#0B1220]/80">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F2942] text-white dark:bg-sky-500 dark:text-slate-950">
                  <PlusSquare className="h-4 w-4" />
                </span>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    2. Tap &ldquo;Add to Home Screen&rdquo;
                  </strong>{' '}
                  then tap <strong className="font-semibold">Add</strong> in the top right corner.
                </p>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 p-4 text-xs leading-relaxed text-slate-700 space-y-2 dark:border-slate-800 dark:bg-[#0B1220]/80 dark:text-slate-300">
              <p>
                Open your browser menu (<strong className="font-semibold">⋮</strong> on Chrome/Edge
                for Android or the install icon in your desktop address bar) and choose{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  Install app
                </strong>{' '}
                or{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  Add to Home screen
                </strong>
                .
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full min-h-[46px] rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
};

interface PWAInstallButtonProps {
  pwa: PWAInstallState;
  variant: 'sidebar' | 'topbar';
  collapsed?: boolean;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  pwa,
  variant,
  collapsed = false,
  onInstalled,
}) => {
  const [showGuide, setShowGuide] = useState(false);

  // Automatically suppress once running in standalone installed mode
  if (pwa.isInstalled) return null;

  // Show compact button whenever native install is available or on iOS Safari
  if (!pwa.isInstallable && !pwa.isIOS) return null;

  const handleClick = async () => {
    if (pwa.isInstallable) {
      const accepted = await pwa.install();
      if (accepted && onInstalled) onInstalled();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          title={pwa.isIOS && !pwa.isInstallable ? 'Add to Home Screen' : 'Install App'}
          aria-label={pwa.isIOS && !pwa.isInstallable ? 'Add to Home Screen' : 'Install App'}
          className={`flex w-full h-9 items-center rounded-lg border border-slate-200/90 bg-[#FCFDFE] text-xs font-semibold text-slate-700 hover:border-[#0F2942]/40 hover:bg-[#EEF2F6] dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:border-sky-400/50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap ${
            collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Smartphone className="h-4 w-4 shrink-0 text-[#0F2942] dark:text-sky-400" />
            {!collapsed && (
              <span className="truncate">
                {pwa.isIOS && !pwa.isInstallable ? 'Add to Home Screen' : 'Install App'}
              </span>
            )}
          </span>
          {!collapsed && <Download className="h-3.5 w-3.5 shrink-0 opacity-70" />}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label="Install SOCA App"
          title="Install SOCA App"
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#0F2942]/20 bg-[#0F2942]/[0.07] px-2.5 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-[#0F2942]/12 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0 lg:hidden"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">Install</span>
        </button>
      )}

      <InstallGuideModal
        isOpen={showGuide}
        isIOS={pwa.isIOS}
        onClose={() => setShowGuide(false)}
      />
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-300/90 bg-amber-50/95 px-3.5 py-2 text-xs font-semibold text-amber-950 shadow-lg backdrop-blur-sm dark:border-amber-800/80 dark:bg-amber-950/95 dark:text-amber-100 lg:bottom-6"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
      <span>Offline Mode · Saving locally on device</span>
    </div>
  );
};
