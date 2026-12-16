import { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AuditRecord, AuditScoreSummary } from '../types/soca';
import { isValidAuditRecordShape, isValidImageDataUrl } from '../utils/auditTransfer';
import { fetchAssetAsDataUrl, getPhotoDataUrl, savePhotoDataUrl } from '../utils/mediaDb';

const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const PHOTO_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_FIRESTORE_PHOTO_DATAURL_CHARS = 740_000;

export interface CloudSaveProgress {
  auditId: string;
  phase: 'saving-audit' | 'syncing-photos';
  current: number;
  total: number;
  label: string;
}

interface UseCloudAuditsOptions {
  user: User | null;
  isVerified: boolean;
  authReady: boolean;
  displayName: string;
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

async function ensureFirestorePhotoSize(dataUrl: string): Promise<string> {
  if (dataUrl.length <= MAX_FIRESTORE_PHOTO_DATAURL_CHARS) return dataUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const attempts = [
        { maxDim: 1080, quality: 0.72 },
        { maxDim: 900, quality: 0.65 },
        { maxDim: 720, quality: 0.58 },
      ];
      for (const cfg of attempts) {
        let { width, height } = img;
        if (width > cfg.maxDim || height > cfg.maxDim) {
          if (width >= height) {
            height = Math.round((height * cfg.maxDim) / width);
            width = cfg.maxDim;
          } else {
            width = Math.round((width * cfg.maxDim) / height);
            height = cfg.maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', cfg.quality);
        if (compressed.length <= MAX_FIRESTORE_PHOTO_DATAURL_CHARS) {
          resolve(compressed);
          return;
        }
      }
      resolve(dataUrl.slice(0, MAX_FIRESTORE_PHOTO_DATAURL_CHARS));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function timestampToIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string' && ts.trim()) return ts;
  return new Date().toISOString();
}

function sanitizeAuditDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (DOC_ID_REGEX.test(cleaned)) return cleaned;
  return `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatCloudErrorFriendly(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('Quota exceeded')) {
    return 'Firestore daily free-tier quota was reached. Your local copy is safe; cloud sync resumes tomorrow.';
  }
  if (raw.includes('Missing or insufficient permissions')) {
    return 'Permission denied by Firestore rules. Verify your email or make sure you are the author of this audit.';
  }
  if (raw.includes('offline') || raw.includes('unavailable')) {
    return 'You appear to be offline. Changes are saved locally and can be synced once reconnected.';
  }
  return raw.length > 220 ? 'Could not sync audit to Firestore. Your local copy is preserved.' : raw;
}

export function useCloudAudits({
  user,
  isVerified,
  authReady,
  displayName,
  onToast,
}: UseCloudAuditsOptions) {
  const [cloudAudits, setCloudAudits] = useState<AuditRecord[]>([]);
  const [isLoadingCloud, setIsLoadingCloud] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [saveProgress, setSaveProgress] = useState<CloudSaveProgress | null>(null);
  const [hydratingAuditId, setHydratingAuditId] = useState<string | null>(null);
  const [deletingAuditId, setDeletingAuditId] = useState<string | null>(null);

  const hydratedIdsRef = useRef<Set<string>>(new Set());
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const uid = user?.uid ?? null;

  // Live subscription to shared team branch audits (bounded & rule-aligned)
  useEffect(() => {
    if (!authReady || !uid || !isVerified) {
      setCloudAudits([]);
      setIsLoadingCloud(false);
      setCloudError(null);
      hydratedIdsRef.current.clear();
      return;
    }

    setIsLoadingCloud(true);
    setCloudError(null);
    const listPath = 'audits';
    const teamQuery = query(
      collection(db, listPath),
      where('visibility', '==', 'team'),
      limit(100)
    );

    const unsub = onSnapshot(
      teamQuery,
      (snap) => {
        const loaded: AuditRecord[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          if (!isValidAuditRecordShape(data.auditData)) return;

          const updatedIso = timestampToIso(data.updatedAt);
          const createdIso = timestampToIso(data.createdAt);
          const record: AuditRecord = {
            ...data.auditData,
            id: docSnap.id,
            branchName:
              typeof data.branchName === 'string'
                ? data.branchName
                : data.auditData.branchName,
            branchCode:
              typeof data.branchCode === 'string'
                ? data.branchCode
                : data.auditData.branchCode,
            auditDate:
              typeof data.auditDate === 'string'
                ? data.auditDate
                : data.auditData.auditDate,
            storeManager:
              typeof data.storeManager === 'string'
                ? data.storeManager
                : data.auditData.storeManager,
            status:
              data.status === 'completed' || data.status === 'in_progress'
                ? data.status
                : data.auditData.status,
            authorUid: typeof data.authorUid === 'string' ? data.authorUid : undefined,
            authorName:
              typeof data.authorName === 'string' && data.authorName.trim()
                ? data.authorName.trim()
                : data.auditData.auditorName || 'Team Auditor',
            cloudSavedAt: updatedIso,
            createdAt: data.auditData.createdAt || createdIso,
            updatedAt: updatedIso,
            capOverrides:
              data.auditData.capOverrides &&
              typeof data.auditData.capOverrides === 'object'
                ? data.auditData.capOverrides
                : {},
          };
          loaded.push(record);
        });

        loaded.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        setCloudAudits(loaded);
        setIsLoadingCloud(false);
      },
      (err) => {
        setIsLoadingCloud(false);
        try {
          handleFirestoreError(err, OperationType.LIST, listPath);
        } catch (wrapped) {
          setCloudError(formatCloudErrorFriendly(wrapped));
        }
      }
    );

    return () => unsub();
  }, [authReady, uid, isVerified]);

  // Save or update an author-owned branch audit + its compressed evidence photos in Firestore
  const saveAuditToCloud = useCallback(
    async (
      audit: AuditRecord,
      scoreSummary: AuditScoreSummary,
      photoUrls: Record<string, string>,
      options?: { silent?: boolean }
    ): Promise<AuditRecord | null> => {
      if (!user || !isVerified) {
        onToastRef.current('Sign in with your verified company email to save to team cloud.', 'error');
        return null;
      }

      if (audit.authorUid && audit.authorUid !== user.uid) {
        onToastRef.current(
          'Only the original auditor can edit or re-save this cloud branch audit.',
          'error'
        );
        return null;
      }

      const auditId = sanitizeAuditDocId(audit.id);
      const auditPath = `audits/${auditId}`;
      const auditRef = doc(db, 'audits', auditId);
      const resolvedAuthorName = (
        audit.auditorName?.trim() ||
        displayName ||
        'SOCA Auditor'
      ).slice(0, 120);

      setCloudError(null);
      setSaveProgress({
        auditId,
        phase: 'saving-audit',
        current: 0,
        total: 1,
        label: 'Preparing branch audit & photos…',
      });

      try {
        // 1. Gather & size-check all referenced compressed photos
        const photoEntries: Array<{ photoId: string; dataUrl: string }> = [];
        const seenPhotoIds = new Set<string>();
        for (const resp of Object.values(audit.responses)) {
          for (const meta of resp.photos) {
            if (seenPhotoIds.has(meta.id) || !PHOTO_ID_REGEX.test(meta.id)) continue;
            seenPhotoIds.add(meta.id);
            let rawUrl: string | null =
              photoUrls[meta.id] ?? (await getPhotoDataUrl(meta.id).catch(() => null));
            if (!rawUrl && meta.fallbackAssetUrl) {
              rawUrl = await fetchAssetAsDataUrl(meta.fallbackAssetUrl);
            }
            if (rawUrl && isValidImageDataUrl(rawUrl)) {
              const sizedUrl = await ensureFirestorePhotoSize(rawUrl);
              if (isValidImageDataUrl(sizedUrl)) {
                photoEntries.push({ photoId: meta.id, dataUrl: sizedUrl });
              }
            }
            if (photoEntries.length >= 100) break;
          }
          if (photoEntries.length >= 100) break;
        }

        const nowIso = new Date().toISOString();
        const sanitizedAudit: AuditRecord = stripUndefinedDeep({
          ...audit,
          id: auditId,
          authorUid: user.uid,
          authorName: resolvedAuthorName,
          cloudSavedAt: nowIso,
          updatedAt: nowIso,
          sections: audit.sections.slice(0, 30),
          selectedSectionIds: audit.selectedSectionIds.slice(0, 30),
        });

        const basePayload = {
          authorName: resolvedAuthorName,
          branchName: (audit.branchName || '').trim().slice(0, 200),
          branchCode: (audit.branchCode || '').trim().slice(0, 60),
          auditDate: (audit.auditDate || '').trim().slice(0, 40),
          storeManager: (audit.storeManager || '').trim().slice(0, 120),
          status: audit.status === 'completed' ? 'completed' : 'in_progress',
          scorePercent: Math.max(
            0,
            Math.min(100, Number(scoreSummary.totalWeightedScore.toFixed(2)))
          ),
          checkedItems: Math.min(500, Math.max(0, scoreSummary.checkedItems)),
          totalItems: Math.min(500, Math.max(0, scoreSummary.totalItems)),
          photoCount: photoEntries.length,
          auditData: sanitizedAudit,
          updatedAt: serverTimestamp(),
        };

        // 2. Create or update parent /audits/{auditId} document first (Master Gate!)
        const existingSnap = await getDoc(auditRef);
        if (!existingSnap.exists()) {
          await setDoc(auditRef, {
            auditId,
            authorUid: user.uid,
            visibility: 'team',
            ...basePayload,
            createdAt: serverTimestamp(),
          });
        } else {
          const existingData = existingSnap.data();
          if (existingData.authorUid !== user.uid) {
            throw new Error('Only the original author can update this saved branch audit.');
          }
          await updateDoc(auditRef, basePayload);
        }

        // 3. Synchronize compressed photos in /audits/{auditId}/photos/{photoId}
        const photosPath = `audits/${auditId}/photos`;
        const existingPhotoIds = new Set<string>();
        try {
          const existingPhotosSnap = await getDocs(
            query(
              collection(db, 'audits', auditId, 'photos'),
              where('auditId', '==', auditId),
              limit(100)
            )
          );
          existingPhotosSnap.forEach((pDoc) => existingPhotoIds.add(pDoc.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, photosPath);
        }

        const currentIds = new Set(photoEntries.map((p) => p.photoId));

        // Upload new photos only
        const toUpload = photoEntries.filter((p) => !existingPhotoIds.has(p.photoId));
        for (let i = 0; i < toUpload.length; i += 1) {
          const entry = toUpload[i];
          setSaveProgress({
            auditId,
            phase: 'syncing-photos',
            current: i + 1,
            total: toUpload.length,
            label: `Syncing photo ${i + 1} of ${toUpload.length} to cloud…`,
          });
          const photoRef = doc(db, 'audits', auditId, 'photos', entry.photoId);
          await setDoc(photoRef, {
            auditId,
            authorUid: user.uid,
            photoId: entry.photoId,
            dataUrl: entry.dataUrl,
            createdAt: serverTimestamp(),
          });
        }

        // Remove stale cloud photos that the author deleted
        for (const oldPhotoId of existingPhotoIds) {
          if (!currentIds.has(oldPhotoId) && PHOTO_ID_REGEX.test(oldPhotoId)) {
            await deleteDoc(doc(db, 'audits', auditId, 'photos', oldPhotoId));
          }
        }

        hydratedIdsRef.current.add(auditId);

        if (!options?.silent) {
          const photoNote =
            photoEntries.length > 0
              ? ` with ${photoEntries.length} evidence photo${photoEntries.length === 1 ? '' : 's'}`
              : '';
          onToastRef.current(
            `Saved "${audit.branchName.trim() || 'Branch Audit'}" to Team Cloud${photoNote}.`,
            'success'
          );
        }

        return sanitizedAudit;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, auditPath);
        } catch (wrapped) {
          const friendly = formatCloudErrorFriendly(wrapped);
          setCloudError(friendly);
          onToastRef.current(friendly, 'error');
        }
        return null;
      } finally {
        setSaveProgress(null);
      }
    },
    [user, isVerified, displayName]
  );

  // Lazy-load synced compressed photos from Firestore when viewing or exporting a cloud audit
  const hydrateCloudAuditPhotos = useCallback(
    async (
      auditId: string,
      options?: { force?: boolean }
    ): Promise<Record<string, string>> => {
      if (!user || !isVerified || !DOC_ID_REGEX.test(auditId)) return {};
      if (!options?.force && hydratedIdsRef.current.has(auditId)) return {};

      const photosPath = `audits/${auditId}/photos`;
      setHydratingAuditId(auditId);
      const loaded: Record<string, string> = {};

      try {
        const snap = await getDocs(
          query(
            collection(db, 'audits', auditId, 'photos'),
            where('auditId', '==', auditId),
            limit(100)
          )
        );
        for (const pDoc of snap.docs) {
          const d = pDoc.data();
          const pid = typeof d.photoId === 'string' ? d.photoId : pDoc.id;
          if (PHOTO_ID_REGEX.test(pid) && isValidImageDataUrl(d.dataUrl)) {
            await savePhotoDataUrl(pid, d.dataUrl);
            loaded[pid] = d.dataUrl;
          }
        }
        hydratedIdsRef.current.add(auditId);
        return loaded;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.LIST, photosPath);
        } catch (wrapped) {
          setCloudError(formatCloudErrorFriendly(wrapped));
        }
        return {};
      } finally {
        setHydratingAuditId((curr) => (curr === auditId ? null : curr));
      }
    },
    [user, isVerified]
  );

  // Author-only delete of a cloud branch audit and all its child photo docs
  const deleteCloudAudit = useCallback(
    async (auditId: string): Promise<boolean> => {
      if (!user || !isVerified || !DOC_ID_REGEX.test(auditId)) return false;

      const auditPath = `audits/${auditId}`;
      setDeletingAuditId(auditId);
      setCloudError(null);

      try {
        // Delete child photo documents first while parent still exists (Master Gate!)
        const photosSnap = await getDocs(
          query(
            collection(db, 'audits', auditId, 'photos'),
            where('auditId', '==', auditId),
            limit(100)
          )
        );
        for (const pDoc of photosSnap.docs) {
          await deleteDoc(pDoc.ref);
        }
        await deleteDoc(doc(db, 'audits', auditId));
        hydratedIdsRef.current.delete(auditId);
        onToastRef.current('Deleted branch audit from Team Cloud.', 'info');
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, auditPath);
        } catch (wrapped) {
          const friendly = formatCloudErrorFriendly(wrapped);
          setCloudError(friendly);
          onToastRef.current(friendly, 'error');
        }
        return false;
      } finally {
        setDeletingAuditId((curr) => (curr === auditId ? null : curr));
      }
    },
    [user, isVerified]
  );

  return {
    cloudAudits,
    isLoadingCloud,
    cloudError,
    saveProgress,
    hydratingAuditId,
    deletingAuditId,
    saveAuditToCloud,
    hydrateCloudAuditPhotos,
    deleteCloudAudit,
    clearCloudError: () => setCloudError(null),
  };
}
