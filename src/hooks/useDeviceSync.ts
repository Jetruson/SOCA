import { useCallback, useEffect, useRef, useState } from 'react';
import { AuditRecord } from '../types/soca';
import {
  deletePhotoDataUrl,
  getPhotoDataUrl,
  savePhotoDataUrl,
} from '../utils/mediaDb';

export type SyncDeviceRole = 'laptop' | 'phone';

export type SyncStatus =
  | 'idle'
  | 'creating'
  | 'joining'
  | 'waiting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface SyncPeerInfo {
  clientId: string;
  role: SyncDeviceRole;
  connectedAt: string;
}

interface UseDeviceSyncOptions {
  activeAudit: AuditRecord;
  photoUrls: Record<string, string>;
  onReceiveRemoteAudit: (remoteAudit: AuditRecord) => void;
  onReceiveRemotePhoto: (photoId: string, dataUrl: string) => void;
  onRemotePhotoDeleted: (photoId: string) => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

function createClientId(): string {
  const bytes = new Uint8Array(8);
  window.crypto.getRandomValues(bytes);
  return `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function normalizePairCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function formatPairCodeDisplay(raw: string): string {
  const clean = normalizePairCodeInput(raw);
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

function auditHasMeaningfulData(audit: AuditRecord | null | undefined): boolean {
  if (!audit) return false;
  if (audit.branchName.trim().length > 0 || audit.branchCode.trim().length > 0) {
    return true;
  }
  return Object.values(audit.responses).some(
    (resp) =>
      resp.isNA ||
      resp.score !== null ||
      resp.notes.trim().length > 0 ||
      resp.photos.length > 0 ||
      (resp.checkedSubSteps?.length ?? 0) > 0
  );
}

function collectAuditPhotoIds(audit: AuditRecord): string[] {
  const ids: string[] = [];
  for (const resp of Object.values(audit.responses)) {
    for (const p of resp.photos) {
      ids.push(p.id);
    }
  }
  return ids;
}

export function useDeviceSync({
  activeAudit,
  photoUrls,
  onReceiveRemoteAudit,
  onReceiveRemotePhoto,
  onRemotePhotoDeleted,
  onToast,
}: UseDeviceSyncOptions) {
  const [status, setStatus] = useState<SyncStatus>('idle');
  const [role, setRole] = useState<SyncDeviceRole | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [formattedCode, setFormattedCode] = useState<string | null>(null);
  const [peers, setPeers] = useState<SyncPeerInfo[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pendingPhotosCount, setPendingPhotosCount] = useState<number>(0);
  const [downloadingPhotosCount, setDownloadingPhotosCount] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [incomingPairCode, setIncomingPairCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('pair');
      if (!raw) return null;
      const clean = normalizePairCodeInput(raw);
      return clean.length === 8 ? clean : null;
    } catch {
      return null;
    }
  });

  // Persistent refs for WebSocket, session credentials (kept strictly in JS memory), and queues
  const clientIdRef = useRef<string>(createClientId());
  const wsRef = useRef<WebSocket | null>(null);
  const sessionRef = useRef<{
    code: string;
    token: string;
    role: SyncDeviceRole;
    isJoining: boolean;
  } | null>(null);
  const activeAuditRef = useRef<AuditRecord>(activeAudit);
  const photoUrlsRef = useRef<Record<string, string>>(photoUrls);
  const onReceiveRemoteAuditRef = useRef(onReceiveRemoteAudit);
  const onReceiveRemotePhotoRef = useRef(onReceiveRemotePhoto);
  const onRemotePhotoDeletedRef = useRef(onRemotePhotoDeleted);
  const onToastRef = useRef(onToast);

  const pendingAuditRef = useRef<AuditRecord | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const intentionalCloseRef = useRef<boolean>(false);

  // Track photos uploaded to server or currently downloading to avoid duplicate transfers
  const serverPhotoIdsRef = useRef<Set<string>>(new Set());
  const photoUploadQueueRef = useRef<Map<string, string>>(new Map());
  const uploadingPhotoIdsRef = useRef<Set<string>>(new Set());
  const downloadingPhotoIdsRef = useRef<Set<string>>(new Set());

  // Keep refs updated
  activeAuditRef.current = activeAudit;
  photoUrlsRef.current = photoUrls;
  onReceiveRemoteAuditRef.current = onReceiveRemoteAudit;
  onReceiveRemotePhotoRef.current = onReceiveRemotePhoto;
  onRemotePhotoDeletedRef.current = onRemotePhotoDeleted;
  onToastRef.current = onToast;

  // Strip ?pair= from URL once read so refreshes don't repeatedly re-trigger it
  useEffect(() => {
    if (!incomingPairCode) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('pair')) {
        url.searchParams.delete('pair');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history errors
    }
  }, [incomingPairCode]);

  const clearTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
  }, []);

  const uploadSinglePhotoToSession = useCallback(async (photoId: string, dataUrl: string) => {
    const sess = sessionRef.current;
    if (!sess) return;
    if (uploadingPhotoIdsRef.current.has(photoId) || serverPhotoIdsRef.current.has(photoId)) {
      return;
    }

    uploadingPhotoIdsRef.current.add(photoId);
    setPendingPhotosCount(uploadingPhotoIdsRef.current.size + photoUploadQueueRef.current.size);

    try {
      const res = await fetch(
        `/api/sync/sessions/${encodeURIComponent(sess.code)}/photos/${encodeURIComponent(photoId)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sess.token}`,
          },
          body: JSON.stringify({
            dataUrl,
            clientId: clientIdRef.current,
          }),
        }
      );

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) {
          // Queue for retry on reconnect
          photoUploadQueueRef.current.set(photoId, dataUrl);
        }
        return;
      }

      serverPhotoIdsRef.current.add(photoId);
      photoUploadQueueRef.current.delete(photoId);
      setLastSyncedAt(new Date().toISOString());
    } catch {
      // Offline — keep in queue until reconnect
      photoUploadQueueRef.current.set(photoId, dataUrl);
    } finally {
      uploadingPhotoIdsRef.current.delete(photoId);
      setPendingPhotosCount(uploadingPhotoIdsRef.current.size + photoUploadQueueRef.current.size);
    }
  }, []);

  const flushPhotoUploadQueue = useCallback(async () => {
    const entries = Array.from(photoUploadQueueRef.current.entries());
    for (const [photoId, dataUrl] of entries) {
      if (!sessionRef.current) break;
      await uploadSinglePhotoToSession(photoId, dataUrl);
    }
  }, [uploadSinglePhotoToSession]);

  const uploadLocalAuditPhotosIfMissing = useCallback(
    async (audit: AuditRecord) => {
      if (!sessionRef.current) return;
      const ids = collectAuditPhotoIds(audit);
      for (const photoId of ids) {
        if (!sessionRef.current) break;
        if (serverPhotoIdsRef.current.has(photoId)) continue;
        const dataUrl =
          photoUrlsRef.current[photoId] ?? (await getPhotoDataUrl(photoId).catch(() => null));
        if (dataUrl) {
          await uploadSinglePhotoToSession(photoId, dataUrl);
        }
      }
    },
    [uploadSinglePhotoToSession]
  );

  const downloadPhotoFromSession = useCallback(async (photoId: string) => {
    const sess = sessionRef.current;
    if (!sess) return;
    if (downloadingPhotoIdsRef.current.has(photoId)) return;

    // Skip if already present locally
    const existingMem = photoUrlsRef.current[photoId];
    if (existingMem) {
      serverPhotoIdsRef.current.add(photoId);
      return;
    }
    const existingDb = await getPhotoDataUrl(photoId).catch(() => null);
    if (existingDb) {
      serverPhotoIdsRef.current.add(photoId);
      onReceiveRemotePhotoRef.current(photoId, existingDb);
      return;
    }

    downloadingPhotoIdsRef.current.add(photoId);
    setDownloadingPhotosCount(downloadingPhotoIdsRef.current.size);

    try {
      const res = await fetch(
        `/api/sync/sessions/${encodeURIComponent(sess.code)}/photos/${encodeURIComponent(photoId)}`,
        {
          headers: {
            Authorization: `Bearer ${sess.token}`,
          },
        }
      );
      if (!res.ok) return;
      const payload = (await res.json()) as { dataUrl?: string };
      if (typeof payload.dataUrl === 'string' && payload.dataUrl.startsWith('data:image/')) {
        await savePhotoDataUrl(photoId, payload.dataUrl);
        serverPhotoIdsRef.current.add(photoId);
        onReceiveRemotePhotoRef.current(photoId, payload.dataUrl);
        setLastSyncedAt(new Date().toISOString());
      }
    } catch {
      // Ignore transient network errors; will retry on reconnect
    } finally {
      downloadingPhotoIdsRef.current.delete(photoId);
      setDownloadingPhotosCount(downloadingPhotoIdsRef.current.size);
    }
  }, []);

  const downloadMissingAuditPhotos = useCallback(
    async (audit: AuditRecord, serverIds?: string[]) => {
      const targetIds = new Set<string>(serverIds ?? []);
      for (const id of collectAuditPhotoIds(audit)) {
        targetIds.add(id);
      }
      for (const photoId of targetIds) {
        if (!sessionRef.current) break;
        void downloadPhotoFromSession(photoId);
      }
    },
    [downloadPhotoFromSession]
  );

  const sendAuditNow = useCallback((audit: AuditRecord) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      pendingAuditRef.current = audit;
      return;
    }
    pendingAuditRef.current = null;
    ws.send(
      JSON.stringify({
        type: 'audit:push',
        audit,
      })
    );
  }, []);

  const connectWebSocket = useCallback(
    (sessionCode: string, sessionToken: string, deviceRole: SyncDeviceRole, isJoining: boolean) => {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/sync`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        ws.send(
          JSON.stringify({
            type: 'auth',
            code: sessionCode,
            token: sessionToken,
            clientId: clientIdRef.current,
            role: deviceRole,
          })
        );

        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
        }
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'pong') return;

        if (msg.type === 'sync:init') {
          const peerList = Array.isArray(msg.peers) ? (msg.peers as SyncPeerInfo[]) : [];
          const otherPeers = peerList.filter((p) => p.clientId !== clientIdRef.current);
          const photoIds = Array.isArray(msg.photoIds)
            ? (msg.photoIds as string[])
            : [];
          photoIds.forEach((id) => serverPhotoIdsRef.current.add(id));

          setPeers(peerList);
          setStatus(otherPeers.length > 0 ? 'connected' : 'waiting');
          setError(null);

          const serverAudit = (msg.audit as AuditRecord | null) ?? null;
          const localAudit = activeAuditRef.current;

          if (pendingAuditRef.current) {
            // Reconnected after offline edits — push our latest queued audit
            sendAuditNow(pendingAuditRef.current);
            void flushPhotoUploadQueue();
            void uploadLocalAuditPhotosIfMissing(pendingAuditRef.current);
          } else if (isJoining) {
            // First-time join handshake
            const phoneHasData = auditHasMeaningfulData(localAudit);
            const serverHasData = auditHasMeaningfulData(serverAudit);

            if (deviceRole === 'phone' && (phoneHasData || !serverHasData)) {
              // Phone pushes its active audit to the laptop immediately
              sendAuditNow(localAudit);
              void uploadLocalAuditPhotosIfMissing(localAudit);
            } else if (serverAudit) {
              // Adopt the room's active audit (e.g., phone started blank while laptop already picked a store)
              onReceiveRemoteAuditRef.current(serverAudit);
              void downloadMissingAuditPhotos(serverAudit, photoIds);
            }
          } else {
            // Host reconnected or joined its own room
            if (serverAudit && auditHasMeaningfulData(serverAudit)) {
              // If peer pushed while host was briefly away, pull it
              const serverTs = Date.parse(serverAudit.updatedAt || '0');
              const localTs = Date.parse(localAudit.updatedAt || '0');
              if (serverTs > localTs) {
                onReceiveRemoteAuditRef.current(serverAudit);
                void downloadMissingAuditPhotos(serverAudit, photoIds);
              } else {
                void uploadLocalAuditPhotosIfMissing(localAudit);
              }
            } else if (auditHasMeaningfulData(localAudit)) {
              void uploadLocalAuditPhotosIfMissing(localAudit);
            }
          }

          // Mark subsequent reconnects as non-initial
          if (sessionRef.current) {
            sessionRef.current.isJoining = false;
          }
          return;
        }

        if (msg.type === 'peers:update') {
          const peerList = Array.isArray(msg.peers) ? (msg.peers as SyncPeerInfo[]) : [];
          const otherPeers = peerList.filter((p) => p.clientId !== clientIdRef.current);
          setPeers((prev) => {
            const prevOther = prev.filter((p) => p.clientId !== clientIdRef.current).length;
            if (prevOther === 0 && otherPeers.length > 0) {
              const joinedRole = otherPeers[0]?.role === 'phone' ? 'Phone' : 'Laptop';
              onToastRef.current(`${joinedRole} connected. Live sync is active.`, 'success');
            }
            return peerList;
          });
          setStatus(otherPeers.length > 0 ? 'connected' : 'waiting');
          return;
        }

        if (msg.type === 'audit:ack') {
          if (typeof msg.syncedAt === 'string') {
            setLastSyncedAt(msg.syncedAt);
          }
          return;
        }

        if (msg.type === 'audit:update') {
          const remoteAudit = msg.audit as AuditRecord | undefined;
          if (!remoteAudit) return;
          onReceiveRemoteAuditRef.current(remoteAudit);
          setLastSyncedAt(
            typeof msg.syncedAt === 'string' ? msg.syncedAt : new Date().toISOString()
          );
          void downloadMissingAuditPhotos(remoteAudit);
          return;
        }

        if (msg.type === 'photo:ready') {
          const photoId = typeof msg.photoId === 'string' ? msg.photoId : '';
          if (photoId) {
            serverPhotoIdsRef.current.add(photoId);
            void downloadPhotoFromSession(photoId);
          }
          return;
        }

        if (msg.type === 'photo:deleted') {
          const photoId = typeof msg.photoId === 'string' ? msg.photoId : '';
          if (photoId) {
            serverPhotoIdsRef.current.delete(photoId);
            void deletePhotoDataUrl(photoId).catch(() => {});
            onRemotePhotoDeletedRef.current(photoId);
          }
          return;
        }

        if (msg.type === 'session:ended') {
          intentionalCloseRef.current = true;
          clearTimers();
          sessionRef.current = null;
          serverPhotoIdsRef.current.clear();
          photoUploadQueueRef.current.clear();
          setStatus('idle');
          setRole(null);
          setCode(null);
          setFormattedCode(null);
          setPeers([]);
          setPendingPhotosCount(0);
          setDownloadingPhotosCount(0);
          onToastRef.current(
            msg.reason === 'expired'
              ? 'Live sync session expired due to inactivity.'
              : 'Live sync session ended. Your audit remains saved locally.',
            'info'
          );
        }
      };

      ws.onclose = (ev) => {
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }

        if (intentionalCloseRef.current || !sessionRef.current) {
          return;
        }

        // Permanent auth/session expiry close codes
        if (ev.code === 4003 || ev.code === 4004) {
          sessionRef.current = null;
          setStatus('error');
          setError('Sync session expired. Generate a new pair code on your laptop.');
          return;
        }

        // Transient drop — auto-reconnect with bounded backoff
        setStatus('reconnecting');
        const delayMs = Math.min(8000, 1000 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(() => {
          const active = sessionRef.current;
          if (active && !intentionalCloseRef.current) {
            connectWebSocket(active.code, active.token, active.role, active.isJoining);
          }
        }, delayMs);
      };
    },
    [
      clearTimers,
      downloadMissingAuditPhotos,
      downloadPhotoFromSession,
      flushPhotoUploadQueue,
      sendAuditNow,
      uploadLocalAuditPhotosIfMissing,
    ]
  );

  const startHostSession = useCallback(
    async (deviceRole: SyncDeviceRole = 'laptop') => {
      intentionalCloseRef.current = false;
      clearTimers();
      setError(null);
      setStatus('creating');

      try {
        const currentAudit = activeAuditRef.current;
        const res = await fetch('/api/sync/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audit: auditHasMeaningfulData(currentAudit) ? currentAudit : null,
          }),
        });
        const data = (await res.json()) as {
          code?: string;
          formattedCode?: string;
          sessionToken?: string;
          error?: string;
        };
        if (!res.ok || !data.code || !data.sessionToken) {
          throw new Error(data.error || 'Could not start live sync session.');
        }

        serverPhotoIdsRef.current.clear();
        photoUploadQueueRef.current.clear();
        sessionRef.current = {
          code: data.code,
          token: data.sessionToken,
          role: deviceRole,
          isJoining: false,
        };
        setRole(deviceRole);
        setCode(data.code);
        setFormattedCode(data.formattedCode || formatPairCodeDisplay(data.code));
        setIncomingPairCode(null);

        connectWebSocket(data.code, data.sessionToken, deviceRole, false);
      } catch (err) {
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Failed to create sync session.');
      }
    },
    [clearTimers, connectWebSocket]
  );

  const joinSession = useCallback(
    async (rawCode: string, deviceRole: SyncDeviceRole = 'phone') => {
      const normalized = normalizePairCodeInput(rawCode);
      if (normalized.length !== 8) {
        setError('Enter the full 8-character pair code shown on your laptop.');
        return;
      }

      intentionalCloseRef.current = false;
      clearTimers();
      setError(null);
      setStatus('joining');

      try {
        const res = await fetch(
          `/api/sync/sessions/${encodeURIComponent(normalized)}/join`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          }
        );
        const data = (await res.json()) as {
          code?: string;
          formattedCode?: string;
          sessionToken?: string;
          error?: string;
        };
        if (!res.ok || !data.code || !data.sessionToken) {
          throw new Error(data.error || 'Pair code not found or expired.');
        }

        serverPhotoIdsRef.current.clear();
        photoUploadQueueRef.current.clear();
        sessionRef.current = {
          code: data.code,
          token: data.sessionToken,
          role: deviceRole,
          isJoining: true,
        };
        setRole(deviceRole);
        setCode(data.code);
        setFormattedCode(data.formattedCode || formatPairCodeDisplay(data.code));
        setIncomingPairCode(null);

        connectWebSocket(data.code, data.sessionToken, deviceRole, true);
      } catch (err) {
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Could not join sync session.');
      }
    },
    [clearTimers, connectWebSocket]
  );

  const endSession = useCallback(async () => {
    const sess = sessionRef.current;
    intentionalCloseRef.current = true;
    clearTimers();
    sessionRef.current = null;

    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Ended by user');
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (sess) {
      try {
        await fetch(`/api/sync/sessions/${encodeURIComponent(sess.code)}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${sess.token}`,
          },
        });
      } catch {
        // ignore network failure on cleanup
      }
    }

    serverPhotoIdsRef.current.clear();
    photoUploadQueueRef.current.clear();
    setStatus('idle');
    setRole(null);
    setCode(null);
    setFormattedCode(null);
    setPeers([]);
    setPendingPhotosCount(0);
    setDownloadingPhotosCount(0);
    setError(null);
    onToastRef.current('Live sync disconnected. Audit data stays saved on this device.', 'info');
  }, [clearTimers]);

  const pushAuditUpdate = useCallback(
    (audit: AuditRecord, immediate = false) => {
      if (!sessionRef.current) return;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (immediate) {
        sendAuditNow(audit);
        return;
      }

      pendingAuditRef.current = audit;
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        if (pendingAuditRef.current) {
          sendAuditNow(pendingAuditRef.current);
        }
      }, 240);
    },
    [sendAuditNow]
  );

  const syncUploadedPhoto = useCallback(
    (photoId: string, dataUrl: string) => {
      if (!sessionRef.current) return;
      void uploadSinglePhotoToSession(photoId, dataUrl);
    },
    [uploadSinglePhotoToSession]
  );

  const syncDeletedPhoto = useCallback(async (photoId: string) => {
    const sess = sessionRef.current;
    if (!sess) return;
    serverPhotoIdsRef.current.delete(photoId);
    photoUploadQueueRef.current.delete(photoId);
    try {
      await fetch(
        `/api/sync/sessions/${encodeURIComponent(sess.code)}/photos/${encodeURIComponent(photoId)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${sess.token}`,
            'x-soca-client-id': clientIdRef.current,
          },
        }
      );
    } catch {
      // ignore network cleanup errors
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      clearTimers();
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Unmount');
        } catch {
          // ignore
        }
      }
    };
  }, [clearTimers]);

  const otherPeersCount = peers.filter((p) => p.clientId !== clientIdRef.current).length;
  const isPairedSession =
    status === 'waiting' || status === 'connected' || status === 'reconnecting';

  return {
    status,
    role,
    code,
    formattedCode,
    peers,
    otherPeersCount,
    isPairedSession,
    lastSyncedAt,
    pendingPhotosCount,
    downloadingPhotosCount,
    error,
    incomingPairCode,
    dismissIncomingPairCode: () => setIncomingPairCode(null),
    clearError: () => setError(null),
    startHostSession,
    joinSession,
    endSession,
    pushAuditUpdate,
    syncUploadedPhoto,
    syncDeletedPhoto,
  };
}
