import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { AuditRecord, AuditScoreSummary } from '../types/soca';
import {
  isValidAuditRecordShape,
  isValidImageDataUrl,
} from '../utils/auditTransfer';
import { getPhotoDataUrl, savePhotoDataUrl } from '../utils/mediaDb';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;
const PHOTO_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_FIRESTORE_PHOTO_DATAURL_CHARS = 740_000; // Stays comfortably below Firestore 1 MB limit

export interface CloudDropSummary {
  code: string;
  formattedCode: string;
  status: 'waiting' | 'uploading' | 'submitted' | 'received';
  branchName: string;
  branchCode: string;
  auditDate: string;
  scorePercent: number;
  checkedItems: number;
  totalItems: number;
  photoCount: number;
  updatedAtIso: string;
}

export interface SubmitProgress {
  phase: 'preparing' | 'photos' | 'finalizing';
  current: number;
  total: number;
  label: string;
}

export interface ReceivedAuditBanner {
  code: string;
  formattedCode: string;
  branchName: string;
  scorePercent: number;
  photoCount: number;
  receivedAt: string;
}

interface UseAuditSubmitOptions {
  onAuditReceived: (
    audit: AuditRecord,
    photos: Record<string, string>,
    code: string
  ) => void;
  onAuditMarkedSubmitted: (auditId: string, code: string, submittedAt: string) => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

export function normalizeDropCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

export function formatDropCode(raw: string): string {
  const clean = normalizeDropCode(raw);
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

function generateDropCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

/**
 * Recursively strips `undefined` properties because Firestore rejects undefined values inside maps.
 */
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

/**
 * Re-compresses a JPEG dataUrl if needed so each Firestore photo document stays well below 1 MB.
 */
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

function formatFirestoreErrorFriendly(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/unauthorized-domain')) {
    return `This domain (${window.location.hostname}) is not yet in your Firebase Authorized Domains. Add it in Firebase Console → Authentication → Settings → Authorized domains, then sign in again.`;
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in was cancelled.';
  }
  if (raw.includes('Quota exceeded')) {
    return 'Firebase free daily quota was exceeded. Quota resets tomorrow, or you can use the Offline File tab right away.';
  }
  if (raw.includes('Missing or insufficient permissions')) {
    return 'Permission denied by Firestore rules. Ensure you are signed in with the same verified Google account on both devices.';
  }
  return raw.length > 220 ? 'Could not complete cloud transfer. Please try again or use Offline File.' : raw;
}

function timestampToIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

export function useAuditSubmit({
  onAuditReceived,
  onAuditMarkedSubmitted,
  onToast,
}: UseAuditSubmitOptions) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);

  // Laptop Receive QR session state
  const [receiveCode, setReceiveCode] = useState<string | null>(null);
  const [receiveStatus, setReceiveStatus] = useState<
    'idle' | 'creating' | 'waiting' | 'receiving' | 'received'
  >('idle');
  const [lastReceived, setLastReceived] = useState<ReceivedAuditBanner | null>(null);
  const [recentSubmissions, setRecentSubmissions] = useState<CloudDropSummary[]>([]);
  const [importingCode, setImportingCode] = useState<string | null>(null);

  // Phone Submit state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitProgress, setSubmitProgress] = useState<SubmitProgress | null>(null);
  const [lastSubmittedCode, setLastSubmittedCode] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  // Read ?submit= (or legacy ?pair=) from URL when scanning laptop QR code
  const [incomingSubmitCode, setIncomingSubmitCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('submit') || params.get('pair');
      if (!raw) return null;
      const clean = normalizeDropCode(raw);
      return CODE_REGEX.test(clean) ? clean : null;
    } catch {
      return null;
    }
  });

  const onAuditReceivedRef = useRef(onAuditReceived);
  const onAuditMarkedSubmittedRef = useRef(onAuditMarkedSubmitted);
  const onToastRef = useRef(onToast);
  const handlingReceiveRef = useRef<Set<string>>(new Set());

  onAuditReceivedRef.current = onAuditReceived;
  onAuditMarkedSubmittedRef.current = onAuditMarkedSubmitted;
  onToastRef.current = onToast;

  // Strip ?submit= / ?pair= from URL once read
  useEffect(() => {
    if (!incomingSubmitCode) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('submit') || url.searchParams.has('pair')) {
        url.searchParams.delete('submit');
        url.searchParams.delete('pair');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history errors
    }
  }, [incomingSubmitCode]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setReceiveCode(null);
        setReceiveStatus('idle');
        setRecentSubmissions([]);
      }
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onToastRef.current('Signed in for secure QR audit transfers.', 'success');
    } catch (err) {
      setError(formatFirestoreErrorFriendly(err));
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
      setReceiveCode(null);
      setReceiveStatus('idle');
      setLastReceived(null);
      setRecentSubmissions([]);
      onToastRef.current('Signed out of cloud transfer.', 'info');
    } catch (err) {
      setError(formatFirestoreErrorFriendly(err));
    }
  }, []);

  // Helper: Download a submitted dropSession + all its compressed photo subcollection docs
  const pullDropSessionToLocal = useCallback(
    async (
      uid: string,
      sessionCode: string,
      sessionData: Record<string, unknown>,
      markAsReceived: boolean
    ): Promise<ReceivedAuditBanner | null> => {
      if (!isValidAuditRecordShape(sessionData.auditData)) {
        return null;
      }

      const photosPath = `users/${uid}/dropSessions/${sessionCode}/photos`;
      const loadedPhotos: Record<string, string> = {};

      try {
        const photosQuery = query(
          collection(db, 'users', uid, 'dropSessions', sessionCode, 'photos'),
          where('ownerUid', '==', uid),
          where('sessionId', '==', sessionCode)
        );
        const snap = await getDocs(photosQuery);
        for (const photoDoc of snap.docs) {
          const pData = photoDoc.data();
          const pid = typeof pData.photoId === 'string' ? pData.photoId : photoDoc.id;
          if (PHOTO_ID_REGEX.test(pid) && isValidImageDataUrl(pData.dataUrl)) {
            await savePhotoDataUrl(pid, pData.dataUrl);
            loadedPhotos[pid] = pData.dataUrl;
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, photosPath);
      }

      const receivedAudit: AuditRecord = {
        ...sessionData.auditData,
        capOverrides:
          sessionData.auditData.capOverrides &&
          typeof sessionData.auditData.capOverrides === 'object'
            ? sessionData.auditData.capOverrides
            : {},
      };

      if (markAsReceived && sessionData.status === 'submitted') {
        const sessionPath = `users/${uid}/dropSessions/${sessionCode}`;
        try {
          await updateDoc(doc(db, 'users', uid, 'dropSessions', sessionCode), {
            status: 'received',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, sessionPath);
        }
      }

      const photoCount = Object.keys(loadedPhotos).length;
      const banner: ReceivedAuditBanner = {
        code: sessionCode,
        formattedCode: formatDropCode(sessionCode),
        branchName:
          typeof sessionData.branchName === 'string' && sessionData.branchName.trim()
            ? sessionData.branchName.trim()
            : receivedAudit.branchName.trim() || 'Store Audit',
        scorePercent:
          typeof sessionData.scorePercent === 'number' ? sessionData.scorePercent : 0,
        photoCount,
        receivedAt: new Date().toISOString(),
      };

      onAuditReceivedRef.current(receivedAudit, loadedPhotos, sessionCode);
      return banner;
    },
    []
  );

  // Watch the active Laptop Receive QR session over standard HTTPS
  useEffect(() => {
    if (!authReady || !user || !receiveCode) return;

    const uid = user.uid;
    const sessionPath = `users/${uid}/dropSessions/${receiveCode}`;
    const docRef = doc(db, 'users', uid, 'dropSessions', receiveCode);

    const unsub = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const status = data.status;

        if (status === 'uploading') {
          setReceiveStatus('receiving');
          return;
        }

        if (status === 'submitted' && !handlingReceiveRef.current.has(receiveCode)) {
          handlingReceiveRef.current.add(receiveCode);
          setReceiveStatus('receiving');
          void pullDropSessionToLocal(uid, receiveCode, data, true)
            .then((banner) => {
              if (banner) {
                setLastReceived(banner);
                setReceiveStatus('received');
                onToastRef.current(
                  `Received ${banner.branchName}${
                    banner.photoCount > 0 ? ` with ${banner.photoCount} photos` : ''
                  } from phone.`,
                  'success'
                );
              }
            })
            .catch((err) => {
              setError(formatFirestoreErrorFriendly(err));
              setReceiveStatus('waiting');
            })
            .finally(() => {
              handlingReceiveRef.current.delete(receiveCode);
            });
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, sessionPath);
        } catch (wrapped) {
          setError(formatFirestoreErrorFriendly(wrapped));
        }
      }
    );

    return () => unsub();
  }, [authReady, user, receiveCode, pullDropSessionToLocal]);

  // Listen to recent submitted/received cloud drop sessions for the signed-in user
  useEffect(() => {
    if (!authReady || !user) return;

    const uid = user.uid;
    const listPath = `users/${uid}/dropSessions`;
    const q = query(
      collection(db, 'users', uid, 'dropSessions'),
      where('ownerUid', '==', uid)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: CloudDropSummary[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const st = d.status;
          if (st !== 'submitted' && st !== 'received') return;
          items.push({
            code: docSnap.id,
            formattedCode: formatDropCode(docSnap.id),
            status: st,
            branchName:
              typeof d.branchName === 'string' && d.branchName.trim()
                ? d.branchName.trim()
                : 'Untitled Branch',
            branchCode: typeof d.branchCode === 'string' ? d.branchCode : '',
            auditDate: typeof d.auditDate === 'string' ? d.auditDate : '',
            scorePercent: typeof d.scorePercent === 'number' ? d.scorePercent : 0,
            checkedItems: typeof d.checkedItems === 'number' ? d.checkedItems : 0,
            totalItems: typeof d.totalItems === 'number' ? d.totalItems : 0,
            photoCount: typeof d.photoCount === 'number' ? d.photoCount : 0,
            updatedAtIso: timestampToIso(d.updatedAt),
          });
        });
        items.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
        setRecentSubmissions(items.slice(0, 12));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, listPath);
        } catch {
          // Non-fatal in background; main actions surface errors cleanly
        }
      }
    );

    return () => unsub();
  }, [authReady, user]);

  // Laptop: Generate a fresh one-time QR Receive Session
  const createReceiveQrSession = useCallback(async () => {
    if (!user) {
      setError('Sign in with Google first to generate a Receive QR code.');
      return;
    }
    setError(null);
    setLastReceived(null);
    setReceiveStatus('creating');

    const newCode = generateDropCode();
    const sessionPath = `users/${user.uid}/dropSessions/${newCode}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'dropSessions', newCode), {
        ownerUid: user.uid,
        code: newCode,
        status: 'waiting',
        branchName: '',
        branchCode: '',
        auditDate: '',
        scorePercent: 0,
        checkedItems: 0,
        totalItems: 0,
        photoCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReceiveCode(newCode);
      setReceiveStatus('waiting');
    } catch (err) {
      setReceiveStatus('idle');
      try {
        handleFirestoreError(err, OperationType.CREATE, sessionPath);
      } catch (wrapped) {
        setError(formatFirestoreErrorFriendly(wrapped));
      }
    }
  }, [user]);

  const clearReceiveSession = useCallback(() => {
    setReceiveCode(null);
    setReceiveStatus('idle');
    setLastReceived(null);
    setError(null);
  }, []);

  // Laptop: Import any previously submitted audit from Recent Submissions inbox
  const importCloudSubmission = useCallback(
    async (sessionCode: string) => {
      if (!user) return;
      const clean = normalizeDropCode(sessionCode);
      if (!CODE_REGEX.test(clean)) return;

      setError(null);
      setImportingCode(clean);
      const sessionPath = `users/${user.uid}/dropSessions/${clean}`;

      try {
        const snap = await getDoc(doc(db, 'users', user.uid, 'dropSessions', clean));
        if (!snap.exists()) {
          throw new Error('Submitted record no longer exists.');
        }
        const data = snap.data() as Record<string, unknown>;
        const banner = await pullDropSessionToLocal(
          user.uid,
          clean,
          data,
          data.status === 'submitted'
        );
        if (banner) {
          setLastReceived(banner);
          onToastRef.current(
            `Loaded ${banner.branchName}${
              banner.photoCount > 0 ? ` with ${banner.photoCount} photos` : ''
            } onto laptop.`,
            'success'
          );
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, sessionPath);
        } catch (wrapped) {
          setError(formatFirestoreErrorFriendly(wrapped));
        }
      } finally {
        setImportingCode(null);
      }
    },
    [user, pullDropSessionToLocal]
  );

  // Laptop: Delete an old cloud drop session and its photos
  const deleteCloudSubmission = useCallback(
    async (sessionCode: string) => {
      if (!user) return;
      const clean = normalizeDropCode(sessionCode);
      if (!CODE_REGEX.test(clean)) return;

      const sessionPath = `users/${user.uid}/dropSessions/${clean}`;
      try {
        // Delete child photo docs first while parent still exists (Master Gate!)
        const photosQuery = query(
          collection(db, 'users', user.uid, 'dropSessions', clean, 'photos'),
          where('ownerUid', '==', user.uid),
          where('sessionId', '==', clean)
        );
        const photoSnap = await getDocs(photosQuery);
        for (const pDoc of photoSnap.docs) {
          await deleteDoc(pDoc.ref);
        }
        await deleteDoc(doc(db, 'users', user.uid, 'dropSessions', clean));
        if (receiveCode === clean) {
          setReceiveCode(null);
          setReceiveStatus('idle');
        }
        onToastRef.current('Removed cloud submission copy. Local audits are untouched.', 'info');
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, sessionPath);
        } catch (wrapped) {
          setError(formatFirestoreErrorFriendly(wrapped));
        }
      }
    },
    [user, receiveCode]
  );

  // Phone: One-Shot Submit Audit Record + Compressed Photos to Laptop QR Code
  const submitAuditToCode = useCallback(
    async (
      rawCode: string,
      audit: AuditRecord,
      scoreSummary: AuditScoreSummary,
      photoUrls: Record<string, string>
    ) => {
      if (!user) {
        setError('Sign in with Google first to submit this audit to your laptop.');
        return;
      }

      const cleanCode = normalizeDropCode(rawCode);
      if (!CODE_REGEX.test(cleanCode)) {
        setError('Enter the full 8-character code shown below the QR on your laptop.');
        return;
      }

      setError(null);
      setIsSubmitting(true);
      setLastSubmittedCode(null);
      setSubmitProgress({
        phase: 'preparing',
        current: 0,
        total: 1,
        label: 'Checking laptop QR session…',
      });

      const uid = user.uid;
      const sessionPath = `users/${uid}/dropSessions/${cleanCode}`;
      const sessionRef = doc(db, 'users', uid, 'dropSessions', cleanCode);

      try {
        // 1. Collect all referenced local photos first
        const photoEntries: Array<{ photoId: string; dataUrl: string }> = [];
        const seenPhotoIds = new Set<string>();
        for (const resp of Object.values(audit.responses)) {
          for (const meta of resp.photos) {
            if (seenPhotoIds.has(meta.id) || !PHOTO_ID_REGEX.test(meta.id)) continue;
            seenPhotoIds.add(meta.id);
            const rawUrl =
              photoUrls[meta.id] ?? (await getPhotoDataUrl(meta.id).catch(() => null));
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

        // 2. Verify or initialize target QR drop session
        const existingSnap = await getDoc(sessionRef);
        if (!existingSnap.exists()) {
          // Allow direct submission even if laptop refreshes — creates session under the same code
          await setDoc(sessionRef, {
            ownerUid: uid,
            code: cleanCode,
            status: 'uploading',
            branchName: '',
            branchCode: '',
            auditDate: '',
            scorePercent: 0,
            checkedItems: 0,
            totalItems: 0,
            photoCount: photoEntries.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingData = existingSnap.data();
          if (existingData.status === 'received') {
            throw new Error(
              'This QR code was already received by your laptop. Generate a fresh Receive QR on your laptop to submit again.'
            );
          }
          if (existingData.status === 'waiting' || existingData.status === 'uploading') {
            await updateDoc(sessionRef, {
              status: 'uploading',
              photoCount: photoEntries.length,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // 3. Upload each compressed photo to the session's photos subcollection
        for (let i = 0; i < photoEntries.length; i += 1) {
          const entry = photoEntries[i];
          setSubmitProgress({
            phase: 'photos',
            current: i + 1,
            total: photoEntries.length,
            label: `Uploading photo ${i + 1} of ${photoEntries.length}…`,
          });

          const photoRef = doc(
            db,
            'users',
            uid,
            'dropSessions',
            cleanCode,
            'photos',
            entry.photoId
          );
          const photoSnap = await getDoc(photoRef);
          if (!photoSnap.exists()) {
            await setDoc(photoRef, {
              ownerUid: uid,
              sessionId: cleanCode,
              photoId: entry.photoId,
              dataUrl: entry.dataUrl,
              createdAt: serverTimestamp(),
            });
          }
        }

        // 4. Finalize submission with full sanitized native-map auditData
        setSubmitProgress({
          phase: 'finalizing',
          current: 1,
          total: 1,
          label: 'Sending audit record to laptop…',
        });

        const submittedAtIso = new Date().toISOString();
        const auditToSubmit: AuditRecord = stripUndefinedDeep({
          ...audit,
          submittedAt: submittedAtIso,
          submittedCode: cleanCode,
        });

        await updateDoc(sessionRef, {
          status: 'submitted',
          branchName: (audit.branchName || '').trim().slice(0, 200),
          branchCode: (audit.branchCode || '').trim().slice(0, 60),
          auditDate: (audit.auditDate || '').trim().slice(0, 40),
          scorePercent: Math.max(
            0,
            Math.min(100, Number(scoreSummary.totalWeightedScore.toFixed(2)))
          ),
          checkedItems: Math.min(500, Math.max(0, scoreSummary.checkedItems)),
          totalItems: Math.min(500, Math.max(0, scoreSummary.totalItems)),
          photoCount: photoEntries.length,
          auditData: auditToSubmit,
          updatedAt: serverTimestamp(),
        });

        // 5. Keep local copy on phone & mark as Submitted
        onAuditMarkedSubmittedRef.current(audit.id, cleanCode, submittedAtIso);
        setLastSubmittedCode(cleanCode);
        setIncomingSubmitCode(null);

        onToastRef.current(
          `Submitted to laptop (${formatDropCode(cleanCode)})${
            photoEntries.length > 0
              ? ` with ${photoEntries.length} photo${photoEntries.length === 1 ? '' : 's'}`
              : ''
          }. Local copy kept on phone.`,
          'success'
        );
      } catch (err) {
        if (err instanceof Error && err.message.includes('already received')) {
          setError(err.message);
        } else {
          try {
            handleFirestoreError(err, OperationType.WRITE, sessionPath);
          } catch (wrapped) {
            setError(formatFirestoreErrorFriendly(wrapped));
          }
        }
      } finally {
        setIsSubmitting(false);
        setSubmitProgress(null);
      }
    },
    [user]
  );

  return {
    user,
    authReady,
    isSigningIn,
    signInWithGoogle,
    signOutUser,
    receiveCode,
    formattedReceiveCode: receiveCode ? formatDropCode(receiveCode) : null,
    receiveStatus,
    lastReceived,
    recentSubmissions,
    importingCode,
    createReceiveQrSession,
    clearReceiveSession,
    importCloudSubmission,
    deleteCloudSubmission,
    isSubmitting,
    submitProgress,
    lastSubmittedCode,
    submitAuditToCode,
    incomingSubmitCode,
    dismissIncomingSubmitCode: () => setIncomingSubmitCode(null),
    error,
    clearError: () => setError(null),
  };
}
