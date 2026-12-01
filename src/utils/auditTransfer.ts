import { AuditRecord } from '../types/soca';
import { getPhotoDataUrl, savePhotoDataUrl } from './mediaDb';

export const TRANSFER_FORMAT = 'soca-transfer-v1' as const;
const MAX_TRANSFER_FILE_BYTES = 35 * 1024 * 1024; // 35 MB max import package
const MAX_SINGLE_PHOTO_BYTES = 2.5 * 1024 * 1024; // 2.5 MB per compressed photo
const MAX_IMPORT_PHOTOS = 100;
const PHOTO_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const DATA_URL_IMAGE_REGEX = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export interface SocaTransferPackage {
  format: typeof TRANSFER_FORMAT;
  exportedAt: string;
  audit: AuditRecord;
  photos: Record<string, string>;
}

export function isValidImageDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!DATA_URL_IMAGE_REGEX.test(value)) return false;
  const commaIdx = value.indexOf(',');
  if (commaIdx === -1) return false;
  const approxBytes = Math.floor(((value.length - commaIdx - 1) * 3) / 4);
  return approxBytes > 0 && approxBytes <= MAX_SINGLE_PHOTO_BYTES;
}

export function isValidAuditRecordShape(value: unknown): value is AuditRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.trim().length > 0 &&
    obj.id.length <= 120 &&
    typeof obj.branchName === 'string' &&
    typeof obj.branchCode === 'string' &&
    typeof obj.auditDate === 'string' &&
    Array.isArray(obj.sections) &&
    typeof obj.responses === 'object' &&
    obj.responses !== null &&
    !Array.isArray(obj.responses)
  );
}

export async function buildAuditTransferPackage(
  audit: AuditRecord,
  photoUrls: Record<string, string>
): Promise<SocaTransferPackage> {
  const photos: Record<string, string> = {};
  const photoIds = new Set<string>();

  for (const resp of Object.values(audit.responses)) {
    for (const p of resp.photos) {
      if (PHOTO_ID_REGEX.test(p.id)) {
        photoIds.add(p.id);
      }
    }
  }

  for (const photoId of photoIds) {
    const dataUrl =
      photoUrls[photoId] ?? (await getPhotoDataUrl(photoId).catch(() => null));
    if (dataUrl && isValidImageDataUrl(dataUrl)) {
      photos[photoId] = dataUrl;
    }
  }

  return {
    format: TRANSFER_FORMAT,
    exportedAt: new Date().toISOString(),
    audit,
    photos,
  };
}

function buildSafeTransferFileName(audit: AuditRecord): string {
  const branchSlug = (audit.branchName || audit.branchCode || 'Store_Audit')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const dateSlug = (audit.auditDate || new Date().toISOString().slice(0, 10)).replace(
    /[^0-9-]/g,
    ''
  );
  return `SOCA_${branchSlug || 'Audit'}_${dateSlug}.soca.json`;
}

export async function exportOrShareAuditPackage(
  audit: AuditRecord,
  photoUrls: Record<string, string>,
  preferNativeShare = false
): Promise<{
  method: 'shared' | 'downloaded' | 'cancelled';
  fileName: string;
  photoCount: number;
}> {
  const pkg = await buildAuditTransferPackage(audit, photoUrls);
  const fileName = buildSafeTransferFileName(audit);
  const jsonString = JSON.stringify(pkg);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const photoCount = Object.keys(pkg.photos).length;

  if (preferNativeShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], fileName, { type: 'application/json' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `SOCA Audit — ${audit.branchName || 'Store Inspection'}`,
          text: 'SOCA compliance audit package with scores, notes, and evidence photos.',
          files: [file],
        });
        return { method: 'shared', fileName, photoCount };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { method: 'cancelled', fileName, photoCount };
      }
      // Fall through to standard file download if native share failed
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { method: 'downloaded', fileName, photoCount };
}

export async function parseAndImportAuditPackage(file: File): Promise<{
  audit: AuditRecord;
  photos: Record<string, string>;
  photoCount: number;
}> {
  if (file.size === 0) {
    throw new Error('Selected transfer file is empty.');
  }
  if (file.size > MAX_TRANSFER_FILE_BYTES) {
    throw new Error('Transfer file exceeds the 35 MB safety limit.');
  }

  let parsed: unknown;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Could not read file. Make sure you selected a valid .soca.json audit file.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Unrecognized transfer file format.');
  }

  const pkg = parsed as Record<string, unknown>;
  if (pkg.format !== TRANSFER_FORMAT || !isValidAuditRecordShape(pkg.audit)) {
    throw new Error('This file is not a valid SOCA audit transfer package (.soca.json).');
  }

  const rawPhotos =
    pkg.photos && typeof pkg.photos === 'object' && !Array.isArray(pkg.photos)
      ? (pkg.photos as Record<string, unknown>)
      : {};

  const importedPhotos: Record<string, string> = {};
  let count = 0;
  for (const [photoId, value] of Object.entries(rawPhotos)) {
    if (count >= MAX_IMPORT_PHOTOS) break;
    if (!PHOTO_ID_REGEX.test(photoId)) continue;
    if (!isValidImageDataUrl(value)) continue;
    await savePhotoDataUrl(photoId, value);
    importedPhotos[photoId] = value;
    count += 1;
  }

  const sanitizedAudit: AuditRecord = {
    ...pkg.audit,
    capOverrides:
      pkg.audit.capOverrides && typeof pkg.audit.capOverrides === 'object'
        ? pkg.audit.capOverrides
        : {},
    updatedAt: pkg.audit.updatedAt || new Date().toISOString(),
  };

  return {
    audit: sanitizedAudit,
    photos: importedPhotos,
    photoCount: count,
  };
}
