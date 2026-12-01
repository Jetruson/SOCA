import React, { useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  HardDrive,
  Loader2,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { AppSettings, AuditRecord, OneDriveSession } from '../types/soca';
import { getRedirectUri, resolveOneDriveFolderPath } from '../utils/oneDrive';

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
}) => {
  const [copiedUri, setCopiedUri] = useState(false);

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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Eye Comfort Theme, Auditor Profile & Backup */}
      <div className="space-y-6 lg:col-span-5">
        {/* Appearance & Eye Comfort Selector */}
        <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 space-y-4 dark:border-slate-800 dark:bg-[#131D2E]">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Appearance &amp; Eye Comfort
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Switch between low-glare daylight surfaces for bright sales floors and deep slate dark mode for dim stockrooms.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Color theme">
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              onClick={() => onSetTheme('light')}
              className={`flex min-h-[76px] flex-col items-start justify-between rounded-xl border p-3.5 text-left transition-all ${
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
              <div className="mt-2">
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
              className={`flex min-h-[76px] flex-col items-start justify-between rounded-xl border p-3.5 text-left transition-all ${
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
              <div className="mt-2">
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

        <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 space-y-4 dark:border-slate-800 dark:bg-[#131D2E]">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Auditor Profile
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Pre-filled automatically on new branch audits and PowerPoint title slides.
            </p>
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Default Auditor Name
              </label>
              <input
                type="text"
                value={settings.auditorName}
                onChange={(e) => onUpdateSettings({ auditorName: e.target.value })}
                placeholder="e.g., Elena Vance"
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Organization / Retail Brand
              </label>
              <input
                type="text"
                value={settings.organizationName}
                onChange={(e) =>
                  onUpdateSettings({ organizationName: e.target.value })
                }
                placeholder="e.g., Northstar Retail Operations"
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Region / District
              </label>
              <input
                type="text"
                value={settings.district}
                onChange={(e) => onUpdateSettings({ district: e.target.value })}
                placeholder="e.g., Pacific Metro District"
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 space-y-4 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex items-start gap-3">
            <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-[#0F2942] dark:text-sky-300" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Offline Persistence &amp; Backup
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {allAuditsCount} audit record{allAuditsCount === 1 ? '' : 's'} stored safely in
                browser localStorage and IndexedDB.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExportJsonBackup}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700/80 transition-colors"
          >
            <Download className="h-4 w-4" />
            Export Audits &amp; Template Backup (.json)
          </button>
        </section>
      </div>

      {/* Right Column: Microsoft OneDrive Integration */}
      <div className="lg:col-span-7">
        <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 space-y-5 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Microsoft OneDrive Integration (Graph API)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Automatically upload captured photo evidence to your corporate OneDrive and embed
                clickable links inside PowerPoint reports.
              </p>
            </div>
          </div>

          {/* Connection Status Panel */}
          {oneDriveSession ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3 dark:border-emerald-800/70 dark:bg-emerald-950/35">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Cloud className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                      Connected as {oneDriveSession.userDisplayName}
                    </p>
                    {oneDriveSession.userEmail && (
                      <p className="text-xs text-emerald-800 dark:text-emerald-300/80">
                        {oneDriveSession.userEmail}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDisconnectOneDrive}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-[#FCFDFE] px-3.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-700/70 dark:bg-[#0F172A] dark:text-emerald-300 dark:hover:bg-emerald-950 whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>

              {pendingLocalPhotosCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200/80 pt-3 dark:border-emerald-800/60">
                  <span className="text-xs text-emerald-900 dark:text-emerald-200">
                    {pendingLocalPhotosCount} photo
                    {pendingLocalPhotosCount === 1 ? '' : 's'} on the active audit stored locally
                    only.
                  </span>
                  <button
                    type="button"
                    disabled={isSyncingPhotos}
                    onClick={onSyncPendingPhotos}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap"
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
            <div className="flex items-start gap-3 rounded-xl border border-slate-200/90 bg-[#F3F5F8] p-4 dark:border-slate-800 dark:bg-[#0F172A]">
              <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Stored Locally — Configure OneDrive in Settings to Sync
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  SOCA works 100% offline out-of-the-box using browser IndexedDB for photo
                  evidence and PowerPoint generation. Add your Microsoft Entra Client ID below when
                  ready to enable cloud archival.
                </p>
              </div>
            </div>
          )}

          {/* Entra Configuration Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Microsoft Entra (Azure AD) Application Client ID
              </label>
              <input
                type="text"
                value={settings.oneDriveClientId}
                onChange={(e) =>
                  onUpdateSettings({ oneDriveClientId: e.target.value })
                }
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Directory (Tenant) ID
              </label>
              <input
                type="text"
                value={settings.oneDriveTenantId}
                onChange={(e) =>
                  onUpdateSettings({ oneDriveTenantId: e.target.value })
                }
                placeholder="common"
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Use <code className="font-mono">common</code> for personal &amp; work accounts, or your org Tenant ID.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Target OneDrive Folder Path
              </label>
              <input
                type="text"
                value={settings.oneDriveFolderTemplate}
                onChange={(e) =>
                  onUpdateSettings({ oneDriveFolderTemplate: e.target.value })
                }
                placeholder="/SOCA_Audits/{Branch_Name}_{Date}/"
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
              />
              <p className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Preview: /{resolvedFolderPreview}/
              </p>
            </div>
          </div>

          {/* Redirect URI Copy Box & Setup Guide */}
          <div className="rounded-xl border border-slate-200/90 bg-[#F3F5F8] p-4 space-y-3 dark:border-slate-800 dark:bg-[#0F172A]">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <ShieldCheck className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
              Entra ID SPA Redirect URI (OAuth 2.0 PKCE)
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200">
                {redirectUri}
              </code>
              <button
                type="button"
                onClick={handleCopyRedirectUri}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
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
            <ol className="list-decimal space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/90 pt-4 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Uploads via{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">
                PUT /v1.0/me/drive/root:/{'{folder}'}/{'{file}'}:/content
              </code>
            </p>
            <button
              type="button"
              disabled={isConnectingOneDrive || !settings.oneDriveClientId.trim()}
              onClick={onConnectOneDrive}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#0F2942] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isConnectingOneDrive ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Cloud className="h-4 w-4" />
              )}
              {oneDriveSession ? 'Reconnect OneDrive' : 'Connect Microsoft OneDrive'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
