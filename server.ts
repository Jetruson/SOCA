import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

type DeviceRole = 'laptop' | 'phone';

interface PeerClient {
  ws: WebSocket;
  clientId: string;
  role: DeviceRole;
  connectedAt: string;
}

interface StoredPhoto {
  mime: string;
  buffer: Buffer;
  uploadedBy: string;
  uploadedAt: string;
}

interface SyncSession {
  code: string;
  token: string;
  createdAt: number;
  lastActivityAt: number;
  rev: number;
  audit: Record<string, unknown> | null;
  peers: Map<string, PeerClient>;
  photos: Map<string, StoredPhoto>;
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Unambiguous uppercase alphanumeric characters (32 chars -> 8 chars = 40 bits entropy)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;
const PHOTO_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const CLIENT_ID_REGEX = /^[a-zA-Z0-9_-]{4,80}$/;
const DATA_URL_IMAGE_REGEX = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

const MAX_ACTIVE_SESSIONS = 100;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours inactivity TTL
const MAX_PHOTO_BYTES = 2.5 * 1024 * 1024; // 2.5 MB decoded image cap
const MAX_PHOTOS_PER_SESSION = 80;

const sessions = new Map<string, SyncSession>();

// Lightweight sliding-window rate limiter per IP for session create/join endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function normalizePairCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function formatPairCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}`;
}

function generatePairCode(): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = crypto.randomBytes(CODE_LENGTH);
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i += 1) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!sessions.has(code)) {
      return code;
    }
  }
  throw new Error('Unable to allocate unique sync code.');
}

function verifyBearerToken(session: SyncSession, token: string | undefined): boolean {
  if (!token) return false;
  const expected = Buffer.from(session.token, 'utf8');
  const provided = Buffer.from(token, 'utf8');
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(expected, provided);
}

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim();
}

function serializePeers(session: SyncSession): Array<{
  clientId: string;
  role: DeviceRole;
  connectedAt: string;
}> {
  return Array.from(session.peers.values()).map((peer) => ({
    clientId: peer.clientId,
    role: peer.role,
    connectedAt: peer.connectedAt,
  }));
}

function isValidAuditPayload(payload: unknown): payload is Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const obj = payload as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    obj.id.length <= 120 &&
    Array.isArray(obj.sections) &&
    typeof obj.responses === 'object' &&
    obj.responses !== null &&
    !Array.isArray(obj.responses)
  );
}

function sendJsonWs(ws: WebSocket, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function broadcastToSession(
  session: SyncSession,
  data: unknown,
  excludeClientId?: string
): void {
  const encoded = JSON.stringify(data);
  for (const peer of session.peers.values()) {
    if (excludeClientId && peer.clientId === excludeClientId) continue;
    if (peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(encoded);
    }
  }
}

function destroySession(code: string, reason = 'ended'): void {
  const session = sessions.get(code);
  if (!session) return;
  broadcastToSession(session, { type: 'session:ended', reason });
  for (const peer of session.peers.values()) {
    try {
      peer.ws.close(1000, 'Session ended');
    } catch {
      // ignore close errors
    }
  }
  session.peers.clear();
  session.photos.clear();
  sessions.delete(code);
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [code, session] of sessions.entries()) {
    if (now - session.lastActivityAt > SESSION_TTL_MS) {
      destroySession(code, 'expired');
    }
  }
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
}

setInterval(pruneExpiredSessions, 10 * 60 * 1000).unref();

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  // General API JSON parser (2 MB cap for full 118-checkpoint audit JSON)
  const auditJsonParser = express.json({ limit: '2mb' });
  // Dedicated larger JSON parser for compressed JPEG dataUrl photo uploads
  const photoJsonParser = express.json({ limit: '4mb' });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Create a new ephemeral live sync session (Laptop host or Phone host)
  app.post('/api/sync/sessions', auditJsonParser, (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`create:${ip}`, 25, 60 * 1000)) {
      res.status(429).json({ error: 'Too many pairing requests. Please wait a moment.' });
      return;
    }

    pruneExpiredSessions();
    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
      // Evict oldest inactive session
      let oldestCode: string | null = null;
      let oldestTime = Infinity;
      for (const [code, s] of sessions.entries()) {
        if (s.lastActivityAt < oldestTime) {
          oldestTime = s.lastActivityAt;
          oldestCode = code;
        }
      }
      if (oldestCode) destroySession(oldestCode, 'evicted');
    }

    const body = req.body as { audit?: unknown };
    let initialAudit: Record<string, unknown> | null = null;
    if (body && body.audit !== undefined && body.audit !== null) {
      if (!isValidAuditPayload(body.audit)) {
        res.status(400).json({ error: 'Invalid initial audit payload.' });
        return;
      }
      initialAudit = body.audit;
    }

    const code = generatePairCode();
    const token = crypto.randomBytes(24).toString('hex');
    const now = Date.now();

    const session: SyncSession = {
      code,
      token,
      createdAt: now,
      lastActivityAt: now,
      rev: initialAudit ? 1 : 0,
      audit: initialAudit,
      peers: new Map(),
      photos: new Map(),
    };

    sessions.set(code, session);
    res.status(201).json({
      code,
      formattedCode: formatPairCode(code),
      sessionToken: token,
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
      rev: session.rev,
      peers: [],
      photoIds: [],
    });
  });

  // 2. Join an existing sync session with a one-time pair code
  app.post('/api/sync/sessions/:code/join', auditJsonParser, (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`join:${ip}`, 30, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many join attempts. Please try again shortly.' });
      return;
    }

    const normalized = normalizePairCode(req.params.code || '');
    if (!CODE_REGEX.test(normalized)) {
      res.status(400).json({ error: 'Invalid pair code format. Expected 8 letters/numbers.' });
      return;
    }

    const session = sessions.get(normalized);
    if (!session) {
      res.status(404).json({
        error: 'Pair code not found or expired. Generate a fresh code on your laptop.',
      });
      return;
    }

    session.lastActivityAt = Date.now();
    res.json({
      code: session.code,
      formattedCode: formatPairCode(session.code),
      sessionToken: session.token,
      expiresAt: new Date(session.lastActivityAt + SESSION_TTL_MS).toISOString(),
      rev: session.rev,
      audit: session.audit,
      peers: serializePeers(session),
      photoIds: Array.from(session.photos.keys()),
    });
  });

  // 3. End and wipe a sync session immediately
  app.delete('/api/sync/sessions/:code', (req, res) => {
    const normalized = normalizePairCode(req.params.code || '');
    if (!CODE_REGEX.test(normalized)) {
      res.status(400).json({ error: 'Invalid pair code.' });
      return;
    }
    const session = sessions.get(normalized);
    if (!session) {
      res.json({ ok: true });
      return;
    }
    if (!verifyBearerToken(session, extractBearerToken(req))) {
      res.status(401).json({ error: 'Unauthorized session token.' });
      return;
    }

    destroySession(normalized, 'ended');
    res.json({ ok: true });
  });

  // 4. Upload a compressed evidence photo into the active session
  app.post('/api/sync/sessions/:code/photos/:photoId', photoJsonParser, (req, res) => {
    const normalized = normalizePairCode(req.params.code || '');
    const photoId = req.params.photoId || '';
    if (!CODE_REGEX.test(normalized) || !PHOTO_ID_REGEX.test(photoId)) {
      res.status(400).json({ error: 'Invalid session code or photo ID.' });
      return;
    }

    const session = sessions.get(normalized);
    if (!session) {
      res.status(404).json({ error: 'Sync session not found or expired.' });
      return;
    }
    if (!verifyBearerToken(session, extractBearerToken(req))) {
      res.status(401).json({ error: 'Unauthorized session token.' });
      return;
    }

    const body = req.body as { dataUrl?: unknown; clientId?: unknown };
    if (typeof body?.dataUrl !== 'string') {
      res.status(400).json({ error: 'Missing image data.' });
      return;
    }

    const match = DATA_URL_IMAGE_REGEX.exec(body.dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are allowed.' });
      return;
    }

    const mime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_PHOTO_BYTES) {
      res.status(413).json({ error: 'Compressed photo exceeds the 2.5 MB transfer limit.' });
      return;
    }

    if (!session.photos.has(photoId) && session.photos.size >= MAX_PHOTOS_PER_SESSION) {
      res.status(429).json({
        error: `Maximum of ${MAX_PHOTOS_PER_SESSION} synced photos per live session reached.`,
      });
      return;
    }

    const fromClientId =
      typeof body.clientId === 'string' && CLIENT_ID_REGEX.test(body.clientId)
        ? body.clientId
        : '';

    session.lastActivityAt = Date.now();
    session.photos.set(photoId, {
      mime,
      buffer,
      uploadedBy: fromClientId,
      uploadedAt: new Date().toISOString(),
    });

    broadcastToSession(
      session,
      {
        type: 'photo:ready',
        photoId,
        fromClientId,
        sizeBytes: buffer.length,
      },
      fromClientId || undefined
    );

    res.status(201).json({
      ok: true,
      photoId,
      sizeBytes: buffer.length,
    });
  });

  // 5. Fetch a synced evidence photo from the active session
  app.get('/api/sync/sessions/:code/photos/:photoId', (req, res) => {
    const normalized = normalizePairCode(req.params.code || '');
    const photoId = req.params.photoId || '';
    if (!CODE_REGEX.test(normalized) || !PHOTO_ID_REGEX.test(photoId)) {
      res.status(400).json({ error: 'Invalid session code or photo ID.' });
      return;
    }

    const session = sessions.get(normalized);
    if (!session) {
      res.status(404).json({ error: 'Sync session not found or expired.' });
      return;
    }
    if (!verifyBearerToken(session, extractBearerToken(req))) {
      res.status(401).json({ error: 'Unauthorized session token.' });
      return;
    }

    const stored = session.photos.get(photoId);
    if (!stored) {
      res.status(404).json({ error: 'Photo not available in this sync session.' });
      return;
    }

    session.lastActivityAt = Date.now();
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      photoId,
      dataUrl: `data:${stored.mime};base64,${stored.buffer.toString('base64')}`,
    });
  });

  // 6. Delete a synced evidence photo from the active session
  app.delete('/api/sync/sessions/:code/photos/:photoId', (req, res) => {
    const normalized = normalizePairCode(req.params.code || '');
    const photoId = req.params.photoId || '';
    if (!CODE_REGEX.test(normalized) || !PHOTO_ID_REGEX.test(photoId)) {
      res.status(400).json({ error: 'Invalid session code or photo ID.' });
      return;
    }

    const session = sessions.get(normalized);
    if (!session) {
      res.json({ ok: true });
      return;
    }
    if (!verifyBearerToken(session, extractBearerToken(req))) {
      res.status(401).json({ error: 'Unauthorized session token.' });
      return;
    }

    const fromClientIdHeader = req.headers['x-soca-client-id'];
    const fromClientId =
      typeof fromClientIdHeader === 'string' && CLIENT_ID_REGEX.test(fromClientIdHeader)
        ? fromClientIdHeader
        : '';

    session.photos.delete(photoId);
    session.lastActivityAt = Date.now();

    broadcastToSession(
      session,
      {
        type: 'photo:deleted',
        photoId,
        fromClientId,
      },
      fromClientId || undefined
    );

    res.json({ ok: true });
  });

  // Vite dev middleware or production static serving
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws/sync') {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let boundSession: SyncSession | null = null;
    let boundClientId = '';

    // Close unauthenticated sockets after 10 seconds
    const authTimeout = setTimeout(() => {
      if (!boundSession) {
        sendJsonWs(ws, { type: 'error', message: 'Authentication timeout.' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10_000);

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        sendJsonWs(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (!boundSession) {
        if (msg.type !== 'auth') {
          sendJsonWs(ws, { type: 'error', message: 'Authenticate first.' });
          ws.close(4002, 'Unauthenticated');
          return;
        }

        const rawCode = typeof msg.code === 'string' ? normalizePairCode(msg.code) : '';
        const token = typeof msg.token === 'string' ? msg.token : '';
        const clientId = typeof msg.clientId === 'string' ? msg.clientId : '';
        const role: DeviceRole = msg.role === 'phone' ? 'phone' : 'laptop';

        if (!CODE_REGEX.test(rawCode) || !CLIENT_ID_REGEX.test(clientId)) {
          sendJsonWs(ws, { type: 'error', message: 'Invalid session credentials.' });
          ws.close(4003, 'Invalid credentials');
          return;
        }

        const session = sessions.get(rawCode);
        if (!session || !verifyBearerToken(session, token)) {
          sendJsonWs(ws, { type: 'error', message: 'Session not found or expired.' });
          ws.close(4004, 'Session expired');
          return;
        }

        clearTimeout(authTimeout);
        boundSession = session;
        boundClientId = clientId;
        session.lastActivityAt = Date.now();

        // Replace stale socket if same clientId reconnects
        const previousPeer = session.peers.get(clientId);
        if (previousPeer && previousPeer.ws !== ws) {
          try {
            previousPeer.ws.close(1000, 'Reconnected');
          } catch {
            // ignore
          }
        }

        session.peers.set(clientId, {
          ws,
          clientId,
          role,
          connectedAt: new Date().toISOString(),
        });

        const peerList = serializePeers(session);
        sendJsonWs(ws, {
          type: 'sync:init',
          code: session.code,
          formattedCode: formatPairCode(session.code),
          rev: session.rev,
          audit: session.audit,
          photoIds: Array.from(session.photos.keys()),
          peers: peerList,
        });

        broadcastToSession(
          session,
          {
            type: 'peers:update',
            peers: peerList,
          },
          clientId
        );
        return;
      }

      // Authenticated message handlers
      if (msg.type === 'audit:push') {
        if (!isValidAuditPayload(msg.audit)) {
          sendJsonWs(ws, { type: 'error', message: 'Invalid audit update payload.' });
          return;
        }

        boundSession.rev += 1;
        boundSession.audit = msg.audit;
        boundSession.lastActivityAt = Date.now();

        sendJsonWs(ws, {
          type: 'audit:ack',
          rev: boundSession.rev,
          syncedAt: new Date().toISOString(),
        });

        broadcastToSession(
          boundSession,
          {
            type: 'audit:update',
            rev: boundSession.rev,
            audit: boundSession.audit,
            fromClientId: boundClientId,
            syncedAt: new Date().toISOString(),
          },
          boundClientId
        );
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (!boundSession || !boundClientId) return;
      const current = boundSession.peers.get(boundClientId);
      if (current && current.ws === ws) {
        boundSession.peers.delete(boundClientId);
        broadcastToSession(boundSession, {
          type: 'peers:update',
          peers: serializePeers(boundSession),
        });
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SOCA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SOCA server:', err);
  process.exit(1);
});
