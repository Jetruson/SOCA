import React from 'react';
import { ExternalLink, Trash2, X, Cloud, HardDrive } from 'lucide-react';
import { PhotoEvidenceMeta } from '../types/soca';

interface PhotoLightboxProps {
  photo: PhotoEvidenceMeta;
  imageSrc: string | null;
  itemTitle: string;
  onClose: () => void;
  onCaptionChange?: (caption: string) => void;
  onDelete?: () => void;
}

export const PhotoLightbox: React.FC<PhotoLightboxProps> = ({
  photo,
  imageSrc,
  itemTitle,
  onClose,
  onCaptionChange,
  onDelete,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo evidence for ${itemTitle}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200/90 bg-[#FCFDFE] shadow-2xl dark:border-slate-700/80 dark:bg-[#131D2E]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200/90 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {itemTitle}
            </h3>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {photo.fileName} · {new Date(photo.capturedAt).toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Image viewport */}
        <div className="flex max-h-[58vh] items-center justify-center bg-slate-900 p-3 dark:bg-[#080E1A]">
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={photo.caption || itemTitle}
              referrerPolicy="no-referrer"
              className="max-h-[54vh] w-auto max-w-full rounded-xl object-contain"
            />
          ) : (
            <div className="flex h-64 w-full flex-col items-center justify-center text-slate-400">
              <HardDrive className="mb-2 h-8 w-8" />
              <span className="text-sm">Image preview unavailable</span>
            </div>
          )}
        </div>

        {/* Caption & metadata footer */}
        <div className="space-y-4 p-5">
          {onCaptionChange ? (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Photo Caption (included on PowerPoint slide)
              </label>
              <input
                type="text"
                value={photo.caption}
                onChange={(e) => onCaptionChange(e.target.value)}
                placeholder="Describe what this photo shows..."
                className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
              />
            </div>
          ) : (
            photo.caption && (
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {photo.caption}
              </p>
            )
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              {photo.syncStatus === 'synced' && photo.oneDriveUrl ? (
                <>
                  <Cloud className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Synced to OneDrive
                  </span>
                  <span aria-hidden="true">·</span>
                  <a
                    href={photo.oneDriveUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-sky-400 hover:underline"
                  >
                    Open in OneDrive
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </>
              ) : (
                <>
                  <HardDrive className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Stored Locally — Configure OneDrive in Settings to Sync</span>
                </>
              )}
            </div>

            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-900/60 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-4 w-4" />
                Remove Photo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
