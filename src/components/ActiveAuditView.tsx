import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudUpload,
  ExternalLink,
  HardDrive,
  ImagePlus,
  Layers,
  Loader2,
  MessageSquarePlus,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Square,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  AuditRecord,
  AuditScoreSummary,
  ItemResponse,
  OneDriveSession,
  PhotoEvidenceMeta,
  TemplateSection,
} from '../types/soca';
import { getIncludedSectionIdSet } from '../utils/scoring';
import { PhotoLightbox } from './PhotoLightbox';
import { SquareCameraModal } from './SquareCameraModal';

interface ActiveAuditViewProps {
  audit: AuditRecord;
  scoreSummary: AuditScoreSummary;
  photoUrls: Record<string, string>;
  oneDriveSession: OneDriveSession | null;
  onUpdateAuditMeta: (
    patch: Partial<
      Pick<
        AuditRecord,
        'branchName' | 'branchCode' | 'auditDate' | 'auditorName' | 'storeManager' | 'status'
      >
    >
  ) => void;
  onUpdateSelectedSections: (sectionIds: string[]) => void;
  onUpdateItemResponse: (itemId: string, updater: (prev: ItemResponse) => ItemResponse) => void;
  onAttachPhotos: (
    itemId: string,
    files: FileList | File[] | null,
    options?: { cropToSquare?: boolean }
  ) => Promise<void>;
  onDeletePhoto: (itemId: string, photoId: string) => Promise<void>;
  onRetryPhotoSync: (itemId: string, photoId: string) => Promise<void>;
  onStartNewAudit: () => void;
  onGoToSummary: () => void;
}

const EMPTY_RESPONSE: ItemResponse = {
  score: null,
  isNA: false,
  notes: '',
  photos: [],
};

type ItemFilterMode = 'all' | 'unchecked' | 'findings';

export const ActiveAuditView: React.FC<ActiveAuditViewProps> = ({
  audit,
  scoreSummary,
  photoUrls,
  oneDriveSession,
  onUpdateAuditMeta,
  onUpdateSelectedSections,
  onUpdateItemResponse,
  onAttachPhotos,
  onDeletePhoto,
  onRetryPhotoSync,
  onStartNewAudit,
  onGoToSummary,
}) => {
  const includedSet = useMemo(() => getIncludedSectionIdSet(audit), [audit]);

  const includedSections = useMemo(
    () => audit.sections.filter((s) => includedSet.has(s.id)),
    [audit.sections, includedSet]
  );

  const [activeSectionId, setActiveSectionId] = useState<string>(
    includedSections[0]?.id ?? audit.sections[0]?.id ?? ''
  );
  const [metaExpanded, setMetaExpanded] = useState<boolean>(!audit.branchName);
  const [mobileStoreSheetOpen, setMobileStoreSheetOpen] = useState<boolean>(false);
  const [scopeOpen, setScopeOpen] = useState<boolean>(false);
  const [itemFilter, setItemFilter] = useState<ItemFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [partialOpenMap, setPartialOpenMap] = useState<Record<string, boolean>>({});
  const [expandedNotesMap, setExpandedNotesMap] = useState<Record<string, boolean>>({});
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    itemId: string;
    itemTitle: string;
    photoId: string;
  } | null>(null);
  const [cameraModalState, setCameraModalState] = useState<{
    itemId: string;
    itemCode: string;
    itemTitle: string;
  } | null>(null);

  const galleryInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    setMetaExpanded(!audit.branchName.trim());
    setItemFilter('all');
    setSearchQuery('');
    setActiveSectionId((prev) => {
      const nextIncluded = getIncludedSectionIdSet(audit);
      if (nextIncluded.has(prev)) return prev;
      return (
        audit.sections.find((s) => nextIncluded.has(s.id))?.id ??
        audit.sections[0]?.id ??
        ''
      );
    });
  }, [audit.id]);

  // Lock background scroll and listen for Escape while mobile Store Info sheet is open
  useEffect(() => {
    if (!mobileStoreSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileStoreSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileStoreSheetOpen]);

  // Keep activeSectionId pointing to an included section
  const currentSection = useMemo(() => {
    return (
      includedSections.find((s) => s.id === activeSectionId) ??
      includedSections[0] ??
      null
    );
  }, [includedSections, activeSectionId]);

  const currentSectionIndex = useMemo(() => {
    if (!currentSection) return 0;
    return Math.max(
      0,
      includedSections.findIndex((s) => s.id === currentSection.id)
    );
  }, [includedSections, currentSection]);

  const currentSectionSummary = useMemo(() => {
    if (!currentSection) return null;
    return (
      scoreSummary.sectionSummaries.find((s) => s.sectionId === currentSection.id) ??
      null
    );
  }, [scoreSummary.sectionSummaries, currentSection]);

  // Group all sections by pillar for the Scope Picker and Desktop Sidebar
  const pillarGroups = useMemo(() => {
    const map = new Map<string, TemplateSection[]>();
    for (const sec of audit.sections) {
      const key = sec.pillar || 'General Compliance';
      const list = map.get(key) ?? [];
      list.push(sec);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([pillar, sections]) => ({
      pillar,
      sections,
      totalWeight: sections.reduce((sum, s) => sum + s.weight, 0),
    }));
  }, [audit.sections]);

  const includedPillarGroups = useMemo(() => {
    return pillarGroups
      .map((g) => ({
        ...g,
        sections: g.sections.filter((s) => includedSet.has(s.id)),
      }))
      .filter((g) => g.sections.length > 0);
  }, [pillarGroups, includedSet]);

  const sectionSummaryById = useMemo(() => {
    const map = new Map(
      scoreSummary.allSectionSummaries.map((s) => [s.sectionId, s])
    );
    return map;
  }, [scoreSummary.allSectionSummaries]);

  // Filtered checklist items inside currentSection
  const filteredItems = useMemo(() => {
    if (!currentSection) return [];
    const q = searchQuery.trim().toLowerCase();
    return currentSection.items.filter((item) => {
      const resp = audit.responses[item.id];
      if (itemFilter === 'unchecked') {
        if (resp?.isNA || (resp && resp.score !== null)) return false;
      } else if (itemFilter === 'findings') {
        if (!resp || resp.isNA || resp.score === null || resp.score >= item.maxPoints) {
          return false;
        }
      }
      if (q) {
        const hay = `${item.code} ${item.title} ${item.criteria} ${resp?.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [audit.responses, currentSection, itemFilter, searchQuery]);

  const handleToggleSectionInScope = (sectionId: string) => {
    const next = new Set(includedSet);
    if (next.has(sectionId)) {
      if (next.size <= 1) return; // Always keep at least 1 section selected
      next.delete(sectionId);
    } else {
      next.add(sectionId);
    }
    const ordered = audit.sections
      .filter((s) => next.has(s.id))
      .map((s) => s.id);
    onUpdateSelectedSections(ordered);
    if (!next.has(activeSectionId) && ordered[0]) {
      setActiveSectionId(ordered[0]);
    }
  };

  const handleSelectPillarOnly = (pillarSections: TemplateSection[]) => {
    const ids = pillarSections.map((s) => s.id);
    if (ids.length === 0) return;
    onUpdateSelectedSections(ids);
    setActiveSectionId(ids[0]);
  };

  const handleSelectAllSections = () => {
    const allIds = audit.sections.map((s) => s.id);
    onUpdateSelectedSections(allIds);
  };

  const handleJumpToSection = (sectionId: string) => {
    if (!includedSet.has(sectionId)) {
      const next = audit.sections
        .filter((s) => includedSet.has(s.id) || s.id === sectionId)
        .map((s) => s.id);
      onUpdateSelectedSections(next);
    }
    setActiveSectionId(sectionId);
    setScopeOpen(false);
    setItemFilter('all');
    setSearchQuery('');
  };

  const handleSetScore = (itemId: string, score: number, maxPoints: number) => {
    onUpdateItemResponse(itemId, (prev) => ({
      ...prev,
      isNA: false,
      score: Math.max(0, Math.min(maxPoints, Number(score.toFixed(1)))),
    }));
  };

  const handleSetNA = (itemId: string) => {
    setPartialOpenMap((prev) => ({ ...prev, [itemId]: false }));
    onUpdateItemResponse(itemId, (prev) => ({
      ...prev,
      isNA: true,
      score: null,
    }));
  };

  const handleToggleSubStep = (itemId: string, stepIdx: number) => {
    onUpdateItemResponse(itemId, (prev) => {
      const existing = new Set(prev.checkedSubSteps ?? []);
      if (existing.has(stepIdx)) existing.delete(stepIdx);
      else existing.add(stepIdx);
      return {
        ...prev,
        checkedSubSteps: Array.from(existing).sort((a, b) => a - b),
      };
    });
  };

  const handleSetAllSubSteps = (itemId: string, totalSteps: number, checkAll: boolean) => {
    onUpdateItemResponse(itemId, (prev) => ({
      ...prev,
      checkedSubSteps: checkAll
        ? Array.from({ length: totalSteps }, (_, i) => i)
        : [],
    }));
  };

  const handleFilesSelected = async (
    itemId: string,
    files: FileList | File[] | null,
    cropToSquare = false
  ) => {
    if (!files || files.length === 0) return;
    setUploadingItemId(itemId);
    try {
      await onAttachPhotos(itemId, files, { cropToSquare });
    } finally {
      setUploadingItemId(null);
      const galEl = galleryInputsRef.current[itemId];
      if (galEl) galEl.value = '';
    }
  };

  const activeLightboxPhoto: PhotoEvidenceMeta | null = useMemo(() => {
    if (!lightboxState) return null;
    const resp = audit.responses[lightboxState.itemId];
    return resp?.photos.find((p) => p.id === lightboxState.photoId) ?? null;
  }, [audit.responses, lightboxState]);

  const statusTone =
    scoreSummary.status === 'Exemplary'
      ? 'text-emerald-700 dark:text-emerald-400'
      : scoreSummary.status === 'Compliant'
      ? 'text-amber-700 dark:text-amber-400'
      : scoreSummary.status === 'Action Required'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-600 dark:text-slate-400';

  return (
    <div className="space-y-5">
      {/* Branch Metadata + Selective Section Launcher Bar */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        {/* Mobile & Tablet Compact Single-Row Bar (< lg): Collapsed by default, opens slide-up sheet */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileStoreSheetOpen(true)}
            className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center text-left focus:outline-none"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`truncate text-sm font-bold ${
                  audit.branchName.trim()
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-[#0F2942] dark:text-sky-300'
                }`}
              >
                {audit.branchName.trim() || 'Add Store Info'}
              </span>
              {audit.branchCode.trim() && (
                <span className="shrink-0 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  · {audit.branchCode.trim()}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {audit.branchName.trim()
                ? `${audit.auditDate}${audit.auditorName.trim() ? ` · ${audit.auditorName.trim()}` : ''}`
                : `Tap to set branch & auditor · ${audit.auditDate}`}
              {audit.submittedAt && (
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {' '}· Submitted
                </span>
              )}
            </p>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileStoreSheetOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={mobileStoreSheetOpen}
              className="relative inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-[#F3F5F8] px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Store className="h-3.5 w-3.5 text-[#0F2942] dark:text-sky-400 shrink-0" />
              <span>Store</span>
              {!audit.branchName.trim() && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-sky-400 shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setScopeOpen((v) => !v)}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                scopeOpen || scoreSummary.isPartialScope
                  ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                  : 'border-slate-300/90 bg-[#FCFDFE] text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700/80'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono tabular-nums">
                <span className="hidden sm:inline font-sans">Sections </span>
                {scoreSummary.selectedSectionCount}/{scoreSummary.totalSectionCount}
              </span>
            </button>
          </div>
        </div>

        {/* Desktop Branch Metadata Header & Inline Form (lg+ unchanged) */}
        <div className="hidden lg:block">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
            <button
              type="button"
              onClick={() => setMetaExpanded((v) => !v)}
              className="min-w-0 flex-1 text-left focus:outline-none"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="truncate text-base font-bold text-slate-900 dark:text-slate-100">
                  {audit.branchName.trim() || 'New Store Inspection'}
                </h2>
                {audit.branchCode.trim() && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="font-mono text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                      {audit.branchCode.trim()}
                    </span>
                  </>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {audit.auditDate} · Auditor: {audit.auditorName || 'Unassigned'} · Manager:{' '}
                {audit.storeManager || 'Unassigned'}
                {audit.submittedAt && (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {' '}· Submitted
                  </span>
                )}
              </p>
            </button>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setScopeOpen((v) => !v)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  scopeOpen || scoreSummary.isPartialScope
                    ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-slate-300/90 bg-[#FCFDFE] text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700/80'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>
                  Sections ({scoreSummary.selectedSectionCount}/{scoreSummary.totalSectionCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMetaExpanded((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200/90 bg-[#F3F5F8] px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {metaExpanded ? 'Hide Store Info' : 'Store Info'}
                {metaExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Desktop Store Metadata Form */}
          {metaExpanded && (
            <div className="border-t border-slate-200/90 px-6 py-4 dark:border-slate-800">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="lg:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Store / Branch Name
                  </label>
                  <input
                    type="text"
                    value={audit.branchName}
                    onChange={(e) => onUpdateAuditMeta({ branchName: e.target.value })}
                    placeholder="e.g., Downtown Flagship Showroom"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Branch Code
                  </label>
                  <input
                    type="text"
                    value={audit.branchCode}
                    onChange={(e) => onUpdateAuditMeta({ branchCode: e.target.value })}
                    placeholder="STR-104"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Audit Date
                  </label>
                  <input
                    type="date"
                    value={audit.auditDate}
                    onChange={(e) => onUpdateAuditMeta({ auditDate: e.target.value })}
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Auditor Name
                  </label>
                  <input
                    type="text"
                    value={audit.auditorName}
                    onChange={(e) => onUpdateAuditMeta({ auditorName: e.target.value })}
                    placeholder="Field auditor"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Store Manager / OIC on Duty
                  </label>
                  <input
                    type="text"
                    value={audit.storeManager}
                    onChange={(e) => onUpdateAuditMeta({ storeManager: e.target.value })}
                    placeholder="Manager name for CAP acknowledgement"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>
                <div className="flex items-end justify-end gap-2.5 sm:col-span-2">
                  <button
                    type="button"
                    onClick={onStartNewAudit}
                    className="min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    Start Fresh Audit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateAuditMeta({ status: 'completed' });
                      onGoToSummary();
                    }}
                    className="min-h-[46px] rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
                  >
                    Finish &amp; Review Report
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Selective Section Picker & Start-Anywhere Launcher */}
        {scopeOpen && (
          <div className="border-t border-slate-200/90 bg-[#F3F5F8]/80 px-4 py-4 sm:px-5 lg:px-6 space-y-4 dark:border-slate-800 dark:bg-[#0F172A]/80">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Choose Sections to Audit or Start Anywhere
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Toggle individual sections or pick a pillar. When auditing a subset, selected
                  section weights automatically re-weight proportionally to{' '}
                  <strong className="font-mono text-[#0F2942] dark:text-sky-300">100%</strong>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSelectAllSections}
                  className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    !scoreSummary.isPartialScope
                      ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                      : 'border-slate-300/90 bg-[#FCFDFE] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  All 13 (100%)
                </button>
                {pillarGroups.map((group) => {
                  const pillarIds = group.sections.map((s) => s.id);
                  const isExactPillar =
                    pillarIds.length === includedSet.size &&
                    pillarIds.every((id) => includedSet.has(id));
                  const shortPillar = group.pillar.split(' ')[0];
                  return (
                    <button
                      key={group.pillar}
                      type="button"
                      onClick={() => handleSelectPillarOnly(group.sections)}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        isExactPillar
                          ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                          : 'border-slate-300/90 bg-[#FCFDFE] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      Pillar {shortPillar} ({group.totalWeight}%)
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {pillarGroups.map((group) => (
                <div
                  key={group.pillar}
                  className="rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]"
                >
                  <div className="flex items-center justify-between border-b border-slate-200/70 bg-[#EEF2F6]/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-[#0F172A]/70">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {group.pillar}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Base {group.totalWeight}%
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                    {group.sections.map((sec) => {
                      const isChecked = includedSet.has(sec.id);
                      const sum = sectionSummaryById.get(sec.id);
                      return (
                        <div
                          key={sec.id}
                          className="flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleSectionInScope(sec.id)}
                            className="flex min-h-[42px] min-w-0 flex-1 items-center gap-2.5 text-left"
                          >
                            {isChecked ? (
                              <CheckSquare className="h-4 w-4 shrink-0 text-[#0F2942] dark:text-sky-400" />
                            ) : (
                              <Square className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                            )}
                            <div className="min-w-0">
                              <p
                                className={`truncate text-xs font-semibold ${
                                  isChecked
                                    ? 'text-slate-900 dark:text-slate-100'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                <span className="font-mono">{sec.code}</span> ·{' '}
                                {sec.items.length} items
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                Base {sec.weight}%
                                {isChecked && scoreSummary.isPartialScope && sum
                                  ? ` → Eff. ${sum.effectiveWeight.toFixed(1)}%`
                                  : ''}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleJumpToSection(sec.id)}
                            className="min-h-[38px] rounded-lg border border-slate-200/90 bg-[#F3F5F8] px-3 py-1.5 text-[11px] font-semibold text-[#0F2942] hover:border-[#0F2942] hover:bg-[#FCFDFE] dark:border-slate-700 dark:bg-slate-800/80 dark:text-sky-300 dark:hover:border-sky-400 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            Start Here
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/90 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <span>
                Active Scope:{' '}
                <strong className="font-mono text-[#0F2942] dark:text-sky-300 tabular-nums">
                  {scoreSummary.selectedSectionCount} sections · {scoreSummary.totalItems} items
                </strong>
                {scoreSummary.isPartialScope
                  ? ` (Re-weighted from ${scoreSummary.selectedBaseWeight}% base → 100%)`
                  : ' (Full 100% template)'}
              </span>
              <button
                type="button"
                onClick={() => setScopeOpen(false)}
                className="min-h-[40px] rounded-xl bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                Done Selecting
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Focused Audit Re-Weighting Notice */}
      {scoreSummary.isPartialScope && !scopeOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-200/90 bg-blue-50/70 px-4 py-3 text-xs text-[#0F2942] dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200">
          <p>
            <strong>Focused Audit Active:</strong> Auditing{' '}
            <span className="font-mono font-semibold tabular-nums">
              {scoreSummary.selectedSectionCount} of {scoreSummary.totalSectionCount}
            </span>{' '}
            sections ({scoreSummary.selectedBaseWeight}% base weight proportionally re-weighted to{' '}
            <span className="font-mono font-semibold">100%</span>).
          </p>
          <button
            type="button"
            onClick={() => setScopeOpen(true)}
            className="font-semibold underline whitespace-nowrap"
          >
            Change Sections
          </button>
        </div>
      )}

      {/* Weight mismatch warning if template weights != 100% */}
      {scoreSummary.totalWeightConfigured !== 100 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300/90 bg-amber-50/80 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <p>
            Template section weights currently total{' '}
            <strong className="font-mono tabular-nums">
              {scoreSummary.totalWeightConfigured}%
            </strong>{' '}
            (recommended: 100%). Update weights in Template Manager for future audits.
          </p>
        </div>
      )}

      {/* Mobile & Tablet Horizontal Section Switcher */}
      <div className="lg:hidden">
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {includedSections.map((section) => {
            const secSum = sectionSummaryById.get(section.id);
            const isActive = section.id === currentSection?.id;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => {
                  setActiveSectionId(section.id);
                  setItemFilter('all');
                  setSearchQuery('');
                }}
                className={`flex min-h-[46px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-slate-200/90 bg-[#FCFDFE] text-slate-700 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="font-mono">{section.code}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isActive
                      ? 'text-slate-200 dark:text-slate-900/80'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {secSum?.checkedCount}/{secSum?.totalItems}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Workspace: Desktop Pillar-Grouped Section Outline + Active Checklist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Desktop Section Sidebar */}
        <aside className="hidden lg:col-span-4 lg:block sticky top-20 space-y-4">
          <div className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
            <div className="flex items-center justify-between border-b border-slate-200/90 px-4 py-3.5 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Sections ({scoreSummary.selectedSectionCount}/{scoreSummary.totalSectionCount})
              </p>
              <button
                type="button"
                onClick={() => setScopeOpen((v) => !v)}
                className="text-xs font-semibold text-[#0F2942] dark:text-sky-300 hover:underline"
              >
                {scopeOpen ? 'Close Picker' : 'Select Sections'}
              </button>
            </div>

            <div className="max-h-[54vh] overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800">
              {includedPillarGroups.map((group) => (
                <div key={group.pillar}>
                  <div className="bg-[#EEF2F6]/80 px-4 py-2 text-[11px] font-bold text-slate-600 dark:bg-[#0F172A]/80 dark:text-slate-400">
                    {group.pillar}
                  </div>
                  <div className="divide-y divide-slate-200/50 dark:divide-slate-800/70">
                    {group.sections.map((section) => {
                      const secSum = sectionSummaryById.get(section.id);
                      const isActive = section.id === currentSection?.id;
                      const pctDisplay =
                        secSum?.sectionPercent !== null && secSum?.sectionPercent !== undefined
                          ? `${secSum.sectionPercent.toFixed(0)}%`
                          : 'N/A';

                      return (
                        <button
                          key={section.id}
                          type="button"
                          onClick={() => {
                            setActiveSectionId(section.id);
                            setItemFilter('all');
                            setSearchQuery('');
                          }}
                          className={`flex w-full items-center justify-between gap-2.5 px-4 py-3 text-left transition-colors ${
                            isActive
                              ? 'bg-[#0F2942]/[0.07] text-[#0F2942] dark:bg-sky-500/15 dark:text-sky-200'
                              : 'bg-[#FCFDFE] text-slate-700 hover:bg-[#F3F5F8] dark:bg-[#131D2E] dark:text-slate-300 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`truncate text-xs font-bold ${
                                isActive
                                  ? 'text-[#0F2942] dark:text-sky-200'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              <span className="font-mono">{section.code}</span> ·{' '}
                              {section.description.split(',')[0]}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {scoreSummary.isPartialScope && secSum
                                ? `${secSum.baseWeight}%→${secSum.effectiveWeight.toFixed(1)}%`
                                : `${section.weight}%`}{' '}
                              · {secSum?.checkedCount}/{secSum?.totalItems} checked
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                              {pctDisplay}
                            </p>
                            <p className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                              {secSum?.earnedPoints}/{secSum?.applicableMaxPoints}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Real-time Score Formula Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 space-y-3.5 dark:border-slate-800 dark:bg-[#131D2E]">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Live Weighted Score
              </span>
              <span className={`text-xs font-semibold ${statusTone}`}>
                {scoreSummary.status}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-3xl font-bold tracking-tight text-[#0F2942] dark:text-sky-300 tabular-nums">
                {scoreSummary.totalWeightedScore.toFixed(1)}%
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {scoreSummary.checkedItems} / {scoreSummary.totalItems} items
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[#0F2942] dark:bg-sky-400 transition-all duration-200"
                style={{ width: `${scoreSummary.completionPercent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>FC {scoreSummary.passedItems}</span>
              <span>PC {scoreSummary.partialItems}</span>
              <span>NC {scoreSummary.failedItems}</span>
              <span>N/A {scoreSummary.naItems}</span>
            </div>
            <button
              type="button"
              onClick={onGoToSummary}
              className="w-full min-h-[46px] rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
            >
              View Executive Summary &amp; PPTX
            </button>
          </div>
        </aside>

        {/* Active Section Header + Spacious Calm Checkpoint Cards */}
        {currentSection && currentSectionSummary && (
          <div className="lg:col-span-8 space-y-4">
            {/* Section Summary & Filter Card */}
            <div className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] px-4 py-4 sm:px-5 lg:px-6 space-y-4 dark:border-slate-800 dark:bg-[#131D2E]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {currentSection.pillar} · Section {currentSectionIndex + 1} of{' '}
                    {includedSections.length} ·{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      {scoreSummary.isPartialScope
                        ? `Base ${currentSectionSummary.baseWeight}% → Eff. ${currentSectionSummary.effectiveWeight.toFixed(1)}%`
                        : `Weight ${currentSectionSummary.baseWeight}%`}
                    </span>
                  </p>
                  <h2 className="mt-1 text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                    {currentSection.title}
                  </h2>
                  {currentSection.description && (
                    <p className="mt-1 text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {currentSection.description}
                    </p>
                  )}
                </div>
                <div className="text-left sm:text-right shrink-0">
                  <p className="font-mono text-2xl font-bold text-[#0F2942] dark:text-sky-300 tabular-nums">
                    {currentSectionSummary.sectionPercent !== null
                      ? `${currentSectionSummary.sectionPercent.toFixed(1)}%`
                      : 'N/A'}
                  </p>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {currentSectionSummary.earnedPoints} /{' '}
                    {currentSectionSummary.applicableMaxPoints} pts · +
                    {currentSectionSummary.weightedContribution.toFixed(1)}% weighted
                  </p>
                </div>
              </div>

              {/* Quick Filter + Search Bar for dense sections */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-t border-slate-200/80 pt-3.5 dark:border-slate-800">
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#EEF2F6] p-1 sm:inline-flex dark:bg-[#0F172A]">
                  {(
                    [
                      { id: 'all', label: `All (${currentSection.items.length})` },
                      {
                        id: 'unchecked',
                        label: `Pending (${
                          currentSection.items.length - currentSectionSummary.checkedCount
                        })`,
                      },
                      {
                        id: 'findings',
                        label: `PC / NC (${
                          currentSectionSummary.partialCount + currentSectionSummary.failedCount
                        })`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setItemFilter(tab.id)}
                      className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        itemFilter === tab.id
                          ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:max-w-[250px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter checkpoints..."
                    className="w-full min-h-[42px] rounded-xl border border-slate-200/90 bg-[#FCFDFE] pl-9 pr-3 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                  />
                </div>
              </div>
            </div>

            {/* Spacious Calm Individual Checkpoint Cards */}
            {filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] px-6 py-12 text-center dark:border-slate-800 dark:bg-[#131D2E]">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No checkpoints match the current filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setItemFilter('all');
                    setSearchQuery('');
                  }}
                  className="mt-2.5 inline-flex min-h-[40px] items-center rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[#0F2942] dark:text-sky-300 hover:underline"
                >
                  Show all {currentSection.items.length} checkpoints
                </button>
              </div>
            ) : (
              <div className="space-y-3.5 sm:space-y-4">
                {filteredItems.map((item) => {
                  const resp = audit.responses[item.id] ?? EMPTY_RESPONSE;
                  const isNA = resp.isNA;
                  const score = resp.score;
                  const isStandardTwoPoint = item.maxPoints === 2;
                  const isPass = !isNA && score !== null && score >= item.maxPoints;
                  const isFail = !isNA && score === 0;
                  const isPartial =
                    !isNA && score !== null && score > 0 && score < item.maxPoints;
                  const showCustomPartialSlider =
                    !isStandardTwoPoint && (isPartial || Boolean(partialOpenMap[item.id]));
                  const needsNoteHighlight = !isNA && score !== null && score < item.maxPoints;
                  const hasNote = resp.notes.trim().length > 0;
                  const showNoteBox =
                    needsNoteHighlight || hasNote || Boolean(expandedNotesMap[item.id]);
                  const checkedSteps = resp.checkedSubSteps ?? [];

                  return (
                    <article
                      key={item.id}
                      className={`rounded-2xl border p-4 sm:p-5 lg:p-6 transition-colors ${
                        isFail
                          ? 'border-red-200/90 bg-red-50/45 dark:border-red-900/60 dark:bg-red-950/20'
                          : isPartial
                          ? 'border-amber-200/90 bg-amber-50/45 dark:border-amber-900/60 dark:bg-amber-950/20'
                          : isPass
                          ? 'border-emerald-200/80 bg-[#FCFDFE] dark:border-emerald-900/50 dark:bg-[#131D2E]'
                          : 'border-slate-200/90 bg-[#FCFDFE] dark:border-slate-800 dark:bg-[#131D2E]'
                      }`}
                    >
                      {/* Code, Title & Live Rating Readout */}
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-xs font-bold text-[#0F2942] dark:text-sky-300 shrink-0">
                              {item.code}
                            </span>
                            <h3 className="text-[15px] sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                              {item.title}
                            </h3>
                          </div>
                          {item.criteria && (
                            <p className="mt-1.5 text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                              {item.criteria}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`font-mono text-xs font-bold tabular-nums ${
                              isNA
                                ? 'text-slate-500 dark:text-slate-400'
                                : isPass
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : isPartial
                                ? 'text-amber-700 dark:text-amber-400'
                                : isFail
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isNA
                              ? 'N/A (Excluded)'
                              : score === null
                              ? `— / ${item.maxPoints} pts`
                              : isStandardTwoPoint
                              ? isPass
                                ? 'FC · 2 / 2 pts'
                                : isFail
                                ? 'NC · 0 / 2 pts'
                                : `PC · ${score} / 2 pts`
                              : `${score} / ${item.maxPoints} pts`}
                          </p>
                        </div>
                      </div>

                      {/* Interactive 12-Step Observation Guide (used on IV.D.1) */}
                      {item.subSteps && item.subSteps.length > 0 && (
                        <div className="mt-4 rounded-xl border border-slate-200/90 bg-[#F3F5F8] p-3.5 space-y-3 dark:border-slate-800 dark:bg-[#0F172A]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#0F2942] dark:text-sky-300">
                              Customer Service Observation Checklist (
                              <span className="font-mono tabular-nums">
                                {checkedSteps.length}/{item.subSteps.length}
                              </span>{' '}
                              steps observed)
                            </span>
                            <div className="flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  handleSetAllSubSteps(
                                    item.id,
                                    item.subSteps!.length,
                                    true
                                  )
                                }
                                className="font-semibold text-[#0F2942] dark:text-sky-300 hover:underline"
                              >
                                Check All 12
                              </button>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                ·
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSetAllSubSteps(
                                    item.id,
                                    item.subSteps!.length,
                                    false
                                  )
                                }
                                className="font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                              >
                                Clear
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {item.subSteps.map((stepText, stepIdx) => {
                              const observed = checkedSteps.includes(stepIdx);
                              return (
                                <button
                                  key={stepIdx}
                                  type="button"
                                  onClick={() => handleToggleSubStep(item.id, stepIdx)}
                                  className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs leading-snug transition-colors ${
                                    observed
                                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                                      : 'border-slate-200/90 bg-[#FCFDFE] text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131D2E] dark:text-slate-300 dark:hover:bg-slate-800/80'
                                  }`}
                                >
                                  {observed ? (
                                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                  ) : (
                                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                                  )}
                                  <span>{stepText}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Enlarged Tactile Mobile-First FC / PC / NC / N/A Thumb Buttons */}
                      <div
                        className="mt-4 grid grid-cols-4 gap-2 sm:gap-2.5"
                        role="group"
                        aria-label={`Compliance score for ${item.code} ${item.title}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setPartialOpenMap((p) => ({ ...p, [item.id]: false }));
                            handleSetScore(item.id, item.maxPoints, item.maxPoints);
                          }}
                          className={`flex min-h-[54px] sm:min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-[13px] font-bold transition-all active:scale-[0.97] whitespace-nowrap ${
                            isPass
                              ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs dark:border-emerald-500 dark:bg-emerald-600'
                              : 'border-slate-300/90 bg-[#FCFDFE] text-slate-800 hover:border-emerald-500 hover:bg-emerald-50/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:hover:border-emerald-500/70 dark:hover:bg-emerald-950/40'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1">
                            {isPass && <Check className="h-3.5 w-3.5" />}
                            FC
                          </span>
                          <span
                            className={`font-mono text-[11px] font-medium tabular-nums ${
                              isPass
                                ? 'text-emerald-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {item.maxPoints} pts
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (isStandardTwoPoint) {
                              handleSetScore(item.id, 1, 2);
                            } else {
                              setPartialOpenMap((p) => ({ ...p, [item.id]: true }));
                              if (!isPartial) {
                                const half = Math.max(
                                  1,
                                  Math.round(item.maxPoints * 0.5 * 2) / 2
                                );
                                handleSetScore(
                                  item.id,
                                  half >= item.maxPoints
                                    ? Math.max(0, item.maxPoints - 1)
                                    : half,
                                  item.maxPoints
                                );
                              }
                            }
                          }}
                          className={`flex min-h-[54px] sm:min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-[13px] font-bold transition-all active:scale-[0.97] whitespace-nowrap ${
                            isPartial || showCustomPartialSlider
                              ? 'border-amber-600 bg-amber-600 text-white shadow-xs dark:border-amber-500 dark:bg-amber-600'
                              : 'border-slate-300/90 bg-[#FCFDFE] text-slate-800 hover:border-amber-500 hover:bg-amber-50/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:hover:border-amber-500/70 dark:hover:bg-amber-950/40'
                          }`}
                        >
                          <span>PC</span>
                          <span
                            className={`font-mono text-[11px] font-medium tabular-nums ${
                              isPartial || showCustomPartialSlider
                                ? 'text-amber-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isStandardTwoPoint
                              ? '1 pt'
                              : isPartial
                              ? `${score} pts`
                              : 'Partial'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setPartialOpenMap((p) => ({ ...p, [item.id]: false }));
                            handleSetScore(item.id, 0, item.maxPoints);
                          }}
                          className={`flex min-h-[54px] sm:min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-[13px] font-bold transition-all active:scale-[0.97] whitespace-nowrap ${
                            isFail
                              ? 'border-red-600 bg-red-600 text-white shadow-xs dark:border-red-500 dark:bg-red-600'
                              : 'border-slate-300/90 bg-[#FCFDFE] text-slate-800 hover:border-red-500 hover:bg-red-50/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:hover:border-red-500/70 dark:hover:bg-red-950/40'
                          }`}
                        >
                          <span>NC</span>
                          <span
                            className={`font-mono text-[11px] font-medium tabular-nums ${
                              isFail
                                ? 'text-red-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            0 pts
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSetNA(item.id)}
                          className={`flex min-h-[54px] sm:min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-[13px] font-bold transition-all active:scale-[0.97] whitespace-nowrap ${
                            isNA
                              ? 'border-slate-700 bg-slate-700 text-white shadow-xs dark:border-slate-500 dark:bg-slate-600'
                              : 'border-slate-300/90 bg-[#FCFDFE] text-slate-700 hover:border-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span>N/A</span>
                          <span
                            className={`text-[11px] font-medium ${
                              isNA
                                ? 'text-slate-200'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Exclude
                          </span>
                        </button>
                      </div>

                      {/* Custom Partial Point Adjuster (only shown if manager customized maxPoints !== 2) */}
                      {showCustomPartialSlider && !isNA && (
                        <div className="mt-3.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex items-center gap-3 dark:border-amber-800/60 dark:bg-amber-950/35">
                          <button
                            type="button"
                            onClick={() =>
                              handleSetScore(
                                item.id,
                                Math.max(0, (score ?? 0) - 0.5),
                                item.maxPoints
                              )
                            }
                            aria-label="Decrease partial score"
                            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-amber-300 bg-[#FCFDFE] text-amber-900 dark:border-amber-700/70 dark:bg-[#0F172A] dark:text-amber-300"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={item.maxPoints}
                            step={0.5}
                            value={score ?? 0}
                            onChange={(e) =>
                              handleSetScore(
                                item.id,
                                parseFloat(e.target.value),
                                item.maxPoints
                              )
                            }
                            className="h-2 flex-1 accent-amber-600 cursor-pointer"
                            aria-label={`Partial points slider for ${item.title}`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleSetScore(
                                item.id,
                                Math.min(item.maxPoints, (score ?? 0) + 0.5),
                                item.maxPoints
                              )
                            }
                            aria-label="Increase partial score"
                            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-amber-300 bg-[#FCFDFE] text-amber-900 dark:border-amber-700/70 dark:bg-[#0F172A] dark:text-amber-300"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                          <span className="w-16 text-right font-mono text-xs font-bold text-amber-950 dark:text-amber-200 tabular-nums">
                            {score ?? 0}/{item.maxPoints}
                          </span>
                        </div>
                      )}

                      {/* Progressive Auditor Notes / Finding Input */}
                      {showNoteBox && (
                        <div className="mt-4">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <label
                              htmlFor={`notes-${item.id}`}
                              className={`text-xs font-semibold ${
                                isFail
                                  ? 'text-red-700 dark:text-red-300'
                                  : isPartial
                                  ? 'text-amber-800 dark:text-amber-300'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {needsNoteHighlight
                                ? 'Auditor Finding & Corrective Note'
                                : 'Auditor Notes (optional)'}
                            </label>
                            {needsNoteHighlight && !hasNote && (
                              <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                                Add finding for CAP
                              </span>
                            )}
                          </div>
                          <textarea
                            id={`notes-${item.id}`}
                            rows={needsNoteHighlight ? 2 : 2}
                            value={resp.notes}
                            onChange={(e) =>
                              onUpdateItemResponse(item.id, (prev) => ({
                                ...prev,
                                notes: e.target.value,
                              }))
                            }
                            placeholder={
                              needsNoteHighlight
                                ? 'Document exact non-compliance observed and corrective action needed...'
                                : isNA
                                ? 'Note why this checkpoint is N/A for this branch...'
                                : 'Add quick field remarks...'
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors dark:text-slate-100 dark:placeholder:text-slate-500 ${
                              isFail
                                ? 'border-red-300 bg-red-50/70 focus:border-red-500 focus:ring-red-200 dark:border-red-800/80 dark:bg-red-950/40 dark:focus:border-red-400 dark:focus:ring-red-900/40'
                                : isPartial
                                ? 'border-amber-300 bg-amber-50/70 focus:border-amber-500 focus:ring-amber-200 dark:border-amber-800/80 dark:bg-amber-950/40 dark:focus:border-amber-400 dark:focus:ring-amber-900/40'
                                : 'border-slate-200/90 bg-[#F3F5F8]/80 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:focus:border-sky-400 dark:focus:ring-sky-400/20'
                            }`}
                          />
                        </div>
                      )}

                      {/* Compact Action Row: Photo Capture, Gallery, Progressive Add Note */}
                      <div className="mt-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={uploadingItemId === item.id}
                            onClick={() =>
                              setCameraModalState({
                                itemId: item.id,
                                itemCode: item.code,
                                itemTitle: item.title,
                              })
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F2942] hover:bg-slate-100/80 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-200 dark:hover:border-sky-400 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                          >
                            {uploadingItemId === item.id ? (
                              <Loader2 className="h-4 w-4 animate-spin text-[#0F2942] dark:text-sky-300" />
                            ) : (
                              <Camera className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
                            )}
                            Photo
                          </button>

                          <input
                            ref={(el) => {
                              galleryInputsRef.current[item.id] = el;
                            }}
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) => handleFilesSelected(item.id, e.target.files)}
                          />
                          <button
                            type="button"
                            disabled={uploadingItemId === item.id}
                            onClick={() => galleryInputsRef.current[item.id]?.click()}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-[#F3F5F8] px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                          >
                            <ImagePlus className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                            Gallery
                          </button>

                          {!showNoteBox && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedNotesMap((prev) => ({ ...prev, [item.id]: true }))
                              }
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-[#F3F5F8] px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                            >
                              <MessageSquarePlus className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                              Add note
                            </button>
                          )}

                          {resp.photos.length > 0 && (
                            <span className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">
                              {oneDriveSession
                                ? `OneDrive sync (${oneDriveSession.userDisplayName})`
                                : 'Saved locally'}
                            </span>
                          )}
                        </div>

                        {resp.photos.length > 0 && (
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {resp.photos.map((photo) => {
                              const src = photoUrls[photo.id] || photo.fallbackAssetUrl || null;
                              return (
                                <div
                                  key={photo.id}
                                  className="flex gap-3 rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 p-2.5 dark:border-slate-800 dark:bg-[#0F172A]"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxState({
                                        itemId: item.id,
                                        itemTitle: `${item.code} ${item.title}`,
                                        photoId: photo.id,
                                      })
                                    }
                                    className="relative h-18 w-22 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0F2942] dark:border-slate-700 dark:bg-slate-800 dark:focus:ring-sky-400"
                                    aria-label={`Inspect ${photo.fileName}`}
                                  >
                                    {src ? (
                                      <img
                                        src={src}
                                        alt={photo.caption || item.title}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center text-slate-500 dark:text-slate-400">
                                        <HardDrive className="h-5 w-5" />
                                      </div>
                                    )}
                                  </button>

                                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
                                    <input
                                      type="text"
                                      value={photo.caption}
                                      onChange={(e) =>
                                        onUpdateItemResponse(item.id, (prev) => ({
                                          ...prev,
                                          photos: prev.photos.map((p) =>
                                            p.id === photo.id
                                              ? { ...p, caption: e.target.value }
                                              : p
                                          ),
                                        }))
                                      }
                                      placeholder="Add caption for PPTX..."
                                      className="w-full rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                                    />

                                    <div className="flex items-center justify-between gap-2 text-[11px]">
                                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                                        {photo.syncStatus === 'synced' && photo.oneDriveUrl ? (
                                          <a
                                            href={photo.oneDriveUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline truncate"
                                          >
                                            <Cloud className="h-3.5 w-3.5 shrink-0" />
                                            OneDrive
                                            <ExternalLink className="h-3 w-3 shrink-0" />
                                          </a>
                                        ) : photo.syncStatus === 'uploading' ? (
                                          <span className="inline-flex items-center gap-1 text-blue-700 dark:text-sky-400">
                                            <CloudUpload className="h-3.5 w-3.5 animate-pulse" />
                                            Uploading...
                                          </span>
                                        ) : photo.syncStatus === 'error' ? (
                                          <button
                                            type="button"
                                            onClick={() => onRetryPhotoSync(item.id, photo.id)}
                                            className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-400 hover:underline"
                                          >
                                            <RefreshCw className="h-3 w-3" />
                                            Retry
                                          </button>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate">
                                            <HardDrive className="h-3 w-3 shrink-0" />
                                            Local
                                          </span>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => onDeletePhoto(item.id, photo.id)}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400 transition-colors shrink-0"
                                        aria-label={`Delete ${photo.fileName}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Section Step Footer */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-[#FCFDFE] px-4 py-3.5 sm:px-5 lg:px-6 dark:border-slate-800 dark:bg-[#131D2E]">
              <button
                type="button"
                disabled={currentSectionIndex === 0}
                onClick={() => {
                  const prev = includedSections[currentSectionIndex - 1];
                  if (prev) {
                    setActiveSectionId(prev.id);
                    setItemFilter('all');
                    setSearchQuery('');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="min-h-[46px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
              >
                Previous Section
              </button>

              {currentSectionIndex < includedSections.length - 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const next = includedSections[currentSectionIndex + 1];
                    if (next) {
                      setActiveSectionId(next.id);
                      setItemFilter('all');
                      setSearchQuery('');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  className="min-h-[46px] rounded-xl bg-[#0F2942] px-5 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 whitespace-nowrap"
                >
                  Next: {includedSections[currentSectionIndex + 1]?.code}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateAuditMeta({ status: 'completed' });
                    onGoToSummary();
                  }}
                  className="min-h-[46px] rounded-xl bg-[#0F2942] px-5 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 whitespace-nowrap"
                >
                  Review Audit Summary
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile & Tablet Slide-Up Store Info Bottom Sheet (< lg only) */}
      {mobileStoreSheetOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileStoreSheetOpen(false)}
            className="animate-soca-backdrop absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-store-info-title"
            className="animate-soca-sheet-up relative z-10 flex max-h-[88dvh] w-full flex-col rounded-t-3xl border-t border-slate-200/90 bg-[#FCFDFE] shadow-2xl dark:border-slate-800 dark:bg-[#131D2E]"
          >
            {/* Drag Handle */}
            <div className="flex justify-center pt-2.5 pb-1">
              <span
                className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700"
                aria-hidden="true"
              />
            </div>

            {/* Sheet Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 pb-3.5 pt-1 dark:border-slate-800">
              <div className="min-w-0">
                <h2
                  id="mobile-store-info-title"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Store Information
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Branch details &amp; audit session
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileStoreSheetOpen(false)}
                aria-label="Close Store Information"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Store Fields */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="mobile-branch-name"
                    className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Store / Branch Name
                  </label>
                  <input
                    id="mobile-branch-name"
                    type="text"
                    value={audit.branchName}
                    onChange={(e) => onUpdateAuditMeta({ branchName: e.target.value })}
                    placeholder="e.g., Downtown Flagship Showroom"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/60 px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mobile-branch-code"
                    className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Branch Code
                  </label>
                  <input
                    id="mobile-branch-code"
                    type="text"
                    value={audit.branchCode}
                    onChange={(e) => onUpdateAuditMeta({ branchCode: e.target.value })}
                    placeholder="STR-104"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/60 px-3.5 py-2.5 font-mono text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mobile-audit-date"
                    className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Audit Date
                  </label>
                  <input
                    id="mobile-audit-date"
                    type="date"
                    value={audit.auditDate}
                    onChange={(e) => onUpdateAuditMeta({ auditDate: e.target.value })}
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/60 px-3.5 py-2.5 font-mono text-base text-slate-900 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mobile-auditor-name"
                    className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Auditor Name
                  </label>
                  <input
                    id="mobile-auditor-name"
                    type="text"
                    value={audit.auditorName}
                    onChange={(e) => onUpdateAuditMeta({ auditorName: e.target.value })}
                    placeholder="Field auditor"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/60 px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="mobile-store-manager"
                    className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Store Manager / OIC on Duty
                  </label>
                  <input
                    id="mobile-store-manager"
                    type="text"
                    value={audit.storeManager}
                    onChange={(e) => onUpdateAuditMeta({ storeManager: e.target.value })}
                    placeholder="Manager name for CAP acknowledgement"
                    className="w-full min-h-[46px] rounded-xl border border-slate-300/90 bg-[#F3F5F8]/60 px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
                  />
                </div>
              </div>
            </div>

            {/* Pinned Bottom Thumb-Zone Actions */}
            <div className="border-t border-slate-200/90 bg-[#FCFDFE] px-5 pt-3.5 pb-safe dark:border-slate-800 dark:bg-[#131D2E]">
              <button
                type="button"
                onClick={() => setMobileStoreSheetOpen(false)}
                className="w-full min-h-[48px] rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
              >
                Done
              </button>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onStartNewAudit}
                  className="min-h-[44px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  Start Fresh Audit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateAuditMeta({ status: 'completed' });
                    setMobileStoreSheetOpen(false);
                    onGoToSummary();
                  }}
                  className="min-h-[44px] rounded-xl border border-[#0F2942]/20 bg-[#0F2942]/[0.06] px-3 py-2 text-xs font-semibold text-[#0F2942] hover:bg-[#0F2942]/10 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/20 transition-colors whitespace-nowrap"
                >
                  Finish &amp; Review
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live 1:1 Square Camera Viewfinder Modal */}
      {cameraModalState && (
        <SquareCameraModal
          itemCode={cameraModalState.itemCode}
          itemTitle={cameraModalState.itemTitle}
          onCaptureFile={async (file) => {
            await handleFilesSelected(cameraModalState.itemId, [file], true);
          }}
          onFallbackFiles={async (files) => {
            await handleFilesSelected(cameraModalState.itemId, files, true);
          }}
          onClose={() => setCameraModalState(null)}
        />
      )}

      {/* Lightbox Modal */}
      {lightboxState && activeLightboxPhoto && (
        <PhotoLightbox
          photo={activeLightboxPhoto}
          imageSrc={
            photoUrls[activeLightboxPhoto.id] ||
            activeLightboxPhoto.fallbackAssetUrl ||
            null
          }
          itemTitle={lightboxState.itemTitle}
          onClose={() => setLightboxState(null)}
          onCaptionChange={(caption) =>
            onUpdateItemResponse(lightboxState.itemId, (prev) => ({
              ...prev,
              photos: prev.photos.map((p) =>
                p.id === activeLightboxPhoto.id ? { ...p, caption } : p
              ),
            }))
          }
          onDelete={async () => {
            await onDeletePhoto(lightboxState.itemId, activeLightboxPhoto.id);
            setLightboxState(null);
          }}
        />
      )}
    </div>
  );
};
