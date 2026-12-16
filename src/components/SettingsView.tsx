import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import { PWAInstallState } from '../hooks/usePWAInstall';
import { AppSettings, AuditRecord, OneDriveSession } from '../types/soca';
import { getRedirectUri, resolveOneDriveFolderPath } from '../utils/oneDrive';
import { InstallGuideModal } from './PWAInstallUI';

interface SettingsViewProps {
  settings: AppSettings;
  theme: 'light' | 'dark';
  onSetTheme: (theme: 'light' | 'dark') => void;
  activeAudit: AuditRecord;
  allAuditsCount: number;
  pendingLocalPhotosCount: number;
  oneDriveSession: OneDriveSession | null;
  isConnectingOneDrive: boolean;
  isSyncingPhotos: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onConnectOneDrive: () => Promise<void>;
  onDisconnectOneDrive: () => void;
  onSyncPendingPhotos: () => Promise<void>;
  onExportJsonBackup: () => void;
  pwa: PWAInstallState;
  onAppInstalled?: () => void;
  userDisplayName: string;
  userEmail: string;
  onSignOut: () => Promise<void>;
  onSendPasswordReset: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  theme,
  onSetTheme,
  activeAudit,
  allAuditsCount,
  pendingLocalPhotosCount,
  oneDriveSession,
  isConnectingOneDrive,
  isSyncingPhotos,
  onUpdateSettings,
  onConnectOneDrive,
  onDisconnectOneDrive,
  onSyncPendingPhotos,
  onExportJsonBackup,
  pwa,
  onAppInstalled,
  userDisplayName,
  userEmail,
  onSignOut,
  onSendPasswordReset,
}) => {
  const [copiedUri, setCopiedUri] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);

  const redirectUri = getRedirectUri();
  const resolvedFolderPreview = resolveOneDriveFolderPath(
    settings.oneDriveFolderTemplate,
    activeAudit.branchName || 'Downtown_Flagship',
    activeAudit.auditDate
  );

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // clipboard fallback ignored
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:gap-3.5 lg:grid-cols-12 lg:items-start">
      {/* Left Column: Account, Eye Comfort Theme, Install App, Auditor Profile & Backup */}
      <div className="space-y-5 lg:space-y-3.5 lg:col-span-5">
        {/* Signed-In Company Account */}
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-3.5 lg:space-y-2.5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Company Account
              </h2>
              <p className="mt-0.5 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400">
                Verified company Outlook login for Cloud Firestore team audit sync.
              </p>
            </div>
            <div className="flex h-10 w-10 lg:h-8 lg:w-8 shrink-0 items-center justify-center rounded-xl lg:rounded-lg bg-[#0F2942] text-xs font-bold text-white dark:bg-sky-500/20 dark:text-sky-300">
              {(userDisplayName || userEmail || 'U')
                .split(/\s+/)
                .map((part) => part[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>
          </div>

          <div className="rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#F3F5F8] px-3.5 py-2.5 lg:px-3 lg:py-2 space-y-0.5 dark:border-slate-800 dark:bg-[#0F172A]">
            <p className="truncate text-sm lg:text-xs font-semibold text-slate-900 dark:text-slate-100">
              {userDisplayName}
            </p>
            <p className="flex items-center gap-1.5 truncate text-xs text-slate-600 dark:text-slate-400">
              <Mail className="h-3.5 w-3.5 shrink-0 text-[#0F2942] dark:text-sky-400" />
              <span className="truncate">{userEmail}</span>
            </p>
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              Verified email · Team cloud access active
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={isSendingReset}
              onClick={async () => {
                setIsSendingReset(true);
                try {
                  await onSendPasswordReset();
                } finally {
                  setIsSendingReset(false);
                }
              }}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center justify-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {isSendingReset ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              Reset Password
            </button>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center justify-center gap-1.5 rounded-xl lg:rounded-lg border border-red-200 bg-red-50/70 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100/80 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </section>

        {/* Appearance & Eye Comfort Selector */}
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-3.5 lg:space-y-2.5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div>
            <h2 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
              Appearance &amp; Eye Comfort
            </h2>
            <p className="mt-0.5 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400">
              Low-glare daylight surfaces for bright sales floors or slate dark mode for dim stockrooms.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Color theme">
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              onClick={() => onSetTheme('light')}
              className={`flex min-h-[72px] lg:min-h-[58px] flex-col items-start justify-between rounded-xl lg:rounded-lg border p-3 lg:p-2.5 text-left transition-all ${
                theme === 'light'
                  ? 'border-[#0F2942] bg-[#0F2942]/[0.06] ring-1 ring-[#0F2942] dark:border-sky-400 dark:bg-sky-400/15 dark:ring-sky-400'
                  : 'border-slate-200/90 bg-[#F3F5F8] hover:border-slate-300 dark:border-slate-700/80 dark:bg-[#0F172A] dark:hover:border-slate-600'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <Sun className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                {theme === 'light' && (
                  <Check className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
                )}
              </div>
              <div className="mt-1.5">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Soft Daylight
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Low-glare stone paper
                </p>
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              onClick={() => onSetTheme('dark')}
              className={`flex min-h-[72px] lg:min-h-[58px] flex-col items-start justify-between rounded-xl lg:rounded-lg border p-3 lg:p-2.5 text-left transition-all ${
                theme === 'dark'
                  ? 'border-[#0F2942] bg-[#0F2942]/[0.06] ring-1 ring-[#0F2942] dark:border-sky-400 dark:bg-sky-400/15 dark:ring-sky-400'
                  : 'border-slate-200/90 bg-[#F3F5F8] hover:border-slate-300 dark:border-slate-700/80 dark:bg-[#0F172A] dark:hover:border-slate-600'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <Moon className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
                {theme === 'dark' && (
                  <Check className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
                )}
              </div>
              <div className="mt-1.5">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Midnight Dark
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Calm slate night mode
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* Install as Mobile / Desktop App (PWA) */}
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-3.5 lg:space-y-2.5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex items-start gap-3">
            <img
              src="/pwa-192x192.png"
              alt="SOCA home screen icon"
              className="h-11 w-11 lg:h-9 lg:w-9 shrink-0 rounded-xl lg:rounded-lg border border-slate-200/80 dark:border-slate-700"
            />
            <div className="min-w-0">
              <h2 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Install App
              </h2>
              <p className="mt-0.5 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400">
                Add SOCA to your phone home screen or PC desktop for standalone offline launch.
              </p>
            </div>
          </div>

          {pwa.isInstalled ? (
            <div className="flex items-center gap-2 rounded-xl lg:rounded-lg border border-emerald-200/90 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>SOCA is installed and running in standalone app mode.</span>
            </div>
          ) : pwa.isInstallable ? (
            <button
              type="button"
              onClick={async () => {
                const accepted = await pwa.install();
                if (accepted && onAppInstalled) onAppInstalled();
              }}
              className="inline-flex w-full min-h-[44px] lg:min-h-0 lg:h-8 items-center justify-center gap-2 rounded-xl lg:rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install SOCA App</span>
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-xs lg:text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                {pwa.isIOS
                  ? 'On iPhone or iPad, open SOCA in Safari, tap Share, then select Add to Home Screen.'
                  : 'Use your browser menu to install SOCA to your home screen or desktop apps.'}
              </p>
              <button
                type="button"
                onClick={() => setShowInstallGuide(true)}
                className="inline-flex w-full min-h-[44px] lg:min-h-0 lg:h-8 items-center justify-center gap-2 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#F3F5F8] px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
              >
                <Smartphone className="h-3.5 w-3.5 text-[#0F2942] dark:text-sky-400" />
                <span>{pwa.isIOS ? 'View iPhone / iPad Steps' : 'How to Install'}</span>
              </button>
            </div>
          )}

          <InstallGuideModal
            isOpen={showInstallGuide}
            isIOS={pwa.isIOS}
            onClose={() => setShowInstallGuide(false)}
          />
        </section>

        {/* Auditor Profile */}
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-3.5 lg:space-y-2.5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div>
            <h2 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
              Auditor Profile
            </h2>
            <p className="mt-0.5 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400">
              Pre-filled automatically on new branch audits and PowerPoint title slides.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:gap-2.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Default Auditor Name
              </label>
              <input
                type="text"
                value={settings.auditorName}
                onChange={(e) => onUpdateSettings({ auditorName: e.target.value })}
                placeholder="e.g., Elena Vance"
                className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-sm lg:text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Organization / Brand
              </label>
              <input
                type="text"
                value={settings.organizationName}
                onChange={(e) =>
                  onUpdateSettings({ organizationName: e.target.value })
                }
                placeholder="e.g., Northstar Retail"
                className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-sm lg:text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Region / District
              </label>
              <input
                type="text"
                value={settings.district}
                onChange={(e) => onUpdateSettings({ district: e.target.value })}
                placeholder="e.g., Pacific Metro"
                className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-sm lg:text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>
          </div>
        </section>

        {/* Offline Persistence & Backup */}
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-3 lg:space-y-2.5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex items-start gap-2.5">
            <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-[#0F2942] dark:text-sky-300" />
            <div>
              <h2 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Offline Persistence &amp; Backup
              </h2>
              <p className="mt-0.5 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400">
                {allAuditsCount} audit record{allAuditsCount === 1 ? '' : 's'} cached safely in
                browser localStorage and IndexedDB.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExportJsonBackup}
            className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 w-full items-center justify-center gap-2 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700/80 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export Audits &amp; Template Backup (.json)
          </button>
        </section>
      </div>

      {/* Right Column: Microsoft OneDrive Integration */}
      <div className="lg:col-span-7">
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-4 lg:space-y-3.5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div>
            <h2 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
              Microsoft OneDrive Integration (Graph API)
            </h2>
            <p className="mt-0.5 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400">
              Automatically upload captured photo evidence to your corporate OneDrive and embed
              clickable links inside PowerPoint reports.
            </p>
          </div>

          {/* Connection Status Panel */}
          {oneDriveSession ? (
            <div className="rounded-xl lg:rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 lg:p-3 space-y-2.5 dark:border-emerald-800/70 dark:bg-emerald-950/35">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <Cloud className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-sm lg:text-xs font-bold text-emerald-950 dark:text-emerald-200">
                      Connected as {oneDriveSession.userDisplayName}
                    </p>
                    {oneDriveSession.userEmail && (
                      <p className="text-xs lg:text-[11px] text-emerald-800 dark:text-emerald-300/80">
                        {oneDriveSession.userEmail}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDisconnectOneDrive}
                  className="inline-flex min-h-[40px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-emerald-300 bg-[#FCFDFE] px-3 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-700/70 dark:bg-[#0F172A] dark:text-emerald-300 dark:hover:bg-emerald-950 whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>

              {pendingLocalPhotosCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200/80 pt-2.5 dark:border-emerald-800/60">
                  <span className="text-xs text-emerald-900 dark:text-emerald-200">
                    {pendingLocalPhotosCount} photo
                    {pendingLocalPhotosCount === 1 ? '' : 's'} on the active audit stored locally
                    only.
                  </span>
                  <button
                    type="button"
                    disabled={isSyncingPhotos}
                    onClick={onSyncPendingPhotos}
                    className="inline-flex min-h-[40px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap"
                  >
                    {isSyncingPhotos ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="h-3.5 w-3.5" />
                    )}
                    Sync Pending Photos Now
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#F3F5F8] p-3.5 lg:p-3 dark:border-slate-800 dark:bg-[#0F172A]">
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <div>
                <p className="text-sm lg:text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Stored Locally — Configure OneDrive to Sync
                </p>
                <p className="mt-0.5 text-xs lg:text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  SOCA works 100% offline out-of-the-box using browser IndexedDB for photo
                  evidence and PowerPoint generation. Add your Microsoft Entra Client ID below when
                  ready to enable cloud archival.
                </p>
              </div>
            </div>
          )}

          {/* Entra Configuration Fields */}
          <div className="grid grid-cols-1 gap-3.5 lg:gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Microsoft Entra (Azure AD) Application Client ID
              </label>
              <input
                type="text"
                value={settings.oneDriveClientId}
                onChange={(e) =>
                  onUpdateSettings({ oneDriveClientId: e.target.value })
                }
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 font-mono text-sm lg:text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Directory (Tenant) ID
              </label>
              <input
                type="text"
                value={settings.oneDriveTenantId}
                onChange={(e) =>
                  onUpdateSettings({ oneDriveTenantId: e.target.value })
                }
                placeholder="common"
                className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 font-mono text-sm lg:text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Use <code className="font-mono">common</code> for personal &amp; work accounts, or your org Tenant ID.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Target OneDrive Folder Path
              </label>
              <input
                type="text"
                value={settings.oneDriveFolderTemplate}
                onChange={(e) =>
                  onUpdateSettings({ oneDriveFolderTemplate: e.target.value })
                }
                placeholder="/SOCA_Audits/{Branch_Name}_{Date}/"
                className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 font-mono text-sm lg:text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
              />
              <p className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Preview: /{resolvedFolderPreview}/
              </p>
            </div>
          </div>

          {/* Redirect URI Copy Box & Setup Guide */}
          <div className="rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#F3F5F8] p-3.5 lg:p-3 space-y-2.5 dark:border-slate-800 dark:bg-[#0F172A]">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <ShieldCheck className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
              Entra ID SPA Redirect URI (OAuth 2.0 PKCE)
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200">
                {redirectUri}
              </code>
              <button
                type="button"
                onClick={handleCopyRedirectUri}
                className="inline-flex min-h-[40px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {copiedUri ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy URI
                  </>
                )}
              </button>
            </div>
            <ol className="list-decimal space-y-1 pl-4 text-xs lg:text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              <li>
                In <strong className="text-slate-800 dark:text-slate-200">Microsoft Entra admin center</strong> &rarr; App registrations &rarr;
                Authentication, add a <strong className="text-slate-800 dark:text-slate-200">Single-page application (SPA)</strong> platform with
                the Redirect URI above.
              </li>
              <li>
                Under API permissions, grant delegated Microsoft Graph scopes:{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">Files.ReadWrite</code> and{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">User.Read</code>.
              </li>
              <li>
                Paste your Application (Client) ID above and click{' '}
                <strong className="text-slate-800 dark:text-slate-200">Connect Microsoft OneDrive</strong>.
              </li>
            </ol>
          </div>

          {/* Primary OAuth Connect CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/90 pt-3.5 lg:pt-3 dark:border-slate-800">
            <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
              Uploads via{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">
                PUT /v1.0/me/drive/root:/{'{folder}'}/{'{file}'}:/content
              </code>
            </p>
            <button
              type="button"
              disabled={isConnectingOneDrive || !settings.oneDriveClientId.trim()}
              onClick={onConnectOneDrive}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-9 items-center gap-2 rounded-xl lg:rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isConnectingOneDrive ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Cloud className="h-3.5 w-3.5" />
              )}
              {oneDriveSession ? 'Reconnect OneDrive' : 'Connect Microsoft OneDrive'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
