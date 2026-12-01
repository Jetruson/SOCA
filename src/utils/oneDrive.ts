import { AppSettings, OneDriveSession } from '../types/soca';
import { dataUrlToBlob } from './mediaDb';

const SESSION_KEY = 'soca_onedrive_session_v1';

export function getRedirectUri(): string {
  return `${window.location.origin}/auth-callback.html`;
}

export function loadOneDriveSession(): OneDriveSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OneDriveSession;
    if (!parsed.accessToken || parsed.expiresAt <= Date.now() + 30_000) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveOneDriveSession(session: OneDriveSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore session storage errors
  }
}

function base64UrlEncode(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let str = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const randomBytes = new Uint8Array(48);
  window.crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes.buffer);
  const data = new TextEncoder().encode(verifier);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  const challenge = base64UrlEncode(digest);
  return { verifier, challenge };
}

export function resolveOneDriveFolderPath(
  template: string,
  branchName: string,
  auditDate: string
): string {
  const safeBranch =
    (branchName.trim() || 'Unnamed_Branch')
      .replace(/[<>:"/\\|?*]+/g, '')
      .replace(/\s+/g, '_') || 'Unnamed_Branch';
  const safeDate = (auditDate.trim() || new Date().toISOString().slice(0, 10)).replace(
    /[^0-9A-Za-z_-]/g,
    ''
  );

  const replaced = (template.trim() || '/SOCA_Audits/{Branch_Name}_{Date}/')
    .replace(/\{Branch_Name\}/gi, safeBranch)
    .replace(/\{Date\}/gi, safeDate);

  // Normalize leading/trailing slashes
  const cleaned = replaced.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  return cleaned || `SOCA_Audits/${safeBranch}_${safeDate}`;
}

/**
 * Initiates Microsoft Entra ID OAuth 2.0 Authorization Code + PKCE popup flow.
 * Opens Microsoft's provider URL directly (iframe-safe) and relays the code
 * back via /auth-callback.html postMessage.
 */
export async function authenticateOneDrivePopup(
  settings: AppSettings
): Promise<OneDriveSession> {
  const clientId = settings.oneDriveClientId.trim();
  const tenantId = settings.oneDriveTenantId.trim() || 'common';
  if (!clientId) {
    throw new Error('Enter your Microsoft Entra Application (Client) ID in Settings first.');
  }

  const { verifier, challenge } = await generatePkcePair();
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const redirectUri = getRedirectUri();

  const authParams = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: 'openid profile User.Read Files.ReadWrite',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });

  const authUrl = `https://login.microsoftonline.com/${encodeURIComponent(
    tenantId
  )}/oauth2/v2.0/authorize?${authParams.toString()}`;

  const popup = window.open(
    authUrl,
    'soca_onedrive_oauth',
    'width=540,height=680,menubar=no,toolbar=no,status=no'
  );

  if (!popup) {
    throw new Error(
      'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.'
    );
  }

  const code = await new Promise<string>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('OneDrive sign-in timed out. Please try again.'));
    }, 180_000);

    const pollClosed = window.setInterval(() => {
      if (popup.closed) {
        cleanup();
        reject(new Error('Sign-in window was closed before completing authentication.'));
      }
    }, 500);

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'SOCA_ONEDRIVE_OAUTH_CALLBACK') return;
      cleanup();
      if (event.data.error) {
        reject(
          new Error(
            event.data.errorDescription || `Microsoft sign-in failed (${event.data.error}).`
          )
        );
        return;
      }
      if (event.data.state !== state) {
        reject(new Error('OAuth state mismatch. Please retry sign-in.'));
        return;
      }
      if (!event.data.code) {
        reject(new Error('No authorization code returned by Microsoft Entra.'));
        return;
      }
      resolve(event.data.code as string);
    };

    const cleanup = () => {
      window.clearTimeout(timeout);
      window.clearInterval(pollClosed);
      window.removeEventListener('message', handleMessage);
    };

    window.addEventListener('message', handleMessage);
  });

  // Exchange authorization code + PKCE verifier for Graph API access token (SPA flow, no secret)
  const tokenBody = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    scope: 'openid profile User.Read Files.ReadWrite',
  });

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    }
  );

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description ||
        tokenData.error ||
        'Failed to exchange authorization code for OneDrive access token.'
    );
  }

  let userDisplayName = 'Microsoft Account';
  let userEmail = '';

  try {
    const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (meRes.ok) {
      const me = await meRes.json();
      userDisplayName = me.displayName || userDisplayName;
      userEmail = me.mail || me.userPrincipalName || '';
    }
  } catch {
    // Non-fatal; token still valid for Graph drive upload
  }

  const expiresInSec = typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600;
  const session: OneDriveSession = {
    accessToken: tokenData.access_token,
    expiresAt: Date.now() + expiresInSec * 1000,
    userDisplayName,
    userEmail,
  };

  saveOneDriveSession(session);
  return session;
}

/**
 * Uploads an image data URL directly to OneDrive via Microsoft Graph API:
 * PUT /v1.0/me/drive/root:/{folder}/{filename}:/content
 */
export async function uploadPhotoToOneDrive(params: {
  accessToken: string;
  folderPath: string;
  fileName: string;
  dataUrl: string;
}): Promise<{ webUrl: string; path: string }> {
  const safeFile = params.fileName
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, '_');

  const encodedPath = `${params.folderPath}/${safeFile}`
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  const endpoint = `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedPath}:/content`;
  const blob = dataUrlToBlob(params.dataUrl);

  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': blob.type || 'image/jpeg',
    },
    body: blob,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `OneDrive upload failed (${res.status}): ${errText.slice(0, 140) || res.statusText}`
    );
  }

  const data = await res.json();
  return {
    webUrl: data.webUrl || '',
    path: `/${params.folderPath}/${safeFile}`,
  };
}
