import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AuditRecord,
  AuditScoreSummary,
  CapOverride,
  CapPriority,
  PhotoEvidenceMeta,
  PptxDetailMode,
} from '../types/soca';
import {
  calculateAuditScore,
  extractCapRows,
  generateExecutiveSummary,
  getIncludedSectionIdSet,
  resolveCommendationsAndFindings,
} from '../utils/scoring';
import { PhotoLightbox } from './PhotoLightbox';

interface DashboardViewProps {
  audit: AuditRecord;
  allAudits: AuditRecord[];
  currentUserUid: string;
  isReadOnly: boolean;
  isLoadingCloud: boolean;
  isHydratingPhotos: boolean;
  cloudError: string | null;
  savingAuditId: string | null;
  saveProgressLabel: string | null;
  deletingAuditId: string | null;
  scoreSummary: AuditScoreSummary;
  photoUrls: Record<string, string>;
  isExportingPptx: boolean;
  isExportingExcel: boolean;
  isLoadingSample: boolean;
  pptxMode: PptxDetailMode;
  onChangePptxMode: (mode: PptxDetailMode) => void;
  onSaveToCloud: (auditId?: string) => Promise<void>;
  onExportPptx: () => Promise<void>;
  onExportExcel: () => Promise<void>;
  onLoadSampleAudit: () => Promise<void>;
  onSelectAudit: (auditId: string) => void;
  onDeleteAudit: (auditId: string) => void;
  onDuplicateAudit: (auditId: string) => void;
  onStartNewAudit: () => void;
  onGoToActiveAudit: () => void;
  onUpdateCapOverride: (itemId: string, patch: CapOverride) => void;
  onUpdateCommendations: (items: string[] | undefined) => void;
  onUpdateFindings: (items: string[] | undefined) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  audit,
  allAudits,
  currentUserUid,
  isReadOnly,
  isLoadingCloud,
  isHydratingPhotos,
  cloudError,
  savingAuditId,
  saveProgressLabel,
  deletingAuditId,
  scoreSummary,
  photoUrls,
  isExportingPptx,
  isExportingExcel,
  isLoadingSample,
  pptxMode,
  onChangePptxMode,
  onSaveToCloud,
  onExportPptx,
  onExportExcel,
  onLoadSampleAudit,
  onSelectAudit,
  onDeleteAudit,
  onDuplicateAudit,
  onStartNewAudit,
  onGoToActiveAudit,
  onUpdateCapOverride,
  onUpdateCommendations,
  onUpdateFindings,
}) => {
  const [lightboxItem, setLightboxItem] = useState<{
    photo: PhotoEvidenceMeta;
    itemTitle: string;
  } | null>(null);
  const [auditScopeFilter, setAuditScopeFilter] = useState<'all' | 'mine'>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return allAudits.filter((record) => {
      const isMine = !record.authorUid || record.authorUid === currentUserUid;
      if (auditScopeFilter === 'mine' && !isMine) return false;
      if (q) {
        const hay = `${record.branchName} ${record.branchCode} ${record.authorName || record.auditorName || ''} ${record.auditDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allAudits, auditScopeFilter, auditSearch, currentUserUid]);

  const myAuditsCount = useMemo(
    () => allAudits.filter((r) => !r.authorUid || r.authorUid === currentUserUid).length,
    [allAudits, currentUserUid]
  );

  const execSummary = useMemo(
    () => generateExecutiveSummary(audit, scoreSummary),
    [audit, scoreSummary]
  );

  const commAndFindings = useMemo(
    () => resolveCommendationsAndFindings(audit, scoreSummary),
    [audit, scoreSummary]
  );

  const capRows = useMemo(() => extractCapRows(audit), [audit]);

  const galleryEntries = useMemo(() => {
    const includedSet = getIncludedSectionIdSet(audit);
    const entries: Array<{
      sectionCode: string;
      itemLabel: string;
      scoreText: string;
      photo: PhotoEvidenceMeta;
    }> = [];
    for (const section of audit.sections) {
      if (!includedSet.has(section.id)) continue;
      for (const item of section.items) {
        const resp = audit.responses[item.id];
        if (!resp?.photos?.length) continue;
        const scoreText = resp.isNA
          ? 'N/A'
          : resp.score === null
          ? 'Pending'
          : item.maxPoints === 2
          ? resp.score >= 2
            ? 'FC (2/2)'
            : resp.score === 0
            ? 'NC (0/2)'
            : `PC (${resp.score}/2)`
          : `${resp.score}/${item.maxPoints}`;
        for (const photo of resp.photos) {
          entries.push({
            sectionCode: section.code,
            itemLabel: `${item.code} ${item.title}`,
            scoreText,
            photo,
          });
        }
      }
    }
    return entries;
  }, [audit]);

  const statusColorClass =
    scoreSummary.status === 'Exemplary'
      ? 'text-emerald-700 dark:text-emerald-400'
      : scoreSummary.status === 'Compliant'
      ? 'text-amber-700 dark:text-amber-400'
      : scoreSummary.status === 'Action Required'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-600 dark:text-slate-400';

  return (
    <div className="space-y-5 lg:space-y-3.5">
      {/* Executive Header & Primary Export Controls */}
      <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Audit Executive Summary · {audit.auditDate}
              {audit.branchCode ? ` · ${audit.branchCode}` : ''} ·{' '}
              {scoreSummary.isPartialScope
                ? `Focused Scope (${scoreSummary.selectedSectionCount}/${scoreSummary.totalSectionCount} sections)`
                : `Full Audit (${scoreSummary.totalSectionCount} sections)`}
            </p>
            <h2 className="mt-0.5 text-2xl lg:text-xl font-bold tracking-tight text-[#0F2942] dark:text-sky-300 truncate">
              {audit.branchName.trim() || 'Untitled Branch Audit'}
            </h2>
            <p className="mt-0.5 text-sm lg:text-xs text-slate-600 dark:text-slate-400">
              Auditor: {audit.authorName || audit.auditorName || 'Unassigned'} · Store Manager:{' '}
              {audit.storeManager || 'Unassigned'} ·{' '}
              {audit.cloudSavedAt ? (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  Saved to Team Cloud
                </span>
              ) : (
                <span>Local Draft</span>
              )}
              {isReadOnly && (
                <span className="font-medium text-[#0F2942] dark:text-sky-300">
                  {' '}· Read-Only (View &amp; Export)
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isReadOnly && (
              <button
                type="button"
                disabled={savingAuditId !== null}
                onClick={() => void onSaveToCloud(audit.id)}
                className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-[#0F2942]/25 bg-[#0F2942]/8 px-3.5 lg:px-3 py-1.5 text-xs font-semibold text-[#0F2942] hover:bg-[#0F2942]/14 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {savingAuditId === audit.id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{saveProgressLabel || 'Saving…'}</span>
                  </>
                ) : (
                  <>
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>{audit.cloudSavedAt ? 'Update Cloud' : 'Save to Cloud'}</span>
                  </>
                )}
              </button>
            )}

            <div
              className="inline-flex items-center rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#EEF2F6] p-1 lg:p-0.5 dark:border-slate-700/80 dark:bg-[#0F172A]"
              role="group"
              aria-label="PowerPoint detail level"
            >
              <button
                type="button"
                onClick={() => onChangePptxMode('findings')}
                className={`min-h-[36px] lg:min-h-0 lg:h-7 rounded-lg lg:rounded-md px-3 lg:px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  pptxMode === 'findings'
                    ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Findings Only
              </button>
              <button
                type="button"
                onClick={() => onChangePptxMode('full')}
                className={`min-h-[36px] lg:min-h-0 lg:h-7 rounded-lg lg:rounded-md px-3 lg:px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  pptxMode === 'full'
                    ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Full Checklist
              </button>
            </div>

            <button
              type="button"
              disabled={isLoadingSample}
              onClick={onLoadSampleAudit}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3.5 lg:px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isLoadingSample ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F2942] dark:text-sky-300" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[#0F2942] dark:text-sky-300" />
              )}
              Load Sample
            </button>

            <button
              type="button"
              disabled={isExportingExcel}
              onClick={onExportExcel}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3.5 lg:px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isExportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F2942] dark:text-sky-300" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              )}
              Excel (.xlsx)
            </button>

            <button
              type="button"
              disabled={isExportingPptx}
              onClick={onExportPptx}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg bg-[#0F2942] px-3.5 lg:px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isExportingPptx ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              PowerPoint (.pptx)
            </button>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="mt-5 lg:mt-3 grid grid-cols-2 gap-4 lg:gap-3 border-t border-slate-200/90 pt-4 lg:pt-3 lg:grid-cols-4 dark:border-slate-800">
          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Total Weighted Score
            </p>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-3xl lg:text-2xl font-bold text-[#0F2942] dark:text-sky-300 tabular-nums">
                {scoreSummary.totalWeightedScore.toFixed(1)}%
              </span>
              <span className={`text-xs font-semibold ${statusColorClass}`}>
                {scoreSummary.status}
              </span>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              In-Scope Progress
            </p>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-2xl lg:text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {scoreSummary.checkedItems}/{scoreSummary.totalItems}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {scoreSummary.completionPercent}% · {scoreSummary.naItems} N/A
              </span>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Ratings (FC / PC / NC)
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-sm font-semibold tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">
                {scoreSummary.passedItems} FC
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-amber-400">
                {scoreSummary.partialItems} PC
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span className="text-red-700 dark:text-red-400">
                {scoreSummary.failedItems} NC
              </span>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Photo Evidence
            </p>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-2xl lg:text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {scoreSummary.totalPhotos}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {scoreSummary.syncedPhotos > 0
                  ? `${scoreSummary.syncedPhotos} OneDrive · ${scoreSummary.localPhotos} local`
                  : audit.cloudSavedAt
                  ? 'Synced to Team Cloud'
                  : 'Stored locally'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Primary Analytics Grid: Scorecard (Left 7 cols) + Commendations/Findings & Executive Summary (Right 5 cols) on PC */}
      <div className="grid grid-cols-1 gap-5 lg:gap-3.5 xl:grid-cols-12 xl:items-start">
        {/* Weighted Section Breakdown Table */}
        <section className="xl:col-span-7 rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/90 px-5 py-4 lg:px-4 lg:py-2.5 dark:border-slate-800">
            <div>
              <h3 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Weighted Section Scorecard
              </h3>
              <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
                FC = 2 pts · PC = 1 pt · NC = 0 pts · N/A excluded.
                {scoreSummary.isPartialScope
                  ? ` Selected sections (${scoreSummary.selectedBaseWeight}% base) scaled to 100%.`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToActiveAudit}
              className="text-xs font-semibold text-[#0F2942] dark:text-sky-300 hover:underline whitespace-nowrap"
            >
              {isReadOnly ? 'Inspect Checklist' : 'Continue Editing'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/90 bg-[#EEF2F6]/70 text-xs lg:text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-[#0F172A]/80 dark:text-slate-400">
                  <th className="px-5 py-3 lg:px-3.5 lg:py-2">Audit Section</th>
                  <th className="px-4 py-3 lg:px-2.5 lg:py-2 text-right whitespace-nowrap">
                    {scoreSummary.isPartialScope ? 'Base → Eff.' : 'Weight'}
                  </th>
                  <th className="px-4 py-3 lg:px-2.5 lg:py-2 text-right whitespace-nowrap">Raw</th>
                  <th className="px-4 py-3 lg:px-2.5 lg:py-2 text-right whitespace-nowrap">Score %</th>
                  <th className="px-5 py-3 lg:px-3.5 lg:py-2 text-right whitespace-nowrap">Weighted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 text-sm lg:text-xs dark:divide-slate-800/80">
                {scoreSummary.sectionSummaries.map((sec) => {
                  const secTone =
                    sec.sectionPercent === null
                      ? 'text-slate-500 dark:text-slate-400'
                      : sec.sectionPercent >= 90
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : sec.sectionPercent >= 75
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-red-700 dark:text-red-400';

                  return (
                    <tr
                      key={sec.sectionId}
                      className="hover:bg-[#F3F5F8]/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-5 py-3 lg:px-3.5 lg:py-1.5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {sec.title}
                        </p>
                        <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {sec.checkedCount}/{sec.totalItems} · {sec.passedCount} FC ·{' '}
                          {sec.partialCount} PC · {sec.failedCount} NC
                          {sec.naCount > 0 ? ` · ${sec.naCount} N/A` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 lg:px-2.5 lg:py-1.5 text-right font-mono text-xs lg:text-[11px] text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {scoreSummary.isPartialScope
                          ? `${sec.baseWeight}%→${sec.effectiveWeight.toFixed(1)}%`
                          : `${sec.baseWeight}%`}
                      </td>
                      <td className="px-4 py-3 lg:px-2.5 lg:py-1.5 text-right font-mono text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                        {sec.earnedPoints}/{sec.applicableMaxPoints}
                      </td>
                      <td className={`px-4 py-3 lg:px-2.5 lg:py-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${secTone}`}>
                        {sec.sectionPercent !== null ? `${sec.sectionPercent.toFixed(1)}%` : 'N/A'}
                      </td>
                      <td className="px-5 py-3 lg:px-3.5 lg:py-1.5 text-right font-mono font-bold text-[#0F2942] dark:text-sky-300 tabular-nums whitespace-nowrap">
                        {sec.weightedContribution.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200/90 bg-[#EEF2F6]/70 font-semibold dark:border-slate-700 dark:bg-[#0F172A]/80">
                  <td className="px-5 py-3 lg:px-3.5 lg:py-2 text-sm lg:text-xs text-[#0F2942] dark:text-sky-300">
                    Total Audit Compliance Score
                  </td>
                  <td className="px-4 py-3 lg:px-2.5 lg:py-2 text-right font-mono text-xs lg:text-[11px] text-[#0F2942] dark:text-sky-300 tabular-nums whitespace-nowrap">
                    {scoreSummary.isPartialScope
                      ? `${scoreSummary.selectedBaseWeight}%→100%`
                      : `${scoreSummary.selectedBaseWeight}%`}
                  </td>
                  <td className="px-4 py-3 lg:px-2.5 lg:py-2 text-right font-mono text-xs lg:text-[11px] text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {scoreSummary.checkedItems}/{scoreSummary.totalItems}
                  </td>
                  <td className={`px-4 py-3 lg:px-2.5 lg:py-2 text-right text-sm lg:text-xs font-bold whitespace-nowrap ${statusColorClass}`}>
                    {scoreSummary.status}
                  </td>
                  <td className="px-5 py-3 lg:px-3.5 lg:py-2 text-right font-mono text-lg lg:text-base font-bold text-[#0F2942] dark:text-sky-300 tabular-nums whitespace-nowrap">
                    {scoreSummary.totalWeightedScore.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Right Column on PC: Commendations & Key Findings + Rule-Based Executive Summary */}
        <div className="xl:col-span-5 space-y-5 lg:space-y-3.5">
          {/* Commendations & Key Findings (Auto-populated & Editable for Slide 3 & Excel) */}
          <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
            <div className="border-b border-slate-200/90 px-5 py-4 lg:px-4 lg:py-2.5 dark:border-slate-800">
              <h3 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Commendations &amp; Key Findings
              </h3>
              <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
                Auto-populated from scores for Slide 3 &amp; Excel Scorecard. Edit or reset before export.
              </p>
            </div>

            <div className="grid grid-cols-1 divide-y divide-slate-200/90 lg:grid-cols-2 lg:divide-x lg:divide-y-0 xl:grid-cols-1 xl:divide-x-0 xl:divide-y dark:divide-slate-800">
              {/* Commendations Column */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200/90 bg-emerald-50/70 px-5 py-2.5 lg:px-3.5 lg:py-2 dark:border-slate-800 dark:bg-emerald-950/35">
                  <div className="flex items-baseline gap-2">
                    <h4 className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      Commendations
                    </h4>
                    <span className="font-mono text-xs text-emerald-700/80 dark:text-emerald-400/80 tabular-nums">
                      {commAndFindings.commendations.length}
                    </span>
                    {commAndFindings.isCustomCommendations && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">· Customized</span>
                    )}
                  </div>
                  {commAndFindings.isCustomCommendations && !isReadOnly && (
                    <button
                      type="button"
                      onClick={() => onUpdateCommendations(undefined)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:underline whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2 p-4 lg:p-3">
                  {commAndFindings.commendations.map((entry, idx) => (
                    <div key={`comm-${idx}`} className="flex items-start gap-1.5">
                      <textarea
                        rows={2}
                        readOnly={isReadOnly}
                        value={entry}
                        onChange={(e) => {
                          if (isReadOnly) return;
                          const next = [...commAndFindings.commendations];
                          next[idx] = e.target.value;
                          onUpdateCommendations(next);
                        }}
                        placeholder="Enter branch commendation..."
                        className="w-full rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#F3F5F8]/80 px-3 py-2 lg:px-2.5 lg:py-1.5 text-sm lg:text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                      />
                      {!isReadOnly && (
                        <button
                          type="button"
                          aria-label="Remove commendation"
                          onClick={() => {
                            const next = commAndFindings.commendations.filter((_, i) => i !== idx);
                            onUpdateCommendations(next);
                          }}
                          className="inline-flex min-h-[42px] min-w-[42px] lg:min-h-0 lg:min-w-0 lg:h-7 lg:w-7 shrink-0 items-center justify-center rounded-xl lg:rounded-lg border border-slate-200/90 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-500 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCommendations([...commAndFindings.commendations, ''])
                      }
                      className="inline-flex min-h-[40px] lg:min-h-0 lg:h-7 items-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 lg:px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      Add Commendation
                    </button>
                  )}
                </div>
              </div>

              {/* Key Findings Column */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200/90 bg-red-50/70 px-5 py-2.5 lg:px-3.5 lg:py-2 dark:border-slate-800 dark:bg-red-950/35">
                  <div className="flex items-baseline gap-2">
                    <h4 className="text-xs font-bold text-red-800 dark:text-red-300">
                      Key Findings
                    </h4>
                    <span className="font-mono text-xs text-red-700/80 dark:text-red-400/80 tabular-nums">
                      {commAndFindings.findings.length}
                    </span>
                    {commAndFindings.isCustomFindings && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">· Customized</span>
                    )}
                  </div>
                  {commAndFindings.isCustomFindings && !isReadOnly && (
                    <button
                      type="button"
                      onClick={() => onUpdateFindings(undefined)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-800 dark:text-red-300 hover:underline whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2 p-4 lg:p-3">
                  {commAndFindings.findings.map((entry, idx) => (
                    <div key={`find-${idx}`} className="flex items-start gap-1.5">
                      <textarea
                        rows={2}
                        readOnly={isReadOnly}
                        value={entry}
                        onChange={(e) => {
                          if (isReadOnly) return;
                          const next = [...commAndFindings.findings];
                          next[idx] = e.target.value;
                          onUpdateFindings(next);
                        }}
                        placeholder="Enter key operational finding..."
                        className="w-full rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#F3F5F8]/80 px-3 py-2 lg:px-2.5 lg:py-1.5 text-sm lg:text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                      />
                      {!isReadOnly && (
                        <button
                          type="button"
                          aria-label="Remove finding"
                          onClick={() => {
                            const next = commAndFindings.findings.filter((_, i) => i !== idx);
                            onUpdateFindings(next);
                          }}
                          className="inline-flex min-h-[42px] min-w-[42px] lg:min-h-0 lg:min-w-0 lg:h-7 lg:w-7 shrink-0 items-center justify-center rounded-xl lg:rounded-lg border border-slate-200/90 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-500 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => onUpdateFindings([...commAndFindings.findings, ''])}
                      className="inline-flex min-h-[40px] lg:min-h-0 lg:h-7 items-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 lg:px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5 text-red-700 dark:text-red-400" />
                      Add Finding
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Rule-Based Executive Summary */}
          <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-4 lg:space-y-3 dark:border-slate-800 dark:bg-[#131D2E]">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Deterministic Offline Summary (Slide 4)
              </p>
              <h3 className="mt-0.5 text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                {execSummary.headline}
              </h3>
              <p className="mt-1 text-sm lg:text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {execSummary.overview}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-200/90 pt-4 lg:pt-3 lg:grid-cols-3 xl:grid-cols-1 xl:gap-3 dark:border-slate-800">
              <div>
                <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  Key Strengths
                </h4>
                <ul className="mt-1.5 space-y-1 text-sm lg:text-xs text-slate-700 dark:text-slate-300">
                  {execSummary.strengths.map((s, idx) => (
                    <li key={idx} className="leading-snug">
                      {s}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-bold text-red-700 dark:text-red-400">
                  Critical Gaps (NC / PC)
                </h4>
                <ul className="mt-1.5 space-y-1 text-sm lg:text-xs text-slate-700 dark:text-slate-300">
                  {execSummary.criticalGaps.map((g, idx) => (
                    <li key={idx} className="leading-snug">
                      {g}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="text-xs font-bold text-[#0F2942] dark:text-sky-300">
                  Recommended Next Steps
                </h4>
                <ul className="mt-1.5 space-y-1 text-sm lg:text-xs text-slate-700 dark:text-slate-300">
                  {execSummary.recommendations.map((r, idx) => (
                    <li key={idx} className="leading-snug">
                      {r}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Corrective Action Plan (CAP) Editable Table */}
      <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="border-b border-slate-200/90 px-5 py-4 lg:px-4 lg:py-2.5 dark:border-slate-800">
          <h3 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
            Corrective Action Plan (CAP) · {capRows.length} item{capRows.length === 1 ? '' : 's'}
          </h3>
          <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
            Every No Compliance (NC) and Partial Compliance (PC) item is queued here. Adjust Priority, Owner, or Target Date before exporting `.pptx`.
          </p>
        </div>

        {capRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-8 lg:py-6 text-center">
            <CheckCircle2 className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
            <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {scoreSummary.checkedItems === 0
                ? 'No findings recorded yet'
                : 'Zero corrective actions required'}
            </p>
            <p className="mt-0.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
              {scoreSummary.checkedItems === 0
                ? 'Score checklist items in Active Audit or click Load Sample above to preview a completed 13-section CAP.'
                : 'All evaluated checkpoints met Full Compliance (FC) standards.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/90 bg-[#EEF2F6]/70 text-xs lg:text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-[#0F172A]/80 dark:text-slate-400">
                  <th className="px-4 py-3 lg:px-3.5 lg:py-2">Priority</th>
                  <th className="px-4 py-3 lg:px-3.5 lg:py-2">Checkpoint &amp; Finding</th>
                  <th className="px-4 py-3 lg:px-3.5 lg:py-2 text-right">Rating</th>
                  <th className="px-4 py-3 lg:px-3.5 lg:py-2">Assigned Owner</th>
                  <th className="px-4 py-3 lg:px-3.5 lg:py-2">Target Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 text-sm lg:text-xs dark:divide-slate-800/80">
                {capRows.map((row) => (
                  <tr
                    key={row.itemId}
                    className="align-top hover:bg-[#F3F5F8]/60 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3 lg:px-3.5 lg:py-2">
                      <select
                        disabled={isReadOnly}
                        value={row.priority}
                        onChange={(e) => {
                          if (isReadOnly) return;
                          onUpdateCapOverride(row.itemId, {
                            priority: e.target.value as CapPriority,
                          });
                        }}
                        aria-label={`Priority for ${row.itemCode}`}
                        className={`min-h-[40px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border px-2.5 py-1 text-xs font-semibold focus:outline-none disabled:opacity-75 ${
                          row.priority === 'High'
                            ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-300'
                            : row.priority === 'Medium'
                            ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'border-slate-300 bg-[#F3F5F8] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 lg:px-3.5 lg:py-2 max-w-lg">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        <span className="font-mono text-[#0F2942] dark:text-sky-300">
                          {row.itemCode}
                        </span>{' '}
                        · {row.itemTitle}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.sectionTitle}
                      </p>
                      <p className="mt-0.5 text-xs leading-snug text-slate-700 dark:text-slate-300">
                        {row.findingNote}
                      </p>
                    </td>
                    <td className="px-4 py-3 lg:px-3.5 lg:py-2 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                      <span
                        className={
                          row.severity === 'fail'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {row.ratingLabel} ({row.earnedScore}/{row.maxPoints})
                      </span>
                    </td>
                    <td className="px-4 py-3 lg:px-3.5 lg:py-2">
                      <input
                        type="text"
                        readOnly={isReadOnly}
                        value={row.owner}
                        onChange={(e) => {
                          if (isReadOnly) return;
                          onUpdateCapOverride(row.itemId, { owner: e.target.value });
                        }}
                        aria-label={`Owner for ${row.itemCode}`}
                        className="w-44 min-h-[40px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-2.5 py-1 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                      />
                    </td>
                    <td className="px-4 py-3 lg:px-3.5 lg:py-2">
                      <input
                        type="date"
                        disabled={isReadOnly}
                        value={row.targetDate}
                        onChange={(e) => {
                          if (isReadOnly) return;
                          onUpdateCapOverride(row.itemId, { targetDate: e.target.value });
                        }}
                        aria-label={`Target date for ${row.itemCode}`}
                        className="min-h-[40px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none disabled:opacity-75 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Attached Visual Evidence Gallery */}
      {galleryEntries.length > 0 && (
        <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-4 space-y-4 lg:space-y-3 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Visual Evidence Attached ({galleryEntries.length})
              </h3>
              <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
                Embedded directly onto Section Breakdown slides in the exported PowerPoint presentation.
              </p>
            </div>
            {isHydratingPhotos && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F2942] dark:text-sky-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading synced cloud photos…
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 lg:gap-3">
            {galleryEntries.map((entry) => {
              const src =
                photoUrls[entry.photo.id] || entry.photo.fallbackAssetUrl || null;
              return (
                <div
                  key={entry.photo.id}
                  className="overflow-hidden rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#F3F5F8]/80 flex flex-col dark:border-slate-800 dark:bg-[#0F172A]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxItem({
                        photo: entry.photo,
                        itemTitle: entry.itemLabel,
                      })
                    }
                    className="aspect-[4/3] w-full overflow-hidden bg-slate-200 dark:bg-slate-800 focus:outline-none"
                  >
                    {src ? (
                      <img
                        src={src}
                        alt={entry.photo.caption || entry.itemLabel}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover hover:scale-[1.02] transition-transform duration-200"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-500 dark:text-slate-400">
                        {isHydratingPhotos ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : (
                          <HardDrive className="h-6 w-6" />
                        )}
                      </div>
                    )}
                  </button>
                  <div className="flex flex-1 flex-col justify-between p-3 lg:p-2.5 space-y-1.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                        {entry.itemLabel}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                        {entry.photo.caption || entry.sectionCode}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-1.5 text-[11px] dark:border-slate-800">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        {entry.scoreText}
                      </span>
                      {entry.photo.syncStatus === 'synced' && entry.photo.oneDriveUrl ? (
                        <a
                          href={entry.photo.oneDriveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          <Cloud className="h-3 w-3" />
                          OneDrive
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ) : audit.cloudSavedAt ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <Cloud className="h-3 w-3" />
                          Team Cloud
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">Local</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Team Branch Audits Directory (Firestore Shared + Local Drafts) */}
      <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-col gap-3 lg:gap-2.5 border-b border-slate-200/90 px-5 py-4 lg:px-4 lg:py-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base lg:text-sm font-bold text-slate-900 dark:text-slate-100">
                Team Branch Audits ({allAudits.length})
              </h3>
              <p className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
                Saved audits sync to Cloud Firestore for team viewing &amp; exporting. Only the
                author can edit or delete their saved records.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center rounded-xl lg:rounded-lg bg-[#EEF2F6] p-1 lg:p-0.5 dark:bg-[#0F172A]"
                role="tablist"
                aria-label="Filter team branch audits"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={auditScopeFilter === 'all'}
                  onClick={() => setAuditScopeFilter('all')}
                  className={`min-h-[36px] lg:min-h-0 lg:h-7 rounded-lg lg:rounded-md px-3 lg:px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    auditScopeFilter === 'all'
                      ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  All Team ({allAudits.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={auditScopeFilter === 'mine'}
                  onClick={() => setAuditScopeFilter('mine')}
                  className={`min-h-[36px] lg:min-h-0 lg:h-7 rounded-lg lg:rounded-md px-3 lg:px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    auditScopeFilter === 'mine'
                      ? 'bg-[#FCFDFE] text-[#0F2942] shadow-xs dark:bg-[#1E293B] dark:text-sky-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  My Audits ({myAuditsCount})
                </button>
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search branch or auditor..."
                  className="w-full min-h-[40px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-200/90 bg-[#FCFDFE] pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                />
              </div>

              <button
                type="button"
                onClick={onStartNewAudit}
                className="inline-flex min-h-[40px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                New Audit
              </button>
            </div>
          </div>

          {cloudError && (
            <div className="flex items-start gap-2 rounded-xl lg:rounded-lg border border-amber-300/90 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>{cloudError}</span>
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
          {isLoadingCloud && allAudits.length === 0 ? (
            <div className="space-y-2.5 p-4">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60"
                />
              ))}
            </div>
          ) : filteredAudits.length === 0 ? (
            <div className="px-6 py-8 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No branch audits match your filter.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clear the search or start a fresh branch audit to publish results to your team.
              </p>
            </div>
          ) : (
            filteredAudits.map((record) => {
              const recSum = calculateAuditScore(record);
              const isCurrent = record.id === audit.id;
              const isAuthor = !record.authorUid || record.authorUid === currentUserUid;
              const isSavingThis = savingAuditId === record.id;
              const isDeletingThis = deletingAuditId === record.id;
              const recTone =
                recSum.status === 'Exemplary'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : recSum.status === 'Compliant'
                  ? 'text-amber-700 dark:text-amber-400'
                  : recSum.status === 'Action Required'
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-slate-500 dark:text-slate-400';

              return (
                <div
                  key={record.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3 lg:px-4 lg:py-2 ${
                    isCurrent
                      ? 'bg-[#0F2942]/[0.05] dark:bg-sky-500/10'
                      : 'bg-[#FCFDFE] dark:bg-[#131D2E]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectAudit(record.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm lg:text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {record.branchName.trim() || 'Untitled Branch Audit'}
                      </span>
                      {record.branchCode.trim() && (
                        <span className="font-mono text-xs lg:text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          · {record.branchCode.trim()}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="text-xs lg:text-[11px] font-semibold text-[#0F2942] dark:text-sky-300">
                          · Active
                        </span>
                      )}
                      {!isAuthor && (
                        <span className="inline-flex items-center gap-1 text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">
                          · <Lock className="h-3 w-3" /> Read-only
                        </span>
                      )}
                      {record.isSample && (
                        <span className="text-xs lg:text-[11px] text-slate-500 dark:text-slate-400">· Sample</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs lg:text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {record.auditDate} ·{' '}
                      <span className="font-sans">
                        {record.authorName || record.auditorName || 'Unassigned'}
                      </span>{' '}
                      · {recSum.checkedItems}/{recSum.totalItems} items · {recSum.totalPhotos}{' '}
                      photos ·{' '}
                      <span
                        className={`font-sans font-medium ${
                          record.cloudSavedAt
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {record.cloudSavedAt ? 'Team Cloud' : 'Local Draft'}
                      </span>
                    </p>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className="font-mono text-sm lg:text-xs font-bold text-[#0F2942] dark:text-sky-300 tabular-nums">
                        {recSum.totalWeightedScore.toFixed(1)}%
                      </p>
                      <p className={`text-[11px] font-semibold ${recTone}`}>{recSum.status}</p>
                    </div>

                    {isAuthor && !record.cloudSavedAt && (
                      <button
                        type="button"
                        disabled={savingAuditId !== null}
                        onClick={() => void onSaveToCloud(record.id)}
                        title="Save local draft to Team Cloud"
                        aria-label={`Save ${record.branchName || 'audit'} to Team Cloud`}
                        className="inline-flex min-h-[40px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-[#0F2942]/25 bg-[#0F2942]/8 px-2.5 py-1 text-xs font-semibold text-[#0F2942] hover:bg-[#0F2942]/14 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25 disabled:opacity-50 whitespace-nowrap"
                      >
                        {isSavingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CloudUpload className="h-3.5 w-3.5" />
                        )}
                        <span className="hidden sm:inline">Save to Cloud</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDuplicateAudit(record.id)}
                      title="Duplicate as my own editable copy"
                      aria-label={`Duplicate ${record.branchName || 'audit'}`}
                      className="flex min-h-[42px] min-w-[42px] lg:min-h-0 lg:min-w-0 lg:h-8 lg:w-8 items-center justify-center rounded-xl lg:rounded-lg border border-slate-200/90 text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>

                    {isAuthor && allAudits.length > 1 && (
                      <button
                        type="button"
                        disabled={isDeletingThis}
                        onClick={() => onDeleteAudit(record.id)}
                        title={
                          record.cloudSavedAt
                            ? 'Delete my audit from Team Cloud & device'
                            : 'Delete local draft'
                        }
                        aria-label={`Delete ${record.branchName || 'audit'}`}
                        className="flex min-h-[42px] min-w-[42px] lg:min-h-0 lg:min-w-0 lg:h-8 lg:w-8 items-center justify-center rounded-xl lg:rounded-lg border border-slate-200/90 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-400 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 disabled:opacity-50"
                      >
                        {isDeletingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {scoreSummary.checkedItems < scoreSummary.totalItems && (
        <div className="flex items-start gap-2.5 rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] px-4 py-3 lg:py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#131D2E] dark:text-slate-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p>
            <strong className="text-slate-800 dark:text-slate-200">
              {scoreSummary.totalItems - scoreSummary.checkedItems} unchecked checkpoint
              {scoreSummary.totalItems - scoreSummary.checkedItems === 1 ? '' : 's'}
            </strong>{' '}
            remain in your selected scope. You can still export a draft PowerPoint right now, or
            return to Active Audit to complete scoring.
          </p>
        </div>
      )}

      {lightboxItem && (
        <PhotoLightbox
          photo={lightboxItem.photo}
          imageSrc={
            photoUrls[lightboxItem.photo.id] ||
            lightboxItem.photo.fallbackAssetUrl ||
            null
          }
          itemTitle={lightboxItem.itemTitle}
          onClose={() => setLightboxItem(null)}
        />
      )}
    </div>
  );
};
