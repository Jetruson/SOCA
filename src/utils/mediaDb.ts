const DB_NAME = 'soca_media_db';
const DB_VERSION = 1;
const STORE_NAME = 'photos';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function savePhotoDataUrl(photoId: string, dataUrl: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(dataUrl, photoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save photo'));
  });
}

export async function getPhotoDataUrl(photoId: string): Promise<string | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(photoId);
    req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
    req.onerror = () => reject(req.error ?? new Error('Failed to read photo'));
  });
}

export async function deletePhotoDataUrl(photoId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(photoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete photo'));
  });
}

export async function getPhotosMap(photoIds: string[]): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (photoIds.length === 0) return result;
  const db = await openDb();
  await Promise.all(
    photoIds.map(
      (id) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(id);
          req.onsuccess = () => {
            if (typeof req.result === 'string') {
              result[id] = req.result;
            }
            resolve();
          };
          req.onerror = () => resolve();
        })
    )
  );
  return result;
}

/**
 * Compresses an uploaded/captured image File to a crisp JPEG data URL.
 * When `cropToSquare` is true (camera captures), crops to a centered 1:1 square.
 * Gallery uploads keep their original aspect ratio by default.
 */
export function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.82,
  cropToSquare = false
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;

        let sx = 0;
        let sy = 0;
        let sw = srcW;
        let sh = srcH;
        let outW = srcW;
        let outH = srcH;

        if (cropToSquare) {
          const squareEdge = Math.min(srcW, srcH);
          sx = Math.floor((srcW - squareEdge) / 2);
          sy = Math.floor((srcH - squareEdge) / 2);
          sw = squareEdge;
          sh = squareEdge;
          const targetEdge = Math.min(maxDimension, squareEdge);
          outW = targetEdge;
          outH = targetEdge;
        } else if (outW > maxDimension || outH > maxDimension) {
          if (outW >= outH) {
            outH = Math.round((outH * maxDimension) / outW);
            outW = maxDimension;
          } else {
            outW = Math.round((outW * maxDimension) / outH);
            outH = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Could not decode selected image file.'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Fetches a local bundled asset URL (e.g., generated sample audit photos)
 * and converts it into a JPEG data URL for IndexedDB and pptxgenjs embedding.
 */
export async function fetchAssetAsDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const file = new File([blob], 'sample.jpg', { type: blob.type || 'image/jpeg' });
    return await compressImageFile(file, 1280, 0.84);
  } catch {
    return null;
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
