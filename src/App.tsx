import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  ClipboardCheck,
  Download,
  ListChecks,
  Loader2,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { ActiveAuditView } from './components/ActiveAuditView';
import { AuditSubmitModal } from './components/AuditSubmitModal';
import { DashboardView } from './components/DashboardView';
import { LoginScreen } from './components/LoginScreen';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallUI';
import { SettingsView } from './components/SettingsView';
import { TemplateManagerView } from './components/TemplateManagerView';
import { useAuditSubmit } from './hooks/useAuditSubmit';
import { AuthState, useAuth } from './hooks/useAuth';
import { useCloudAudits } from './hooks/useCloudAudits';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  buildSampleCompletedAudit,
  createBlankAudit,
  createDefaultTemplate,
  generateId,
} from './data/defaultTemplate';
import {
  AppSettings,
  AuditRecord,
  AuditTemplate,
  CapOverride,
  ItemResponse,
  NavView,
  OneDriveSession,
  PhotoEvidenceMeta,
  PptxDetailMode,
} from './types/soca';
import {
  compressImageFile,
  deletePhotoDataUrl,
  fetchAssetAsDataUrl,
  getPhotoDataUrl,
  getPhotosMap,
  savePhotoDataUrl,
} from './utils/mediaDb';
import {
  authenticateOneDrivePopup,
  loadOneDriveSession,
  resolveOneDriveFolderPath,
  saveOneDriveSession,
  uploadPhotoToOneDrive,
} from './utils/oneDrive';
import {
  exportOrShareAuditPackage,
  parseAndImportAuditPackage,
} from './utils/auditTransfer';
import { generateAuditExcel } from './utils/excelExport';
import { generateExecutivePptx } from './utils/pptxExport';
import { calculateAuditScore } from './utils/scoring';
import {
  loadActiveAuditId,
  loadAudits,
  loadSettings,
  loadTemplate,
  saveActiveAuditId,
  saveAudits,
  saveSettings,
  saveTemplate,
} from './utils/storage';

interface ToastMessage {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

const NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'audit', label: 'Active Audit', mobileLabel: 'Audit', icon: ClipboardCheck },
  { id: 'dashboard', label: 'Audit Summary', mobileLabel: 'Summary', icon: BarChart3 },
  { id: 'templates', label: 'Template Manager', mobileLabel: 'Templates', icon: ListChecks },
  { id: 'settings', label: 'Settings & Account', mobileLabel: 'Settings', icon: Settings },
];

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem('soca_theme_v1');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore storage errors
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'dark' ? '#0B1220' : '#0F2942');
    }
    try {
      window.localStorage.setItem('soca_theme_v1', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const auth = useAuth();

  if (!auth.authReady) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3F5F8] px-6 text-[#1E293B] dark:bg-[#0B1220] dark:text-slate-100">
        <div className="flex flex-col items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F2942] shadow-sm dark:bg-sky-500/20 dark:ring-1 dark:ring-sky-400/30">
            <span className="font-display text-lg font-extrabold tracking-tight text-white dark:text-sky-300">
              SOCA
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#0F2942] dark:text-sky-400" />
            <span>Checking company session…</span>
          </div>
        </div>
      </div>
    );
  }

  if (!auth.user || !auth.isVerified) {
    return <LoginScreen auth={auth} theme={theme} onToggleTheme={toggleTheme} />;
  }

  return (
    <AuthenticatedWorkspace
      auth={auth}
      theme={theme}
      setTheme={setTheme}
      toggleTheme={toggleTheme}
    />
  );
}

interface AuthenticatedWorkspaceProps {
  auth: AuthState;
  theme: 'light' | 'dark';
  setTheme: React.Dispatch<React.SetStateAction<'light' | 'dark'>>;
  toggleTheme: () => void;
}

function AuthenticatedWorkspace({
  auth,
  theme,
  setTheme,
  toggleTheme,
}: AuthenticatedWorkspaceProps) {
  const currentUserUid = auth.user?.uid ?? '';

  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadSettings();
    if (
      auth.displayName &&
      (!loaded.auditorName.trim() || loaded.auditorName.trim() === 'Elena Vance')
    ) {
      return { ...loaded, auditorName: auth.displayName };
    }
    return loaded;
  });
  const [template, setTemplate] = useState<AuditTemplate>(() => loadTemplate());
  const [audits, setAudits] = useState<AuditRecord[]>(() => {
    const existing = loadAudits();
    if (existing.length > 0) return existing;
    return [createBlankAudit(template, settings)];
  });
  const [activeAuditId, setActiveAuditId] = useState<string>(() => {
    const savedId = loadActiveAuditId();
    if (savedId && audits.some((a) => a.id === savedId)) return savedId;
    return audits[0]?.id ?? '';
  });

  const [activeView, setActiveView] = useState<NavView>('audit');
  const [pptxMode, setPptxMode] = useState<PptxDetailMode>('findings');
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [oneDriveSession, setOneDriveSession] = useState<OneDriveSession | null>(() =>
    loadOneDriveSession()
  );
  const [isConnectingOneDrive, setIsConnectingOneDrive] = useState(false);
  const [isSyncingPhotos, setIsSyncingPhotos] = useState(false);
  const [isExportingPptx, setIsExportingPptx] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [isTransferringFile, setIsTransferringFile] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('soca_sidebar_collapsed_v1') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'soca_sidebar_collapsed_v1',
        sidebarCollapsed ? 'true' : 'false'
      );
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const pwaInstall = usePWAInstall();

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, tone, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 4500);
  }, []);

  // Keep auditor name aligned with signed-in profile if it was still the default placeholder
  useEffect(() => {
    if (!auth.displayName) return;
    setSettings((prev) => {
      if (!prev.auditorName.trim() || prev.auditorName.trim() === 'Elena Vance') {
        return { ...prev, auditorName: auth.displayName };
      }
      return prev;
    });
  }, [auth.displayName]);

  // Firestore Team Branch Audits live sync
  const cloudAudits = useCloudAudits({
    user: auth.user,
    isVerified: auth.isVerified,
    authReady: auth.authReady,
    displayName: auth.displayName,
    onToast: showToast,
  });

  // Merge Firestore team audits + local audits (deduplicated by ID, newest first)
  const allAudits = useMemo(() => {
    const byId = new Map<string, AuditRecord>();

    for (const local of audits) {
      byId.set(local.id, local);
    }

    for (const cloud of cloudAudits.cloudAudits) {
      const local = byId.get(cloud.id);
      if (!local) {
        byId.set(cloud.id, cloud);
        continue;
      }

      // Colleague's cloud audit is always authoritative from Firestore
      if (cloud.authorUid && cloud.authorUid !== currentUserUid) {
        byId.set(cloud.id, cloud);
        continue;
      }

      // Author's own audit: prefer newer local edits if unsaved, while retaining cloud metadata
      const localTime = Date.parse(local.updatedAt || '') || 0;
      const cloudTime = Date.parse(cloud.updatedAt || '') || 0;
      if (localTime > cloudTime) {
        byId.set(cloud.id, {
          ...local,
          authorUid: local.authorUid ?? cloud.authorUid,
          authorName: local.authorName ?? cloud.authorName,
          cloudSavedAt: local.cloudSavedAt ?? cloud.cloudSavedAt,
        });
      } else {
        byId.set(cloud.id, cloud);
      }
    }

    return Array.from(byId.values()).sort((a, b) => {
      const timeA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const timeB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return timeB - timeA;
    });
  }, [audits, cloudAudits.cloudAudits, currentUserUid]);

  // Resolve current active audit safely across merged team + local audits
  const activeAudit = useMemo(() => {
    return allAudits.find((a) => a.id === activeAuditId) ?? allAudits[0];
  }, [allAudits, activeAuditId]);

  const isActiveAuditReadOnly = useMemo(
    () => Boolean(activeAudit?.authorUid && activeAudit.authorUid !== currentUserUid),
    [activeAudit?.authorUid, currentUserUid]
  );

  useEffect(() => {
    if (activeAudit && activeAudit.id !== activeAuditId) {
      setActiveAuditId(activeAudit.id);
    }
  }, [activeAudit, activeAuditId]);

  // Persist local settings, template, local drafts, and active audit selection
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveTemplate(template);
  }, [template]);

  useEffect(() => {
    saveAudits(audits);
  }, [audits]);

  useEffect(() => {
    if (activeAudit?.id) {
      saveActiveAuditId(activeAudit.id);
    }
  }, [activeAudit?.id]);

  // Hydrate photo thumbnails from IndexedDB whenever activeAudit photo IDs change
  const activePhotoIdsKey = useMemo(() => {
    if (!activeAudit) return '';
    const ids: string[] = [];
    Object.values(activeAudit.responses).forEach((resp) => {
      resp.photos.forEach((p) => ids.push(p.id));
    });
    return ids.join(',');
  }, [activeAudit]);

  useEffect(() => {
    if (!activePhotoIdsKey) return;
    let cancelled = false;
    const ids = activePhotoIdsKey.split(',').filter(Boolean);
    getPhotosMap(ids).then((loaded) => {
      if (!cancelled && Object.keys(loaded).length > 0) {
        setPhotoUrls((prev) => ({ ...prev, ...loaded }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activePhotoIdsKey]);

  // Auto-hydrate compressed cloud photos from Firestore when viewing a cloud-saved audit
  useEffect(() => {
    if (!activeAudit?.cloudSavedAt) return;
    let cancelled = false;
    cloudAudits.hydrateCloudAuditPhotos(activeAudit.id).then((loaded) => {
      if (!cancelled && Object.keys(loaded).length > 0) {
        setPhotoUrls((prev) => ({ ...prev, ...loaded }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAudit?.id, activeAudit?.cloudSavedAt, cloudAudits.hydrateCloudAuditPhotos]);

  const scoreSummary = useMemo(
    () => calculateAuditScore(activeAudit),
    [activeAudit]
  );

  // Phone-to-Laptop QR HTTPS Submit & Receive callbacks
  const handleAuditReceivedFromPhone = useCallback(
    (receivedAudit: AuditRecord, photos: Record<string, string>) => {
      if (Object.keys(photos).length > 0) {
        setPhotoUrls((prev) => ({ ...prev, ...photos }));
      }
      setAudits((prev) => {
        const exists = prev.some((a) => a.id === receivedAudit.id);
        if (exists) {
          return prev.map((a) => (a.id === receivedAudit.id ? receivedAudit : a));
        }
        return [receivedAudit, ...prev];
      });
      setActiveAuditId(receivedAudit.id);
    },
    []
  );

  const handleAuditMarkedSubmitted = useCallback(
    (auditId: string, code: string, submittedAt: string) => {
      setAudits((prev) =>
        prev.map((a) =>
          a.id === auditId
            ? { ...a, submittedAt, submittedCode: code }
            : a
        )
      );
    },
    []
  );

  const auditSubmit = useAuditSubmit({
    onAuditReceived: handleAuditReceivedFromPhone,
    onAuditMarkedSubmitted: handleAuditMarkedSubmitted,
    onToast: showToast,
  });

  // If the user arrived via scanning a laptop QR code (?submit=XXXX-XXXX), open the transfer sheet ready to submit
  useEffect(() => {
    if (auditSubmit.incomingSubmitCode) {
      setSubmitModalOpen(true);
    }
  }, [auditSubmit.incomingSubmitCode]);

  // Helper to ensure cloud photos are hydrated into IndexedDB + state before exports/sharing
  const ensureActiveCloudPhotosHydrated = useCallback(async (): Promise<Record<string, string>> => {
    if (!activeAudit?.cloudSavedAt) return photoUrls;
    const loaded = await cloudAudits.hydrateCloudAuditPhotos(activeAudit.id);
    if (Object.keys(loaded).length > 0) {
      const merged = { ...photoUrls, ...loaded };
      setPhotoUrls(merged);
      return merged;
    }
    return photoUrls;
  }, [activeAudit?.id, activeAudit?.cloudSavedAt, cloudAudits.hydrateCloudAuditPhotos, photoUrls]);

  const handleExportTransferFile = useCallback(
    async (preferNativeShare: boolean) => {
      setIsTransferringFile(true);
      try {
        const mergedPhotos = await ensureActiveCloudPhotosHydrated();
        const result = await exportOrShareAuditPackage(
          activeAudit,
          mergedPhotos,
          preferNativeShare
        );
        if (result.method === 'cancelled') return;
        const photoNote =
          result.photoCount > 0
            ? ` with ${result.photoCount} compressed photo${result.photoCount === 1 ? '' : 's'}`
            : '';
        showToast(
          result.method === 'shared'
            ? `Shared ${result.fileName}${photoNote}.`
            : `Downloaded ${result.fileName}${photoNote}.`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Could not create transfer file.',
          'error'
        );
      } finally {
        setIsTransferringFile(false);
      }
    },
    [activeAudit, ensureActiveCloudPhotosHydrated, showToast]
  );

  const handleImportTransferFile = useCallback(
    async (file: File) => {
      setIsTransferringFile(true);
      try {
        const { audit: importedAudit, photos, photoCount } =
          await parseAndImportAuditPackage(file);
        if (Object.keys(photos).length > 0) {
          setPhotoUrls((prev) => ({ ...prev, ...photos }));
        }
        setAudits((prev) => {
          const exists = prev.some((a) => a.id === importedAudit.id);
          if (exists) {
            return prev.map((a) => (a.id === importedAudit.id ? importedAudit : a));
          }
          return [importedAudit, ...prev];
        });
        setActiveAuditId(importedAudit.id);
        setSubmitModalOpen(false);
        setActiveView('dashboard');
        const photoNote =
          photoCount > 0
            ? ` and ${photoCount} evidence photo${photoCount === 1 ? '' : 's'}`
            : '';
        showToast(
          `Imported ${importedAudit.branchName.trim() || 'audit'}${photoNote}. Ready for review & export.`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Could not import transfer file.',
          'error'
        );
      } finally {
        setIsTransferringFile(false);
      }
    },
    [showToast]
  );

  // Mutate active audit cleanly (enforces author-only ownership & handles cloud-originated self-owned edits)
  const updateActiveAudit = useCallback(
    (updater: (current: AuditRecord) => AuditRecord) => {
      if (isActiveAuditReadOnly) {
        showToast(
          'This team audit is read-only. Duplicate it from Audit Summary to make your own editable copy.',
          'info'
        );
        return;
      }
      const nowIso = new Date().toISOString();
      setAudits((prev) => {
        const existsLocally = prev.some((a) => a.id === activeAudit.id);
        if (existsLocally) {
          return prev.map((a) =>
            a.id === activeAudit.id
              ? { ...updater(a), updatedAt: nowIso }
              : a
          );
        }
        // Editing author's own cloud-loaded audit on a fresh device: bring into local edits list
        return [{ ...updater(activeAudit), updatedAt: nowIso }, ...prev];
      });
    },
    [activeAudit, isActiveAuditReadOnly, showToast]
  );

  const handleUpdateAuditMeta = useCallback(
    (
      patch: Partial<
        Pick<
          AuditRecord,
          'branchName' | 'branchCode' | 'auditDate' | 'auditorName' | 'storeManager' | 'status'
        >
      >
    ) => {
      updateActiveAudit((curr) => ({ ...curr, ...patch }));
    },
    [updateActiveAudit]
  );

  const handleUpdateSelectedSections = useCallback(
    (sectionIds: string[]) => {
      if (sectionIds.length === 0) return;
      updateActiveAudit((curr) => ({
        ...curr,
        selectedSectionIds: sectionIds,
      }));
    },
    [updateActiveAudit]
  );

  const handleUpdateItemResponse = useCallback(
    (itemId: string, updater: (prev: ItemResponse) => ItemResponse) => {
      updateActiveAudit((curr) => {
        const existing: ItemResponse = curr.responses[itemId] ?? {
          score: null,
          isNA: false,
          notes: '',
          photos: [],
        };
        return {
          ...curr,
          responses: {
            ...curr.responses,
            [itemId]: updater(existing),
          },
        };
      });
    },
    [updateActiveAudit]
  );

  const handleUpdateCapOverride = useCallback(
    (itemId: string, patch: CapOverride) => {
      updateActiveAudit((curr) => ({
        ...curr,
        capOverrides: {
          ...curr.capOverrides,
          [itemId]: {
            ...(curr.capOverrides[itemId] ?? {}),
            ...patch,
          },
        },
      }));
    },
    [updateActiveAudit]
  );

  const handleUpdateCommendations = useCallback(
    (items: string[] | undefined) => {
      updateActiveAudit((curr) => ({
        ...curr,
        customCommendations: items,
      }));
    },
    [updateActiveAudit]
  );

  const handleUpdateFindings = useCallback(
    (items: string[] | undefined) => {
      updateActiveAudit((curr) => ({
        ...curr,
        customFindings: items,
      }));
    },
    [updateActiveAudit]
  );

  const uploadSinglePhotoToOneDrive = useCallback(
    async (
      auditRecord: AuditRecord,
      itemId: string,
      photo: PhotoEvidenceMeta,
      dataUrl: string,
      session: OneDriveSession
    ) => {
      const folderPath = resolveOneDriveFolderPath(
        settings.oneDriveFolderTemplate,
        auditRecord.branchName,
        auditRecord.auditDate
      );

      setAudits((prev) =>
        prev.map((a) => {
          if (a.id !== auditRecord.id) return a;
          const resp = a.responses[itemId];
          if (!resp) return a;
          return {
            ...a,
            responses: {
              ...a.responses,
              [itemId]: {
                ...resp,
                photos: resp.photos.map((p) =>
                  p.id === photo.id
                    ? { ...p, syncStatus: 'uploading', syncError: undefined }
                    : p
                ),
              },
            },
          };
        })
      );

      try {
        const uploaded = await uploadPhotoToOneDrive({
          accessToken: session.accessToken,
          folderPath,
          fileName: photo.fileName,
          dataUrl,
        });

        setAudits((prev) =>
          prev.map((a) => {
            if (a.id !== auditRecord.id) return a;
            const resp = a.responses[itemId];
            if (!resp) return a;
            return {
              ...a,
              responses: {
                ...a.responses,
                [itemId]: {
                  ...resp,
                  photos: resp.photos.map((p) =>
                    p.id === photo.id
                      ? {
                          ...p,
                          syncStatus: 'synced',
                          oneDriveUrl: uploaded.webUrl,
                          oneDrivePath: uploaded.path,
                          syncError: undefined,
                        }
                      : p
                  ),
                },
              },
            };
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'OneDrive upload failed.';
        setAudits((prev) =>
          prev.map((a) => {
            if (a.id !== auditRecord.id) return a;
            const resp = a.responses[itemId];
            if (!resp) return a;
            return {
              ...a,
              responses: {
                ...a.responses,
                [itemId]: {
                  ...resp,
                  photos: resp.photos.map((p) =>
                    p.id === photo.id
                      ? { ...p, syncStatus: 'error', syncError: msg }
                      : p
                  ),
                },
              },
            };
          })
        );
        showToast(msg, 'error');
      }
    },
    [settings.oneDriveFolderTemplate, showToast]
  );

  const handleAttachPhotos = useCallback(
    async (
      itemId: string,
      files: FileList | File[] | null,
      options?: { cropToSquare?: boolean }
    ) => {
      if (isActiveAuditReadOnly) return;
      if (!files || files.length === 0) return;

      const cropToSquare = Boolean(options?.cropToSquare);
      const fileArray = Array.from(files);
      const addedMetas: Array<{ meta: PhotoEvidenceMeta; dataUrl: string }> = [];

      for (let i = 0; i < fileArray.length; i += 1) {
        const file = fileArray[i];
        try {
          const dataUrl = await compressImageFile(
            file,
            cropToSquare ? 1080 : 1280,
            0.84,
            cropToSquare
          );
          const photoId = generateId('photo');
          await savePhotoDataUrl(photoId, dataUrl);

          const baseExt =
            file.name.toLowerCase().endsWith('.jpg') ||
            file.name.toLowerCase().endsWith('.jpeg')
              ? ''
              : '.jpg';
          const cleanName = `${activeAudit.branchCode || 'SOCA'}_${Date.now()}_${i + 1}_${file.name.replace(
            /[^a-zA-Z0-9._-]/g,
            '_'
          )}${baseExt}`;

          const meta: PhotoEvidenceMeta = {
            id: photoId,
            fileName: cleanName,
            caption: '',
            capturedAt: new Date().toISOString(),
            syncStatus: oneDriveSession ? 'uploading' : 'local',
          };

          addedMetas.push({ meta, dataUrl });
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'Could not process image file.',
            'error'
          );
        }
      }

      if (addedMetas.length === 0) return;

      setPhotoUrls((prev) => {
        const next = { ...prev };
        addedMetas.forEach(({ meta, dataUrl }) => {
          next[meta.id] = dataUrl;
        });
        return next;
      });

      handleUpdateItemResponse(itemId, (prev) => ({
        ...prev,
        photos: [...prev.photos, ...addedMetas.map((x) => x.meta)],
      }));

      if (oneDriveSession) {
        for (const entry of addedMetas) {
          void uploadSinglePhotoToOneDrive(
            activeAudit,
            itemId,
            entry.meta,
            entry.dataUrl,
            oneDriveSession
          );
        }
      } else {
        showToast(
          `${addedMetas.length} evidence photo${addedMetas.length === 1 ? '' : 's'} saved locally.`,
          'success'
        );
      }
    },
    [
      activeAudit,
      handleUpdateItemResponse,
      isActiveAuditReadOnly,
      oneDriveSession,
      showToast,
      uploadSinglePhotoToOneDrive,
    ]
  );

  const handleDeletePhoto = useCallback(
    async (itemId: string, photoId: string) => {
      if (isActiveAuditReadOnly) return;
      handleUpdateItemResponse(itemId, (prev) => ({
        ...prev,
        photos: prev.photos.filter((p) => p.id !== photoId),
      }));
      await deletePhotoDataUrl(photoId).catch(() => {});
      setPhotoUrls((prev) => {
        const copy = { ...prev };
        delete copy[photoId];
        return copy;
      });
    },
    [handleUpdateItemResponse, isActiveAuditReadOnly]
  );

  const handleRetryPhotoSync = useCallback(
    async (itemId: string, photoId: string) => {
      if (isActiveAuditReadOnly) return;
      if (!oneDriveSession) {
        showToast('Connect Microsoft OneDrive in Settings first.', 'error');
        return;
      }
      const photo = activeAudit.responses[itemId]?.photos.find((p) => p.id === photoId);
      if (!photo) return;
      let dataUrl: string | null =
        photoUrls[photoId] ?? (await getPhotoDataUrl(photoId));
      if (!dataUrl && photo.fallbackAssetUrl) {
        dataUrl = await fetchAssetAsDataUrl(photo.fallbackAssetUrl);
      }
      if (!dataUrl) {
        showToast('Local image data not found for upload.', 'error');
        return;
      }
      await uploadSinglePhotoToOneDrive(
        activeAudit,
        itemId,
        photo,
        dataUrl,
        oneDriveSession
      );
    },
    [
      activeAudit,
      isActiveAuditReadOnly,
      oneDriveSession,
      photoUrls,
      showToast,
      uploadSinglePhotoToOneDrive,
    ]
  );

  // Save an author-owned branch audit (+ compressed photos) to Firestore Team Cloud
  const handleSaveAuditToCloud = useCallback(
    async (targetId?: string) => {
      const target =
        (targetId ? allAudits.find((a) => a.id === targetId) : activeAudit) ?? activeAudit;
      if (!target) return;

      if (target.authorUid && target.authorUid !== currentUserUid) {
        showToast('Only the original auditor can save changes to this cloud audit.', 'error');
        return;
      }

      const targetScore =
        target.id === activeAudit.id ? scoreSummary : calculateAuditScore(target);
      const saved = await cloudAudits.saveAuditToCloud(target, targetScore, photoUrls);
      if (saved) {
        setAudits((prev) => {
          const exists = prev.some((a) => a.id === saved.id || a.id === target.id);
          if (exists) {
            return prev.map((a) => (a.id === target.id || a.id === saved.id ? saved : a));
          }
          return [saved, ...prev];
        });
        if (activeAuditId === target.id && saved.id !== target.id) {
          setActiveAuditId(saved.id);
        }
      }
    },
    [
      activeAudit,
      activeAuditId,
      allAudits,
      cloudAudits,
      currentUserUid,
      photoUrls,
      scoreSummary,
      showToast,
    ]
  );

  const handleFinishAndSaveToCloud = useCallback(() => {
    if (isActiveAuditReadOnly) {
      setActiveView('dashboard');
      return;
    }
    const completedAudit: AuditRecord = {
      ...activeAudit,
      status: 'completed',
      updatedAt: new Date().toISOString(),
    };
    setAudits((prev) => {
      const exists = prev.some((a) => a.id === completedAudit.id);
      if (exists) {
        return prev.map((a) => (a.id === completedAudit.id ? completedAudit : a));
      }
      return [completedAudit, ...prev];
    });
    setActiveView('dashboard');
    void (async () => {
      const completedScore = calculateAuditScore(completedAudit);
      const saved = await cloudAudits.saveAuditToCloud(
        completedAudit,
        completedScore,
        photoUrls
      );
      if (saved) {
        setAudits((prev) => prev.map((a) => (a.id === completedAudit.id ? saved : a)));
      }
    })();
  }, [activeAudit, cloudAudits, isActiveAuditReadOnly, photoUrls]);

  const handleStartNewAudit = useCallback(() => {
    const effectiveSettings: AppSettings = {
      ...settings,
      auditorName: settings.auditorName.trim() || auth.displayName,
    };
    const fresh = createBlankAudit(template, effectiveSettings);
    setAudits((prev) => [fresh, ...prev]);
    setActiveAuditId(fresh.id);
    setActiveView('audit');
    showToast('Started a new branch audit from the active template.', 'info');
  }, [auth.displayName, settings, showToast, template]);

  const handleLoadSampleAudit = useCallback(async () => {
    setIsLoadingSample(true);
    try {
      const effectiveSettings: AppSettings = {
        ...settings,
        auditorName: settings.auditorName.trim() || auth.displayName,
      };
      const { audit: sampleAudit, samplePhotos } =
        buildSampleCompletedAudit(effectiveSettings);
      const loadedUrls: Record<string, string> = {};

      for (const sp of samplePhotos) {
        const dataUrl = await fetchAssetAsDataUrl(sp.assetUrl);
        if (dataUrl) {
          await savePhotoDataUrl(sp.photoId, dataUrl);
          loadedUrls[sp.photoId] = dataUrl;
        }
      }

      if (Object.keys(loadedUrls).length > 0) {
        setPhotoUrls((prev) => ({ ...prev, ...loadedUrls }));
      }

      setAudits((prev) => {
        const filtered = prev.filter((a) => a.id !== sampleAudit.id);
        return [sampleAudit, ...filtered];
      });
      setActiveAuditId(sampleAudit.id);
      setActiveView('dashboard');
      showToast(
        'Loaded sample completed audit (Downtown Flagship Showroom) with 4 evidence photos.',
        'success'
      );
    } finally {
      setIsLoadingSample(false);
    }
  }, [auth.displayName, settings, showToast]);

  const handleDuplicateAudit = useCallback(
    (sourceId: string) => {
      const src = allAudits.find((a) => a.id === sourceId);
      if (!src) return;
      const now = new Date().toISOString();
      const copy: AuditRecord = {
        ...src,
        id: generateId('audit'),
        branchName: `${src.branchName || 'Branch'} (Copy)`,
        auditorName: settings.auditorName.trim() || auth.displayName,
        status: 'in_progress',
        isSample: false,
        submittedAt: undefined,
        submittedCode: undefined,
        authorUid: undefined,
        authorName: undefined,
        cloudSavedAt: undefined,
        createdAt: now,
        updatedAt: now,
        responses: JSON.parse(JSON.stringify(src.responses)),
        capOverrides: JSON.parse(JSON.stringify(src.capOverrides)),
      };
      setAudits((prev) => [copy, ...prev]);
      setActiveAuditId(copy.id);
      showToast('Created an editable copy under your account.', 'info');
    },
    [allAudits, auth.displayName, settings.auditorName, showToast]
  );

  const handleDeleteAudit = useCallback(
    async (targetId: string) => {
      const target = allAudits.find((a) => a.id === targetId);
      if (!target) return;

      if (target.authorUid && target.authorUid !== currentUserUid) {
        showToast('Only the original auditor can delete this saved branch audit.', 'error');
        return;
      }

      if (target.cloudSavedAt) {
        const deletedFromCloud = await cloudAudits.deleteCloudAudit(targetId);
        if (!deletedFromCloud) return;
      }

      setAudits((prev) => {
        const remaining = prev.filter((a) => a.id !== targetId);
        const remainingCombinedCount = allAudits.filter((a) => a.id !== targetId).length;
        if (remaining.length === 0 && remainingCombinedCount === 0) {
          const fresh = createBlankAudit(template, {
            ...settings,
            auditorName: settings.auditorName.trim() || auth.displayName,
          });
          setActiveAuditId(fresh.id);
          return [fresh];
        }
        if (activeAuditId === targetId) {
          const nextFallback = allAudits.find((a) => a.id !== targetId);
          if (nextFallback) setActiveAuditId(nextFallback.id);
        }
        return remaining;
      });

      if (!target.cloudSavedAt) {
        showToast('Local audit record deleted.', 'info');
      }
    },
    [
      activeAuditId,
      allAudits,
      auth.displayName,
      cloudAudits,
      currentUserUid,
      settings,
      showToast,
      template,
    ]
  );

  const handleExportPptx = useCallback(async () => {
    setIsExportingPptx(true);
    try {
      await ensureActiveCloudPhotosHydrated();
      const fileName = await generateExecutivePptx(activeAudit, settings, pptxMode);
      showToast(`Generated and downloaded ${fileName}`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate PowerPoint file.',
        'error'
      );
    } finally {
      setIsExportingPptx(false);
    }
  }, [activeAudit, ensureActiveCloudPhotosHydrated, settings, pptxMode, showToast]);

  const handleExportExcel = useCallback(async () => {
    setIsExportingExcel(true);
    try {
      await ensureActiveCloudPhotosHydrated();
      const fileName = await generateAuditExcel(activeAudit, settings);
      showToast(`Generated and downloaded ${fileName}`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate Excel workbook.',
        'error'
      );
    } finally {
      setIsExportingExcel(false);
    }
  }, [activeAudit, ensureActiveCloudPhotosHydrated, settings, showToast]);

  const handleConnectOneDrive = useCallback(async () => {
    setIsConnectingOneDrive(true);
    try {
      const session = await authenticateOneDrivePopup(settings);
      setOneDriveSession(session);
      showToast(`Connected to OneDrive as ${session.userDisplayName}.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'OneDrive authentication failed.',
        'error'
      );
    } finally {
      setIsConnectingOneDrive(false);
    }
  }, [settings, showToast]);

  const handleDisconnectOneDrive = useCallback(() => {
    saveOneDriveSession(null);
    setOneDriveSession(null);
    showToast('Disconnected from Microsoft OneDrive.', 'info');
  }, [showToast]);

  const handleSyncPendingPhotos = useCallback(async () => {
    if (!oneDriveSession) return;
    if (isActiveAuditReadOnly) {
      showToast('OneDrive sync is only available for your own editable audits.', 'info');
      return;
    }
    setIsSyncingPhotos(true);
    let syncedCount = 0;
    try {
      for (const section of activeAudit.sections) {
        for (const item of section.items) {
          const resp = activeAudit.responses[item.id];
          if (!resp) continue;
          for (const photo of resp.photos) {
            if (photo.syncStatus === 'synced') continue;
            let dataUrl: string | null =
              photoUrls[photo.id] ?? (await getPhotoDataUrl(photo.id));
            if (!dataUrl && photo.fallbackAssetUrl) {
              dataUrl = await fetchAssetAsDataUrl(photo.fallbackAssetUrl);
            }
            if (dataUrl) {
              await uploadSinglePhotoToOneDrive(
                activeAudit,
                item.id,
                photo,
                dataUrl,
                oneDriveSession
              );
              syncedCount += 1;
            }
          }
        }
      }
      showToast(
        syncedCount > 0
          ? `Synced ${syncedCount} photo${syncedCount === 1 ? '' : 's'} to OneDrive.`
          : 'All photos are already synced.',
        'success'
      );
    } finally {
      setIsSyncingPhotos(false);
    }
  }, [
    activeAudit,
    isActiveAuditReadOnly,
    oneDriveSession,
    photoUrls,
    showToast,
    uploadSinglePhotoToOneDrive,
  ]);

  const handleExportJsonBackup = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'SOCA — Store Operations Compliance Audit',
      settings,
      template,
      audits: allAudits,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SOCA_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded JSON backup.', 'success');
  }, [allAudits, settings, showToast, template]);

  const handleResetDefaultTemplate = useCallback(() => {
    const freshDefault = createDefaultTemplate();
    setTemplate(freshDefault);
    showToast('Restored official 13-section, 118-checkpoint compliance template.', 'info');
  }, [showToast]);

  const handleSendPasswordReset = useCallback(async () => {
    if (!auth.email) return;
    const ok = await auth.sendPasswordReset(auth.email);
    if (ok) {
      showToast(`Password reset link sent to ${auth.email}.`, 'success');
    } else if (auth.error) {
      showToast(auth.error, 'error');
    }
  }, [auth, showToast]);

  const statusTone =
    scoreSummary.status === 'Exemplary'
      ? 'text-emerald-700 dark:text-emerald-400'
      : scoreSummary.status === 'Compliant'
      ? 'text-amber-700 dark:text-amber-400'
      : scoreSummary.status === 'Action Required'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-600 dark:text-slate-400';

  const currentNavMeta =
    NAV_ITEMS.find((n) => n.id === activeView) ?? NAV_ITEMS[0];

  const isSavingActiveAudit =
    cloudAudits.saveProgress !== null &&
    cloudAudits.saveProgress.auditId === activeAudit.id;

  return (
    <div className="min-h-screen bg-[#F3F5F8] text-[#1E293B] dark:bg-[#0B1220] dark:text-slate-100 transition-colors duration-200">
      {/* Desktop Left Sidebar (Collapsible: 224px ↔ 64px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200/90 bg-[#FCFDFE] transition-[width] duration-200 ease-out dark:border-slate-800 dark:bg-[#131D2E] lg:flex ${
          sidebarCollapsed ? 'w-[64px]' : 'w-[224px]'
        }`}
      >
        <div
          className={`flex h-12 items-center border-b border-slate-200/90 dark:border-slate-800 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed && (
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F2942] dark:text-sky-300 whitespace-nowrap">
              SOCA
            </span>
          )}
          <div className="flex items-center gap-1">
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to Soft Daylight mode' : 'Switch to Dark Mode'}
                title={theme === 'dark' ? 'Switch to Soft Daylight' : 'Switch to Dark Mode'}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-amber-300 dark:hover:bg-slate-700 transition-colors"
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/90 bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <nav
          className={`flex-1 space-y-1 overflow-y-auto ${sidebarCollapsed ? 'p-2' : 'p-2.5'}`}
          aria-label="Primary navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`flex w-full h-9 items-center rounded-lg text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } ${
                  isActive
                    ? 'bg-[#0F2942] text-white dark:bg-sky-500/18 dark:text-sky-200 dark:ring-1 dark:ring-inset dark:ring-sky-400/30'
                    : 'text-slate-600 hover:bg-[#EEF2F6] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Phone-to-Laptop QR Submit / Receive & Install App Triggers */}
        <div className={`${sidebarCollapsed ? 'px-2 pb-2' : 'px-2.5 pb-2.5'} space-y-1.5`}>
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Soft Daylight mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Switch to Soft Daylight' : 'Switch to Dark Mode'}
              className="flex h-9 w-full items-center justify-center rounded-lg border border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-amber-300 dark:hover:bg-slate-700 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubmitModalOpen(true)}
            title={sidebarCollapsed ? 'Receive / Submit (QR)' : undefined}
            aria-label="Receive / Submit (QR)"
            className={`flex w-full h-9 items-center rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
              sidebarCollapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3'
            } ${
              auditSubmit.receiveStatus === 'received'
                ? 'border-emerald-300/90 bg-emerald-50/75 text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-200 dark:hover:bg-emerald-950/60'
                : auditSubmit.receiveStatus === 'waiting' || auditSubmit.receiveStatus === 'receiving'
                ? 'border-sky-300/90 bg-sky-50/75 text-[#0F2942] hover:bg-sky-100/80 dark:border-sky-800/70 dark:bg-sky-950/35 dark:text-sky-200 dark:hover:bg-sky-950/60'
                : 'border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {auditSubmit.receiveStatus === 'receiving' ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0F2942] dark:text-sky-400" />
              ) : (
                <QrCode className="h-4 w-4 shrink-0 text-[#0F2942] dark:text-sky-400" />
              )}
              {!sidebarCollapsed && (
                <span className="truncate">
                  {auditSubmit.receiveStatus === 'received'
                    ? 'Audit Received'
                    : auditSubmit.receiveStatus === 'receiving'
                    ? 'Receiving Audit…'
                    : auditSubmit.receiveStatus === 'waiting'
                    ? 'Receive QR Active'
                    : 'Receive / Submit'}
                </span>
              )}
            </span>
            {!sidebarCollapsed &&
              auditSubmit.formattedReceiveCode &&
              auditSubmit.receiveStatus === 'waiting' && (
                <span className="font-mono text-[11px] opacity-80 tabular-nums shrink-0">
                  {auditSubmit.formattedReceiveCode.slice(0, 4)}
                </span>
              )}
          </button>

          <PWAInstallButton
            pwa={pwaInstall}
            variant="sidebar"
            collapsed={sidebarCollapsed}
            onInstalled={() => showToast('SOCA installed! Launch it anytime from your home screen.', 'success')}
          />
        </div>

        {/* Active Audit Quick Snapshot */}
        {!sidebarCollapsed && (
          <div className="border-t border-slate-200/90 px-3.5 py-2.5 space-y-1 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isActiveAuditReadOnly ? 'Viewing Team Audit' : 'Current Inspection'}
            </p>
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {activeAudit.branchName.trim() || 'Untitled Branch'}
            </p>
            <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
              <span className="font-bold text-[#0F2942] dark:text-sky-300">
                {scoreSummary.totalWeightedScore.toFixed(1)}%
              </span>
              <span className={statusTone}>{scoreSummary.status}</span>
            </div>
            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {scoreSummary.checkedItems}/{scoreSummary.totalItems} items ·{' '}
              {scoreSummary.selectedSectionCount}/{scoreSummary.totalSectionCount} sec
            </p>
          </div>
        )}

        {/* Signed-in Company Account Footer */}
        <div
          className={`flex items-center border-t border-slate-200/90 dark:border-slate-800 ${
            sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-3.5 py-2.5'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {auth.displayName}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {auth.email}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={() => void auth.signOutUser()}
            title={`Sign out (${auth.email})`}
            aria-label="Sign out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-[#F3F5F8] text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-red-900/70 dark:hover:bg-red-950/40 dark:hover:text-red-300 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div
        className={`flex min-h-screen flex-col transition-[padding] duration-200 ease-out ${
          sidebarCollapsed ? 'lg:pl-[64px]' : 'lg:pl-[224px]'
        }`}
      >
        {/* Compact Sticky Top Bar (48px on PC, 56px on Mobile) */}
        <header className="sticky top-0 z-20 flex h-14 lg:h-12 items-center justify-between gap-3 border-b border-slate-200/90 bg-[#FCFDFE]/92 px-4 backdrop-blur-md dark:border-slate-800 dark:bg-[#131D2E]/92 lg:px-5">
          {/* Left: Brand on mobile / Section title + active branch breadcrumb on desktop */}
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F2942] dark:text-sky-300 lg:hidden whitespace-nowrap shrink-0">
              SOCA
            </span>
            <span className="text-slate-300 dark:text-slate-700 lg:hidden" aria-hidden="true">
              /
            </span>
            <h1 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {currentNavMeta.label}
            </h1>
            <span
              className="hidden lg:inline text-slate-300 dark:text-slate-700"
              aria-hidden="true"
            >
              /
            </span>
            <span className="hidden lg:inline truncate text-xs font-medium text-slate-500 dark:text-slate-400 max-w-[320px]">
              {activeAudit.branchName.trim() || 'Untitled Branch'}
              {activeAudit.branchCode.trim() ? ` (${activeAudit.branchCode.trim()})` : ''}
            </span>
          </div>

          {/* Right: Live Weighted Compliance Metric Strip + Primary Export */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="flex min-h-[40px] lg:min-h-[34px] items-center gap-1.5 sm:gap-2 rounded-lg px-2 py-1 text-right hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors focus:outline-none whitespace-nowrap"
              title="Open Audit Summary"
            >
              <span className="font-mono text-base font-bold text-[#0F2942] dark:text-sky-300 tabular-nums lg:text-[15px]">
                {scoreSummary.totalWeightedScore.toFixed(1)}%
              </span>
              <span className={`hidden sm:inline text-xs font-semibold ${statusTone}`}>
                {scoreSummary.status}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                {scoreSummary.checkedItems}/{scoreSummary.totalItems}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubmitModalOpen(true)}
              aria-label="Submit Audit to Laptop"
              title="Submit Audit to Laptop"
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 lg:hidden ${
                activeAudit.submittedAt
                  ? 'border-emerald-300/90 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {auditSubmit.isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F2942] dark:text-sky-400 shrink-0" />
                  <span>Sending</span>
                </>
              ) : (
                <>
                  <QrCode className="h-4 w-4 text-[#0F2942] dark:text-sky-400 shrink-0" />
                  <span className="hidden sm:inline">
                    {activeAudit.submittedAt ? 'Submitted' : 'Submit'}
                  </span>
                </>
              )}
            </button>

            <PWAInstallButton
              pwa={pwaInstall}
              variant="topbar"
              onInstalled={() => showToast('SOCA installed! Launch it anytime from your home screen.', 'success')}
            />

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Soft Daylight mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Switch to Soft Daylight' : 'Switch to Dark Mode'}
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-amber-300 dark:hover:bg-slate-700 transition-colors lg:hidden"
            >
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            <button
              type="button"
              disabled={isExportingPptx}
              onClick={handleExportPptx}
              className="hidden md:inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F2942] px-3 py-1 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isExportingPptx ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Export .pptx
            </button>
          </div>
        </header>

        {/* Active View Workspace — Full-Width Fluid Canvas on PC */}
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-4 pb-28 sm:px-5 lg:px-5 lg:py-3.5 lg:pb-8">
          {activeView === 'audit' && (
            <ActiveAuditView
              audit={activeAudit}
              scoreSummary={scoreSummary}
              photoUrls={photoUrls}
              oneDriveSession={oneDriveSession}
              isReadOnly={isActiveAuditReadOnly}
              isSavingToCloud={isSavingActiveAudit}
              cloudSaveLabel={
                isSavingActiveAudit ? cloudAudits.saveProgress?.label ?? null : null
              }
              onSaveToCloud={() => handleSaveAuditToCloud(activeAudit.id)}
              onUpdateAuditMeta={handleUpdateAuditMeta}
              onUpdateSelectedSections={handleUpdateSelectedSections}
              onUpdateItemResponse={handleUpdateItemResponse}
              onAttachPhotos={handleAttachPhotos}
              onDeletePhoto={handleDeletePhoto}
              onRetryPhotoSync={handleRetryPhotoSync}
              onStartNewAudit={handleStartNewAudit}
              onGoToSummary={() => setActiveView('dashboard')}
              onFinishAndSave={handleFinishAndSaveToCloud}
            />
          )}

          {activeView === 'dashboard' && (
            <DashboardView
              audit={activeAudit}
              allAudits={allAudits}
              currentUserUid={currentUserUid}
              isReadOnly={isActiveAuditReadOnly}
              isLoadingCloud={cloudAudits.isLoadingCloud}
              isHydratingPhotos={cloudAudits.hydratingAuditId === activeAudit.id}
              cloudError={cloudAudits.cloudError}
              savingAuditId={cloudAudits.saveProgress?.auditId ?? null}
              saveProgressLabel={cloudAudits.saveProgress?.label ?? null}
              deletingAuditId={cloudAudits.deletingAuditId}
              scoreSummary={scoreSummary}
              photoUrls={photoUrls}
              pptxMode={pptxMode}
              onChangePptxMode={setPptxMode}
              isExportingPptx={isExportingPptx}
              isExportingExcel={isExportingExcel}
              isLoadingSample={isLoadingSample}
              onSaveToCloud={handleSaveAuditToCloud}
              onExportPptx={handleExportPptx}
              onExportExcel={handleExportExcel}
              onLoadSampleAudit={handleLoadSampleAudit}
              onSelectAudit={(id) => setActiveAuditId(id)}
              onDeleteAudit={(id) => void handleDeleteAudit(id)}
              onDuplicateAudit={handleDuplicateAudit}
              onStartNewAudit={handleStartNewAudit}
              onGoToActiveAudit={() => setActiveView('audit')}
              onUpdateCapOverride={handleUpdateCapOverride}
              onUpdateCommendations={handleUpdateCommendations}
              onUpdateFindings={handleUpdateFindings}
            />
          )}

          {activeView === 'templates' && (
            <TemplateManagerView
              template={template}
              onUpdateTemplate={setTemplate}
              onResetDefaultTemplate={handleResetDefaultTemplate}
              onStartAuditWithTemplate={handleStartNewAudit}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settings={settings}
              theme={theme}
              onSetTheme={setTheme}
              activeAudit={activeAudit}
              allAuditsCount={allAudits.length}
              pendingLocalPhotosCount={scoreSummary.localPhotos}
              oneDriveSession={oneDriveSession}
              isConnectingOneDrive={isConnectingOneDrive}
              isSyncingPhotos={isSyncingPhotos}
              onUpdateSettings={(patch) =>
                setSettings((prev) => ({ ...prev, ...patch }))
              }
              onConnectOneDrive={handleConnectOneDrive}
              onDisconnectOneDrive={handleDisconnectOneDrive}
              onSyncPendingPhotos={handleSyncPendingPhotos}
              onExportJsonBackup={handleExportJsonBackup}
              pwa={pwaInstall}
              onAppInstalled={() => showToast('SOCA installed! Launch it anytime from your home screen.', 'success')}
              userDisplayName={auth.displayName}
              userEmail={auth.email}
              onSignOut={auth.signOutUser}
              onSendPasswordReset={handleSendPasswordReset}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (natural thumb zone, eye-comfort frosted surface) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-[#FCFDFE]/94 backdrop-blur-md pb-safe dark:border-slate-800 dark:bg-[#131D2E]/94 lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="grid h-16 grid-cols-4 items-center px-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`flex h-full min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors ${
                  isActive
                    ? 'text-[#0F2942] dark:text-sky-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-xl transition-colors ${
                    isActive
                      ? 'bg-[#0F2942]/10 dark:bg-sky-400/18'
                      : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" />
                </span>
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Phone-to-Laptop QR Submit & Receive Modal / Mobile Bottom Sheet */}
      <AuditSubmitModal
        isOpen={submitModalOpen}
        onClose={() => setSubmitModalOpen(false)}
        user={auditSubmit.user}
        authReady={auditSubmit.authReady}
        isSigningIn={auditSubmit.isSigningIn}
        onSignIn={auditSubmit.signInWithGoogle}
        onSignOut={auditSubmit.signOutUser}
        receiveCode={auditSubmit.receiveCode}
        formattedReceiveCode={auditSubmit.formattedReceiveCode}
        receiveStatus={auditSubmit.receiveStatus}
        lastReceived={auditSubmit.lastReceived}
        recentSubmissions={auditSubmit.recentSubmissions}
        importingCode={auditSubmit.importingCode}
        onCreateReceiveQr={auditSubmit.createReceiveQrSession}
        onClearReceiveSession={auditSubmit.clearReceiveSession}
        onImportCloudSubmission={auditSubmit.importCloudSubmission}
        onDeleteCloudSubmission={auditSubmit.deleteCloudSubmission}
        onOpenAuditSummary={() => setActiveView('dashboard')}
        isSubmitting={auditSubmit.isSubmitting}
        submitProgress={auditSubmit.submitProgress}
        lastSubmittedCode={auditSubmit.lastSubmittedCode}
        incomingSubmitCode={auditSubmit.incomingSubmitCode}
        onDismissIncomingSubmitCode={auditSubmit.dismissIncomingSubmitCode}
        onSubmitAuditToCode={(rawCode) =>
          auditSubmit.submitAuditToCode(rawCode, activeAudit, scoreSummary, photoUrls)
        }
        activeBranchLabel={activeAudit.branchName.trim() || 'Current Store Inspection'}
        activeAuditSummaryLine={`${scoreSummary.checkedItems}/${scoreSummary.totalItems} items · ${scoreSummary.totalWeightedScore.toFixed(1)}%`}
        activePhotoCount={scoreSummary.totalPhotos}
        activeSubmittedAt={activeAudit.submittedAt}
        isTransferringFile={isTransferringFile}
        onExportTransferFile={handleExportTransferFile}
        onImportTransferFile={handleImportTransferFile}
        error={auditSubmit.error}
        onClearError={auditSubmit.clearError}
      />

      {/* Offline Mode Indicator */}
      <OfflineBanner />

      {/* Non-blocking Toast Banner */}
      {toast && (
        <div
          role="status"
          className={`fixed right-4 bottom-24 z-50 flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3 text-xs font-medium shadow-lg lg:bottom-6 ${
            toast.tone === 'error'
              ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800/80 dark:bg-red-950/95 dark:text-red-200'
              : toast.tone === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800/80 dark:bg-emerald-950/95 dark:text-emerald-200'
              : 'border-slate-300 bg-[#FCFDFE] text-slate-900 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-100'
          }`}
        >
          <span className="flex-1 leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-current opacity-60 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
