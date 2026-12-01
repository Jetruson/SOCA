import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import { AuditRecord } from '../types/soca';
import {
  isValidAuditRecordShape,
  isValidImageDataUrl,
} from '../utils/auditTransfer';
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

// Unambiguous uppercase alphanumeric charset (32 chars -> 8 chars = 40 bits entropy)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const PEER_PREFIX = 'soca-v1-';
const CHUNK_SIZE = 16 * 1024; // 16 KB safe WebRTC SCTP chunk size for Safari & Chrome
const MAX_CHUNKS_PER_MESSAGE = 256; // ~4 MB ceiling per framed message
const MAX_BUFFERED_AMOUNT = 64 * 1024; // Pause chunk loop when SCTP buffer > 64 KB
const PHOTO_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

type WireFrame =
  | { t: 'm'; id: string; total: number }
  | { t: 'c'; id: string; idx: number; d: string }
  | { t: 'ping'; ts: number }
  | { t: 'pong'; ts: number };

interface IncomingAssembly {
  total: number;
  received: number;
  parts: string[];
  startedAt: number;
}

function createClientId(): string {
  const bytes = new Uint8Array(6);
  window.crypto.getRandomValues(bytes);
  return `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function generatePairCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function normalizePairCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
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
      if (PHOTO_ID_REGEX.test(p.id)) {
        ids.push(p.id);
      }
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
  const [suggestOfflineFallback, setSuggestOfflineFallback] = useState<boolean>(false);
  const [incomingPairCode, setIncomingPairCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('pair');
      if (!raw) return null;
      const clean = normalizePairCodeInput(raw);
      return clean.length === CODE_LENGTH ? clean : null;
    } catch {
      return null;
    }
  });

  const clientIdRef = useRef<string>(createClientId());
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const sessionRef = useRef<{ code: string; role: SyncDeviceRole } | null>(null);
  const intentionalCloseRef = useRef<boolean>(false);

  const activeAuditRef = useRef<AuditRecord>(activeAudit);
  const photoUrlsRef = useRef<Record<string, string>>(photoUrls);
  const onReceiveRemoteAuditRef = useRef(onReceiveRemoteAudit);
  const onReceiveRemotePhotoRef = useRef(onReceiveRemotePhoto);
  const onRemotePhotoDeletedRef = useRef(onRemotePhotoDeleted);
  const onToastRef = useRef(onToast);

  const pendingAuditRef = useRef<AuditRecord | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);

  // Serialized send promise chain so chunked frames never interleave or exceed SCTP buffer
  const sendChainRef = useRef<Promise<void>>(Promise.resolve());
  const incomingFramesRef = useRef<Map<string, IncomingAssembly>>(new Map());
  const peerPhotoIdsRef = useRef<Set<string>>(new Set());
  const photoUploadQueueRef = useRef<Map<string, string>>(new Map());
  const sendingPhotoCountRef = useRef<number>(0);

  activeAuditRef.current = activeAudit;
  photoUrlsRef.current = photoUrls;
  onReceiveRemoteAuditRef.current = onReceiveRemoteAudit;
  onReceiveRemotePhotoRef.current = onReceiveRemotePhoto;
  onRemotePhotoDeletedRef.current = onRemotePhotoDeleted;
  onToastRef.current = onToast;

  // Strip ?pair= from address bar once read
  useEffect(() => {
    if (!incomingPairCode) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('pair')) {
        url.searchParams.delete('pair');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history API errors
    }
  }, [incomingPairCode]);

  const clearTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const destroyPeerObjects = useCallback(() => {
    if (connRef.current) {
      try {
        connRef.current.close();
      } catch {
        // ignore
      }
      connRef.current = null;
    }
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    }
    incomingFramesRef.current.clear();
  }, []);

  // Safely send any JSON payload using 16KB framed chunks + SCTP buffer backpressure
  const enqueueFramedMessage = useCallback((payload: Record<string, unknown>) => {
    sendChainRef.current = sendChainRef.current
      .then(async () => {
        const conn = connRef.current;
        if (!conn || !conn.open) return;

        const encoded = JSON.stringify(payload);
        const total = Math.max(1, Math.ceil(encoded.length / CHUNK_SIZE));
        const msgId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

        const header: WireFrame = { t: 'm', id: msgId, total };
        conn.send(header);

        for (let idx = 0; idx < total; idx += 1) {
          if (!conn.open) return;
          const dc = (conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
          let waits = 0;
          while (dc && dc.bufferedAmount > MAX_BUFFERED_AMOUNT && waits < 200) {
            await new Promise((r) => window.setTimeout(r, 15));
            waits += 1;
            if (!conn.open) return;
          }
          const slice = encoded.slice(idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
          const chunkFrame: WireFrame = { t: 'c', id: msgId, idx, d: slice };
          conn.send(chunkFrame);
        }
      })
      .catch(() => {
        // Ignore transient write errors; reconnect loop handles recovery
      });
    return sendChainRef.current;
  }, []);

  const sendAuditNow = useCallback(
    (audit: AuditRecord) => {
      const conn = connRef.current;
      if (!conn || !conn.open) {
        pendingAuditRef.current = audit;
        return;
      }
      pendingAuditRef.current = null;
      void enqueueFramedMessage({
        type: 'audit:update',
        audit,
        syncedAt: new Date().toISOString(),
      }).then(() => {
        setLastSyncedAt(new Date().toISOString());
      });
    },
    [enqueueFramedMessage]
  );

  const sendPhotoOverChannel = useCallback(
    async (photoId: string, dataUrl: string) => {
      if (!PHOTO_ID_REGEX.test(photoId) || !isValidImageDataUrl(dataUrl)) return;
      if (peerPhotoIdsRef.current.has(photoId)) return;

      const conn = connRef.current;
      if (!conn || !conn.open) {
        photoUploadQueueRef.current.set(photoId, dataUrl);
        setPendingPhotosCount(sendingPhotoCountRef.current + photoUploadQueueRef.current.size);
        return;
      }

      photoUploadQueueRef.current.delete(photoId);
      sendingPhotoCountRef.current += 1;
      setPendingPhotosCount(sendingPhotoCountRef.current + photoUploadQueueRef.current.size);

      try {
        await enqueueFramedMessage({
          type: 'photo:blob',
          photoId,
          dataUrl,
        });
        peerPhotoIdsRef.current.add(photoId);
        setLastSyncedAt(new Date().toISOString());
      } catch {
        photoUploadQueueRef.current.set(photoId, dataUrl);
      } finally {
        sendingPhotoCountRef.current = Math.max(0, sendingPhotoCountRef.current - 1);
        setPendingPhotosCount(sendingPhotoCountRef.current + photoUploadQueueRef.current.size);
      }
    },
    [enqueueFramedMessage]
  );

  const syncLocalAuditPhotos = useCallback(
    async (audit: AuditRecord) => {
      const ids = collectAuditPhotoIds(audit);
      for (const photoId of ids) {
        if (!connRef.current?.open) break;
        if (peerPhotoIdsRef.current.has(photoId)) continue;
        const dataUrl =
          photoUrlsRef.current[photoId] ?? (await getPhotoDataUrl(photoId).catch(() => null));
        if (dataUrl) {
          await sendPhotoOverChannel(photoId, dataUrl);
        }
      }
    },
    [sendPhotoOverChannel]
  );

  const flushPhotoQueue = useCallback(async () => {
    const queued = Array.from(photoUploadQueueRef.current.entries());
    for (const [photoId, dataUrl] of queued) {
      if (!connRef.current?.open) break;
      await sendPhotoOverChannel(photoId, dataUrl);
    }
  }, [sendPhotoOverChannel]);

  const handleDecodedMessage = useCallback(
    async (msg: Record<string, unknown>) => {
      const sess = sessionRef.current;
      if (!sess) return;

      if (msg.type === 'hello') {
        const remoteRole: SyncDeviceRole = msg.role === 'phone' ? 'phone' : 'laptop';
        const remoteClientId =
          typeof msg.clientId === 'string' && msg.clientId.length > 0
            ? msg.clientId
            : 'remote_peer';
        const remotePhotoIds = Array.isArray(msg.photoIds)
          ? (msg.photoIds as string[]).filter((id) => typeof id === 'string')
          : [];
        remotePhotoIds.forEach((id) => peerPhotoIdsRef.current.add(id));

        const remoteHasData = Boolean(msg.hasAudit);

        setPeers([
          {
            clientId: clientIdRef.current,
            role: sess.role,
            connectedAt: new Date().toISOString(),
          },
          {
            clientId: remoteClientId,
            role: remoteRole,
            connectedAt: new Date().toISOString(),
          },
        ]);
        setStatus('connected');
        setError(null);
        setSuggestOfflineFallback(false);

        const localAudit = activeAuditRef.current;
        const localHasData = auditHasMeaningfulData(localAudit);

        if (pendingAuditRef.current) {
          sendAuditNow(pendingAuditRef.current);
          void flushPhotoQueue();
          void syncLocalAuditPhotos(pendingAuditRef.current);
        } else if (sess.role === 'phone' && (localHasData || !remoteHasData)) {
          // Phone pushes its active inspection straight to laptop
          sendAuditNow(localAudit);
          void syncLocalAuditPhotos(localAudit);
        } else if (sess.role === 'laptop' && localHasData && !remoteHasData) {
          // Phone joined blank while laptop already set up branch info -> send laptop's branch setup to phone
          sendAuditNow(localAudit);
          void syncLocalAuditPhotos(localAudit);
        }
        return;
      }

      if (msg.type === 'audit:update') {
        if (!isValidAuditRecordShape(msg.audit)) return;
        const remoteAudit = msg.audit;
        onReceiveRemoteAuditRef.current(remoteAudit);
        setLastSyncedAt(
          typeof msg.syncedAt === 'string' ? msg.syncedAt : new Date().toISOString()
        );
        return;
      }

      if (msg.type === 'photo:blob') {
        const photoId = typeof msg.photoId === 'string' ? msg.photoId : '';
        if (!PHOTO_ID_REGEX.test(photoId) || !isValidImageDataUrl(msg.dataUrl)) return;
        setDownloadingPhotosCount((n) => n + 1);
        try {
          await savePhotoDataUrl(photoId, msg.dataUrl);
          peerPhotoIdsRef.current.add(photoId);
          onReceiveRemotePhotoRef.current(photoId, msg.dataUrl);
          setLastSyncedAt(new Date().toISOString());
        } finally {
          setDownloadingPhotosCount((n) => Math.max(0, n - 1));
        }
        return;
      }

      if (msg.type === 'photo:deleted') {
        const photoId = typeof msg.photoId === 'string' ? msg.photoId : '';
        if (!PHOTO_ID_REGEX.test(photoId)) return;
        peerPhotoIdsRef.current.delete(photoId);
        await deletePhotoDataUrl(photoId).catch(() => {});
        onRemotePhotoDeletedRef.current(photoId);
        return;
      }

      if (msg.type === 'session:ended') {
        intentionalCloseRef.current = true;
        clearTimers();
        destroyPeerObjects();
        sessionRef.current = null;
        peerPhotoIdsRef.current.clear();
        photoUploadQueueRef.current.clear();
        setStatus('idle');
        setRole(null);
        setCode(null);
        setFormattedCode(null);
        setPeers([]);
        setPendingPhotosCount(0);
        setDownloadingPhotosCount(0);
        onToastRef.current(
          'Live sync ended by paired device. Your audit remains saved locally.',
          'info'
        );
      }
    },
    [
      clearTimers,
      destroyPeerObjects,
      flushPhotoQueue,
      sendAuditNow,
      syncLocalAuditPhotos,
    ]
  );

  const attachConnection = useCallback(
    (conn: DataConnection, deviceRole: SyncDeviceRole, onUnexpectedClose: () => void) => {
      if (connRef.current && connRef.current !== conn) {
        try {
          connRef.current.close();
        } catch {
          // ignore
        }
      }
      connRef.current = conn;
      incomingFramesRef.current.clear();
      peerPhotoIdsRef.current.clear();

      const onOpen = () => {
        if (connectTimeoutRef.current !== null) {
          window.clearTimeout(connectTimeoutRef.current);
          connectTimeoutRef.current = null;
        }
        reconnectAttemptRef.current = 0;

        const localAudit = activeAuditRef.current;
        const localPhotoIds = Object.keys(photoUrlsRef.current).filter((id) =>
          PHOTO_ID_REGEX.test(id)
        );

        void enqueueFramedMessage({
          type: 'hello',
          clientId: clientIdRef.current,
          role: deviceRole,
          hasAudit: auditHasMeaningfulData(localAudit),
          auditUpdatedAt: localAudit.updatedAt,
          photoIds: localPhotoIds,
        });

        onToastRef.current(
          deviceRole === 'laptop'
            ? 'Phone connected directly. Live sync is active.'
            : 'Connected to laptop. Findings & photos will sync live.',
          'success'
        );

        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
        }
        pingTimerRef.current = window.setInterval(() => {
          if (conn.open) {
            const pingFrame: WireFrame = { t: 'ping', ts: Date.now() };
            conn.send(pingFrame);
          }
        }, 15_000);
      };

      if (conn.open) {
        onOpen();
      } else {
        conn.on('open', onOpen);
      }

      conn.on('data', (raw: unknown) => {
        if (!raw || typeof raw !== 'object') return;
        const frame = raw as WireFrame;

        if (frame.t === 'ping') {
          if (conn.open) conn.send({ t: 'pong', ts: frame.ts } satisfies WireFrame);
          return;
        }
        if (frame.t === 'pong') return;

        if (frame.t === 'm') {
          if (
            typeof frame.id !== 'string' ||
            typeof frame.total !== 'number' ||
            frame.total < 1 ||
            frame.total > MAX_CHUNKS_PER_MESSAGE
          ) {
            return;
          }
          // Prune stale incomplete assemblies older than 30s
          const now = Date.now();
          for (const [k, v] of incomingFramesRef.current.entries()) {
            if (now - v.startedAt > 30_000) {
              incomingFramesRef.current.delete(k);
            }
          }
          incomingFramesRef.current.set(frame.id, {
            total: frame.total,
            received: 0,
            parts: new Array(frame.total),
            startedAt: now,
          });
          return;
        }

        if (frame.t === 'c') {
          const assembly = incomingFramesRef.current.get(frame.id);
          if (!assembly) return;
          if (
            typeof frame.idx !== 'number' ||
            frame.idx < 0 ||
            frame.idx >= assembly.total ||
            typeof frame.d !== 'string'
          ) {
            return;
          }
          if (assembly.parts[frame.idx] === undefined) {
            assembly.parts[frame.idx] = frame.d;
            assembly.received += 1;
          }
          if (assembly.received === assembly.total) {
            incomingFramesRef.current.delete(frame.id);
            try {
              const joined = assembly.parts.join('');
              const decoded = JSON.parse(joined) as Record<string, unknown>;
              if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
                void handleDecodedMessage(decoded);
              }
            } catch {
              // Ignore malformed message
            }
          }
        }
      });

      conn.on('close', () => {
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (connRef.current === conn) {
          connRef.current = null;
        }
        if (intentionalCloseRef.current || !sessionRef.current) return;
        onUnexpectedClose();
      });

      conn.on('error', () => {
        if (intentionalCloseRef.current || !sessionRef.current) return;
        onUnexpectedClose();
      });
    },
    [enqueueFramedMessage, handleDecodedMessage]
  );

  const startHostSession = useCallback(
    async (deviceRole: SyncDeviceRole = 'laptop') => {
      intentionalCloseRef.current = false;
      clearTimers();
      destroyPeerObjects();
      setError(null);
      setSuggestOfflineFallback(false);
      setStatus('creating');

      const pairCode = generatePairCode();
      const peerId = `${PEER_PREFIX}${pairCode}`;

      const peer = new Peer(peerId, {
        config: { iceServers: ICE_SERVERS },
        debug: 0,
      });
      peerRef.current = peer;

      connectTimeoutRef.current = window.setTimeout(() => {
        if (peerRef.current === peer && !peer.open) {
          destroyPeerObjects();
          sessionRef.current = null;
          setStatus('error');
          setSuggestOfflineFallback(true);
          setError(
            'Could not reach peer-to-peer signaling on this network. Your Wi-Fi firewall may block WebRTC — try the Offline File tab instead.'
          );
        }
      }, 14_000);

      peer.on('open', () => {
        if (connectTimeoutRef.current !== null) {
          window.clearTimeout(connectTimeoutRef.current);
          connectTimeoutRef.current = null;
        }
        sessionRef.current = { code: pairCode, role: deviceRole };
        setRole(deviceRole);
        setCode(pairCode);
        setFormattedCode(formatPairCodeDisplay(pairCode));
        setIncomingPairCode(null);
        setPeers([
          {
            clientId: clientIdRef.current,
            role: deviceRole,
            connectedAt: new Date().toISOString(),
          },
        ]);
        setStatus('waiting');
      });

      peer.on('connection', (conn) => {
        attachConnection(conn, deviceRole, () => {
          // Phone dropped — keep laptop waiting for automatic reconnect
          setPeers([
            {
              clientId: clientIdRef.current,
              role: deviceRole,
              connectedAt: new Date().toISOString(),
            },
          ]);
          setStatus('waiting');
        });
      });

      peer.on('disconnected', () => {
        if (intentionalCloseRef.current || !peerRef.current) return;
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      });

      peer.on('error', (err: { type?: string; message?: string }) => {
        if (intentionalCloseRef.current) return;
        clearTimers();
        if (err.type === 'unavailable-id') {
          // Rare collision — retry automatically with a fresh code
          void startHostSession(deviceRole);
          return;
        }
        setStatus('error');
        setSuggestOfflineFallback(true);
        setError(
          'Peer-to-peer connection could not be started on this network. You can use the Offline File tab to transfer audits with photos anytime.'
        );
      });
    },
    [attachConnection, clearTimers, destroyPeerObjects]
  );

  const dialLaptopPeer = useCallback(
    (peer: Peer, normalizedCode: string, deviceRole: SyncDeviceRole) => {
      const targetId = `${PEER_PREFIX}${normalizedCode}`;
      const conn = peer.connect(targetId, {
        reliable: true,
        serialization: 'json',
      });

      if (connectTimeoutRef.current !== null) {
        window.clearTimeout(connectTimeoutRef.current);
      }
      connectTimeoutRef.current = window.setTimeout(() => {
        if (!conn.open && sessionRef.current) {
          setStatus('error');
          setSuggestOfflineFallback(true);
          setError(
            'Could not reach your laptop. Confirm the laptop session is open, or use the Offline File tab if store Wi-Fi blocks direct connections.'
          );
        }
      }, 14_000);

      attachConnection(conn, deviceRole, () => {
        // Phone lost direct connection -> auto-retry dialing the same laptop pair code
        setStatus('reconnecting');
        const delayMs = Math.min(8000, 1200 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(() => {
          const activePeer = peerRef.current;
          const activeSess = sessionRef.current;
          if (!intentionalCloseRef.current && activePeer && !activePeer.destroyed && activeSess) {
            if (activePeer.disconnected) {
              try {
                activePeer.reconnect();
              } catch {
                // ignore
              }
            }
            dialLaptopPeer(activePeer, activeSess.code, activeSess.role);
          }
        }, delayMs);
      });
    },
    [attachConnection]
  );

  const joinSession = useCallback(
    async (rawCode: string, deviceRole: SyncDeviceRole = 'phone') => {
      const normalized = normalizePairCodeInput(rawCode);
      if (normalized.length !== CODE_LENGTH) {
        setError('Enter the full 8-character pair code shown on your laptop.');
        return;
      }

      intentionalCloseRef.current = false;
      clearTimers();
      destroyPeerObjects();
      setError(null);
      setSuggestOfflineFallback(false);
      setStatus('joining');

      sessionRef.current = { code: normalized, role: deviceRole };
      setRole(deviceRole);
      setCode(normalized);
      setFormattedCode(formatPairCodeDisplay(normalized));
      setIncomingPairCode(null);

      const joinerId = `${PEER_PREFIX}${normalized}-p-${clientIdRef.current.slice(-6)}`;
      const peer = new Peer(joinerId, {
        config: { iceServers: ICE_SERVERS },
        debug: 0,
      });
      peerRef.current = peer;

      connectTimeoutRef.current = window.setTimeout(() => {
        if (peerRef.current === peer && !connRef.current?.open) {
          destroyPeerObjects();
          sessionRef.current = null;
          setStatus('error');
          setSuggestOfflineFallback(true);
          setError(
            'Connection timed out. Make sure the laptop QR screen is still open, or switch to the Offline File tab to send your audit file.'
          );
        }
      }, 15_000);

      peer.on('open', () => {
        dialLaptopPeer(peer, normalized, deviceRole);
      });

      peer.on('error', (err: { type?: string; message?: string }) => {
        if (intentionalCloseRef.current) return;
        clearTimers();
        if (err.type === 'peer-unavailable') {
          destroyPeerObjects();
          sessionRef.current = null;
          setStatus('error');
          setSuggestOfflineFallback(false);
          setError(
            'Pair code not found. Make sure your laptop still has the live session open and check the 8-character code.'
          );
          return;
        }
        setStatus('error');
        setSuggestOfflineFallback(true);
        setError(
          'Direct peer-to-peer connection was blocked by this network. Use the Offline File tab to share your audit package to your laptop.'
        );
      });
    },
    [clearTimers, destroyPeerObjects, dialLaptopPeer]
  );

  const endSession = useCallback(async () => {
    intentionalCloseRef.current = true;
    clearTimers();
    if (connRef.current?.open) {
      try {
        await enqueueFramedMessage({ type: 'session:ended' });
      } catch {
        // ignore
      }
    }
    destroyPeerObjects();
    sessionRef.current = null;
    peerPhotoIdsRef.current.clear();
    photoUploadQueueRef.current.clear();
    sendingPhotoCountRef.current = 0;

    setStatus('idle');
    setRole(null);
    setCode(null);
    setFormattedCode(null);
    setPeers([]);
    setPendingPhotosCount(0);
    setDownloadingPhotosCount(0);
    setError(null);
    setSuggestOfflineFallback(false);
    onToastRef.current('Live sync disconnected. Audit data stays saved on this device.', 'info');
  }, [clearTimers, destroyPeerObjects, enqueueFramedMessage]);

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
      void sendPhotoOverChannel(photoId, dataUrl);
    },
    [sendPhotoOverChannel]
  );

  const syncDeletedPhoto = useCallback(
    async (photoId: string) => {
      if (!sessionRef.current) return;
      peerPhotoIdsRef.current.delete(photoId);
      photoUploadQueueRef.current.delete(photoId);
      if (connRef.current?.open) {
        await enqueueFramedMessage({
          type: 'photo:deleted',
          photoId,
        });
      }
    },
    [enqueueFramedMessage]
  );

  // Clean up on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      clearTimers();
      destroyPeerObjects();
    };
  }, [clearTimers, destroyPeerObjects]);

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
    suggestOfflineFallback,
    incomingPairCode,
    dismissIncomingPairCode: () => setIncomingPairCode(null),
    clearError: () => {
      setError(null);
      setSuggestOfflineFallback(false);
    },
    startHostSession,
    joinSession,
    endSession,
    pushAuditUpdate,
    syncUploadedPhoto,
    syncDeletedPhoto,
  };
}
