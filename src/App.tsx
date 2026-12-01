import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ClipboardCheck,
  Download,
  ListChecks,
  Loader2,
  Moon,
  QrCode,
  Settings,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { ActiveAuditView } from './components/ActiveAuditView';
import { DashboardView } from './components/DashboardView';
import { DeviceSyncModal } from './components/DeviceSyncModal';
import { SettingsView } from './components/SettingsView';
import { TemplateManagerView } from './components/TemplateManagerView';
import { useDeviceSync } from './hooks/useDeviceSync';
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
  { id: 'settings', label: 'Settings & OneDrive', mobileLabel: 'Settings', icon: Settings },
];

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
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
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const lastRemoteAuditStampRef = useRef<string>('');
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
    try {
      window.localStorage.setItem('soca_theme_v1', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, tone, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 4000);
  }, []);

  // Resolve current active audit safely
  const activeAudit = useMemo(() => {
    return audits.find((a) => a.id === activeAuditId) ?? audits[0];
  }, [audits, activeAuditId]);

  useEffect(() => {
    if (activeAudit && activeAudit.id !== activeAuditId) {
      setActiveAuditId(activeAudit.id);
    }
  }, [activeAudit, activeAuditId]);

  // Persist to localStorage automatically on state changes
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

  const scoreSummary = useMemo(
    () => calculateAuditScore(activeAudit),
    [activeAudit]
  );

  // Live Phone-to-Laptop Sync callbacks (echo-free)
  const handleReceiveRemoteAudit = useCallback((remoteAudit: AuditRecord) => {
    lastRemoteAuditStampRef.current = `${remoteAudit.id}::${remoteAudit.updatedAt}`;
    setAudits((prev) => {
      const exists = prev.some((a) => a.id === remoteAudit.id);
      if (exists) {
        return prev.map((a) => (a.id === remoteAudit.id ? remoteAudit : a));
      }
      return [remoteAudit, ...prev];
    });
    setActiveAuditId(remoteAudit.id);
  }, []);

  const handleReceiveRemotePhoto = useCallback((photoId: string, dataUrl: string) => {
    setPhotoUrls((prev) => {
      if (prev[photoId] === dataUrl) return prev;
      return { ...prev, [photoId]: dataUrl };
    });
  }, []);

  const handleRemotePhotoDeleted = useCallback((photoId: string) => {
    setPhotoUrls((prev) => {
      if (!(photoId in prev)) return prev;
      const copy = { ...prev };
      delete copy[photoId];
      return copy;
    });
  }, []);

  const deviceSync = useDeviceSync({
    activeAudit,
    photoUrls,
    onReceiveRemoteAudit: handleReceiveRemoteAudit,
    onReceiveRemotePhoto: handleReceiveRemotePhoto,
    onRemotePhotoDeleted: handleRemotePhotoDeleted,
    onToast: showToast,
  });

  // If the user arrived via scanning a laptop QR code (?pair=XXXX-XXXX), open the sync sheet ready to connect
  useEffect(() => {
    if (deviceSync.incomingPairCode) {
      setSyncModalOpen(true);
    }
  }, [deviceSync.incomingPairCode]);

  // Stream local audit edits automatically to the paired device while avoiding remote echo loops
  useEffect(() => {
    if (!deviceSync.isPairedSession || !activeAudit) return;
    const stamp = `${activeAudit.id}::${activeAudit.updatedAt}`;
    if (stamp === lastRemoteAuditStampRef.current) return;
    deviceSync.pushAuditUpdate(activeAudit);
  }, [activeAudit, deviceSync.isPairedSession, deviceSync.pushAuditUpdate]);

  const handleExportTransferFile = useCallback(
    async (preferNativeShare: boolean) => {
      setIsTransferringFile(true);
      try {
        const result = await exportOrShareAuditPackage(
          activeAudit,
          photoUrls,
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
    [activeAudit, photoUrls, showToast]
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
        setSyncModalOpen(false);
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

  // Mutate active audit cleanly
  const updateActiveAudit = useCallback(
    (updater: (current: AuditRecord) => AuditRecord) => {
      setAudits((prev) =>
        prev.map((a) =>
          a.id === activeAudit.id
            ? { ...updater(a), updatedAt: new Date().toISOString() }
            : a
        )
      );
    },
    [activeAudit.id]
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
    async (itemId: string, files: FileList | null) => {
      if (!files || files.length === 0) return;

      const addedMetas: Array<{ meta: PhotoEvidenceMeta; dataUrl: string }> = [];

      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        try {
          const dataUrl = await compressImageFile(file);
          const photoId = generateId('photo');
          await savePhotoDataUrl(photoId, dataUrl);

          const baseExt = file.name.toLowerCase().endsWith('.jpg') || file.name.toLowerCase().endsWith('.jpeg')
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

      // Automatically transfer compressed photos to paired device if Live Sync is active
      if (deviceSync.isPairedSession) {
        addedMetas.forEach(({ meta, dataUrl }) => {
          deviceSync.syncUploadedPhoto(meta.id, dataUrl);
        });
      }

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
          deviceSync.isPairedSession
            ? `${addedMetas.length} photo${addedMetas.length === 1 ? '' : 's'} saved & sending to paired device.`
            : `${addedMetas.length} evidence photo${addedMetas.length === 1 ? '' : 's'} saved locally.`,
          'success'
        );
      }
    },
    [
      activeAudit,
      deviceSync.isPairedSession,
      deviceSync.syncUploadedPhoto,
      handleUpdateItemResponse,
      oneDriveSession,
      showToast,
      uploadSinglePhotoToOneDrive,
    ]
  );

  const handleDeletePhoto = useCallback(
    async (itemId: string, photoId: string) => {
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
      if (deviceSync.isPairedSession) {
        void deviceSync.syncDeletedPhoto(photoId);
      }
    },
    [deviceSync.isPairedSession, deviceSync.syncDeletedPhoto, handleUpdateItemResponse]
  );

  const handleRetryPhotoSync = useCallback(
    async (itemId: string, photoId: string) => {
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
    [activeAudit, oneDriveSession, photoUrls, showToast, uploadSinglePhotoToOneDrive]
  );

  const handleStartNewAudit = useCallback(() => {
    const fresh = createBlankAudit(template, settings);
    setAudits((prev) => [fresh, ...prev]);
    setActiveAuditId(fresh.id);
    setActiveView('audit');
    showToast('Started a new branch audit from the active template.', 'info');
  }, [settings, showToast, template]);

  const handleLoadSampleAudit = useCallback(async () => {
    setIsLoadingSample(true);
    try {
      const { audit: sampleAudit, samplePhotos } = buildSampleCompletedAudit(settings);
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
  }, [settings, showToast]);

  const handleDuplicateAudit = useCallback(
    (sourceId: string) => {
      const src = audits.find((a) => a.id === sourceId);
      if (!src) return;
      const now = new Date().toISOString();
      const copy: AuditRecord = {
        ...src,
        id: generateId('audit'),
        branchName: `${src.branchName || 'Branch'} (Copy)`,
        status: 'in_progress',
        isSample: false,
        createdAt: now,
        updatedAt: now,
        responses: JSON.parse(JSON.stringify(src.responses)),
        capOverrides: JSON.parse(JSON.stringify(src.capOverrides)),
      };
      setAudits((prev) => [copy, ...prev]);
      setActiveAuditId(copy.id);
      showToast('Duplicated audit record.', 'info');
    },
    [audits, showToast]
  );

  const handleDeleteAudit = useCallback(
    (targetId: string) => {
      setAudits((prev) => {
        if (prev.length <= 1) return prev;
        const remaining = prev.filter((a) => a.id !== targetId);
        if (activeAuditId === targetId && remaining[0]) {
          setActiveAuditId(remaining[0].id);
        }
        return remaining;
      });
      showToast('Audit record deleted.', 'info');
    },
    [activeAuditId, showToast]
  );

  const handleExportPptx = useCallback(async () => {
    setIsExportingPptx(true);
    try {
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
  }, [activeAudit, settings, pptxMode, showToast]);

  const handleExportExcel = useCallback(async () => {
    setIsExportingExcel(true);
    try {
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
  }, [activeAudit, settings, showToast]);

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
  }, [activeAudit, oneDriveSession, photoUrls, showToast, uploadSinglePhotoToOneDrive]);

  const handleExportJsonBackup = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'SOCA — Store Operations Compliance Audit',
      settings,
      template,
      audits,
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
  }, [audits, settings, showToast, template]);

  const handleResetDefaultTemplate = useCallback(() => {
    const freshDefault = createDefaultTemplate();
    setTemplate(freshDefault);
    showToast('Restored official 13-section, 118-checkpoint compliance template.', 'info');
  }, [showToast]);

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

  return (
    <div className="min-h-screen bg-[#F3F5F8] text-[#1E293B] dark:bg-[#0B1220] dark:text-slate-100 transition-colors duration-200">
      {/* Desktop Left Sidebar (256px) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[256px] flex-col border-r border-slate-200/90 bg-[#FCFDFE] dark:border-slate-800 dark:bg-[#131D2E] lg:flex">
        <div className="flex h-16 items-center justify-between border-b border-slate-200/90 px-6 dark:border-slate-800">
          <span className="font-display text-xl font-extrabold tracking-tight text-[#0F2942] dark:text-sky-300 whitespace-nowrap">
            SOCA
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Soft Daylight mode' : 'Switch to Dark Mode'}
            title={theme === 'dark' ? 'Switch to Soft Daylight' : 'Switch to Dark Mode'}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-amber-300 dark:hover:bg-slate-700 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 p-3.5" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#0F2942] text-white dark:bg-sky-500/18 dark:text-sky-200 dark:ring-1 dark:ring-inset dark:ring-sky-400/30'
                    : 'text-slate-600 hover:bg-[#EEF2F6] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Live Phone-to-Laptop Sync Trigger */}
        <div className="px-3.5 pb-3">
          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            className={`flex w-full min-h-[46px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              deviceSync.status === 'connected'
                ? 'border-emerald-300/90 bg-emerald-50/75 text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-200 dark:hover:bg-emerald-950/60'
                : deviceSync.status === 'waiting' || deviceSync.status === 'reconnecting'
                ? 'border-amber-300/90 bg-amber-50/75 text-amber-900 hover:bg-amber-100/80 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200 dark:hover:bg-amber-950/60'
                : 'border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {deviceSync.status === 'connected' ? (
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
              ) : deviceSync.status === 'waiting' || deviceSync.status === 'reconnecting' ? (
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
              ) : (
                <Smartphone className="h-4 w-4 shrink-0 text-[#0F2942] dark:text-sky-400" />
              )}
              <span className="truncate">
                {deviceSync.status === 'connected'
                  ? 'Phone Paired · Live'
                  : deviceSync.status === 'waiting'
                  ? 'Waiting for Phone'
                  : deviceSync.status === 'reconnecting'
                  ? 'Reconnecting…'
                  : 'Pair Phone (Live)'}
              </span>
            </span>
            {deviceSync.formattedCode ? (
              <span className="font-mono text-[11px] opacity-80 tabular-nums shrink-0">
                {deviceSync.formattedCode.slice(0, 4)}
              </span>
            ) : (
              <QrCode className="h-3.5 w-3.5 opacity-70 shrink-0" />
            )}
          </button>
        </div>

        {/* Active Audit Quick Snapshot at Sidebar Bottom */}
        <div className="border-t border-slate-200/90 p-4 space-y-2 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Current Inspection
          </p>
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {activeAudit.branchName.trim() || 'Untitled Branch'}
          </p>
          <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
            <span className="font-bold text-[#0F2942] dark:text-sky-300">
              {scoreSummary.totalWeightedScore.toFixed(1)}%
            </span>
            <span className={statusTone}>{scoreSummary.status}</span>
          </div>
          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {scoreSummary.checkedItems} / {scoreSummary.totalItems} items ·{' '}
            {scoreSummary.selectedSectionCount}/{scoreSummary.totalSectionCount} sections
          </p>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="lg:pl-[256px] flex min-h-screen flex-col">
        {/* Compact Sticky Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 lg:h-16 items-center justify-between gap-3 border-b border-slate-200/90 bg-[#FCFDFE]/92 px-4 backdrop-blur-md dark:border-slate-800 dark:bg-[#131D2E]/92 lg:px-8">
          {/* Left: Brand on mobile / Section title on desktop */}
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F2942] dark:text-sky-300 lg:hidden whitespace-nowrap shrink-0">
              SOCA
            </span>
            <span className="text-slate-300 dark:text-slate-700 lg:hidden" aria-hidden="true">
              /
            </span>
            <h1 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100 lg:text-base">
              {currentNavMeta.label}
            </h1>
          </div>

          {/* Center/Right: Live Weighted Compliance Metric Strip + Eye-Comfort Toggle */}
          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('dashboard')}
              className="flex min-h-[40px] items-center gap-1.5 sm:gap-2 rounded-xl px-2 py-1 text-right hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors focus:outline-none whitespace-nowrap"
              title="Open Audit Summary"
            >
              <span className="font-mono text-base font-bold text-[#0F2942] dark:text-sky-300 tabular-nums lg:text-lg">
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
              onClick={() => setSyncModalOpen(true)}
              aria-label="Phone-to-Laptop Live Sync"
              title="Phone-to-Laptop Live Sync"
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 lg:hidden ${
                deviceSync.status === 'connected'
                  ? 'border-emerald-300/90 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : deviceSync.status === 'waiting' || deviceSync.status === 'reconnecting'
                  ? 'border-amber-300/90 bg-amber-50/80 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-slate-200/90 bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {deviceSync.status === 'connected' ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                  <span>Live</span>
                </>
              ) : deviceSync.status === 'reconnecting' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Sync</span>
                </>
              ) : (
                <>
                  <QrCode className="h-4 w-4 text-[#0F2942] dark:text-sky-400 shrink-0" />
                  <span className="hidden sm:inline">Pair</span>
                </>
              )}
            </button>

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
              className="hidden md:inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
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

        {/* Active View Workspace */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-28 sm:px-6 lg:px-8 lg:py-7 lg:pb-12">
          {activeView === 'audit' && (
            <ActiveAuditView
              audit={activeAudit}
              scoreSummary={scoreSummary}
              photoUrls={photoUrls}
              oneDriveSession={oneDriveSession}
              onUpdateAuditMeta={handleUpdateAuditMeta}
              onUpdateSelectedSections={handleUpdateSelectedSections}
              onUpdateItemResponse={handleUpdateItemResponse}
              onAttachPhotos={handleAttachPhotos}
              onDeletePhoto={handleDeletePhoto}
              onRetryPhotoSync={handleRetryPhotoSync}
              onStartNewAudit={handleStartNewAudit}
              onGoToSummary={() => setActiveView('dashboard')}
            />
          )}

          {activeView === 'dashboard' && (
            <DashboardView
              audit={activeAudit}
              allAudits={audits}
              scoreSummary={scoreSummary}
              photoUrls={photoUrls}
              pptxMode={pptxMode}
              onChangePptxMode={setPptxMode}
              isExportingPptx={isExportingPptx}
              isExportingExcel={isExportingExcel}
              isLoadingSample={isLoadingSample}
              onExportPptx={handleExportPptx}
              onExportExcel={handleExportExcel}
              onLoadSampleAudit={handleLoadSampleAudit}
              onSelectAudit={(id) => setActiveAuditId(id)}
              onDeleteAudit={handleDeleteAudit}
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
              allAuditsCount={audits.length}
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

      {/* Phone-to-Laptop Live Sync Modal / Mobile Bottom Sheet */}
      <DeviceSyncModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        status={deviceSync.status}
        role={deviceSync.role}
        code={deviceSync.code}
        formattedCode={deviceSync.formattedCode}
        peers={deviceSync.peers}
        otherPeersCount={deviceSync.otherPeersCount}
        lastSyncedAt={deviceSync.lastSyncedAt}
        pendingPhotosCount={deviceSync.pendingPhotosCount}
        downloadingPhotosCount={deviceSync.downloadingPhotosCount}
        error={deviceSync.error}
        suggestOfflineFallback={deviceSync.suggestOfflineFallback}
        incomingPairCode={deviceSync.incomingPairCode}
        activeBranchLabel={activeAudit.branchName.trim() || 'Current Store Inspection'}
        activeAuditSummaryLine={`${scoreSummary.checkedItems}/${scoreSummary.totalItems} items · ${scoreSummary.totalWeightedScore.toFixed(1)}%`}
        isTransferringFile={isTransferringFile}
        onDismissIncomingPairCode={deviceSync.dismissIncomingPairCode}
        onClearError={deviceSync.clearError}
        onStartHostSession={deviceSync.startHostSession}
        onJoinSession={deviceSync.joinSession}
        onEndSession={deviceSync.endSession}
        onExportTransferFile={handleExportTransferFile}
        onImportTransferFile={handleImportTransferFile}
      />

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
