import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  Loader2,
  Plus,
  RotateCcw,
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
  scoreSummary: AuditScoreSummary;
  photoUrls: Record<string, string>;
  isExportingPptx: boolean;
  isExportingExcel: boolean;
  isLoadingSample: boolean;
  pptxMode: PptxDetailMode;
  onChangePptxMode: (mode: PptxDetailMode) => void;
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
  scoreSummary,
  photoUrls,
  isExportingPptx,
  isExportingExcel,
  isLoadingSample,
  pptxMode,
  onChangePptxMode,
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
    <div className="space-y-6">
      {/* Executive Header & Primary Export Controls */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Audit Executive Summary · {audit.auditDate}
              {audit.branchCode ? ` · ${audit.branchCode}` : ''} ·{' '}
              {scoreSummary.isPartialScope
                ? `Focused Scope (${scoreSummary.selectedSectionCount}/${scoreSummary.totalSectionCount} sections)`
                : `Full Audit (${scoreSummary.totalSectionCount} sections)`}
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#0F2942] dark:text-sky-300">
              {audit.branchName.trim() || 'Untitled Branch Audit'}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Auditor: {audit.auditorName || 'Unassigned'} · Store Manager:{' '}
              {audit.storeManager || 'Unassigned'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              className="inline-flex items-center rounded-xl border border-slate-200/90 bg-[#EEF2F6] p-1 dark:border-slate-700/80 dark:bg-[#0F172A]"
              role="group"
              aria-label="PowerPoint detail level"
            >
              <button
                type="button"
                onClick={() => onChangePptxMode('findings')}
                className={`min-h-[38px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                className={`min-h-[38px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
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
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isLoadingSample ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0F2942] dark:text-sky-300" />
              ) : (
                <Sparkles className="h-4 w-4 text-[#0F2942] dark:text-sky-300" />
              )}
              Load Sample Completed Audit
            </button>

            <button
              type="button"
              disabled={isExportingExcel}
              onClick={onExportExcel}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isExportingExcel ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0F2942] dark:text-sky-300" />
              ) : (
                <FileSpreadsheet className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              )}
              Export Excel (.xlsx)
            </button>

            <button
              type="button"
              disabled={isExportingPptx}
              onClick={onExportPptx}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isExportingPptx ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Generate Executive PowerPoint (.pptx)
            </button>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-200/90 pt-5 lg:grid-cols-4 dark:border-slate-800">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Weighted Score
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-3xl font-bold text-[#0F2942] dark:text-sky-300 tabular-nums">
                {scoreSummary.totalWeightedScore.toFixed(1)}%
              </span>
              <span className={`text-xs font-semibold ${statusColorClass}`}>
                {scoreSummary.status}
              </span>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              In-Scope Progress
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {scoreSummary.checkedItems}/{scoreSummary.totalItems}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {scoreSummary.completionPercent}% · {scoreSummary.naItems} N/A
              </span>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Ratings (FC / PC / NC)
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-sm font-semibold tabular-nums">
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
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Photo Evidence
            </p>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {scoreSummary.totalPhotos}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {scoreSummary.syncedPhotos > 0
                  ? `${scoreSummary.syncedPhotos} OneDrive · ${scoreSummary.localPhotos} local`
                  : 'Stored locally'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Weighted Section Breakdown Table */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Weighted Section Scorecard
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              FC = 2 pts · PC = 1 pt · NC = 0 pts · N/A excluded from denominator.
              {scoreSummary.isPartialScope
                ? ` Selected sections (${scoreSummary.selectedBaseWeight}% base) re-weighted proportionally to 100%.`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToActiveAudit}
            className="text-xs font-semibold text-[#0F2942] dark:text-sky-300 hover:underline whitespace-nowrap"
          >
            Continue Editing Checklist
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/90 bg-[#EEF2F6]/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-[#0F172A]/80 dark:text-slate-400">
                <th className="px-5 py-3">Audit Section</th>
                <th className="px-4 py-3 text-right">
                  {scoreSummary.isPartialScope ? 'Base → Eff. Wt' : 'Weight'}
                </th>
                <th className="px-4 py-3 text-right">Raw Score</th>
                <th className="px-4 py-3 text-right">Section %</th>
                <th className="px-5 py-3 text-right">Weighted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-sm dark:divide-slate-800/80">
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
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {sec.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {sec.checkedCount}/{sec.totalItems} checked · {sec.passedCount} FC ·{' '}
                        {sec.partialCount} PC · {sec.failedCount} NC
                        {sec.naCount > 0 ? ` · ${sec.naCount} N/A` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {scoreSummary.isPartialScope
                        ? `${sec.baseWeight}% → ${sec.effectiveWeight.toFixed(1)}%`
                        : `${sec.baseWeight}%`}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                      {sec.earnedPoints} / {sec.applicableMaxPoints}
                    </td>
                    <td className={`px-4 py-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${secTone}`}>
                      {sec.sectionPercent !== null ? `${sec.sectionPercent.toFixed(1)}%` : 'N/A'}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-bold text-[#0F2942] dark:text-sky-300 tabular-nums whitespace-nowrap">
                      {sec.weightedContribution.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200/90 bg-[#EEF2F6]/70 font-semibold dark:border-slate-700 dark:bg-[#0F172A]/80">
                <td className="px-5 py-3.5 text-sm text-[#0F2942] dark:text-sky-300">
                  Total Audit Compliance Score
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-xs text-[#0F2942] dark:text-sky-300 tabular-nums whitespace-nowrap">
                  {scoreSummary.isPartialScope
                    ? `${scoreSummary.selectedBaseWeight}% → 100%`
                    : `${scoreSummary.selectedBaseWeight}%`}
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  {scoreSummary.checkedItems}/{scoreSummary.totalItems} checked
                </td>
                <td className={`px-4 py-3.5 text-right text-sm font-bold ${statusColorClass}`}>
                  {scoreSummary.status}
                </td>
                <td className="px-5 py-3.5 text-right font-mono text-lg font-bold text-[#0F2942] dark:text-sky-300 tabular-nums">
                  {scoreSummary.totalWeightedScore.toFixed(1)}%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Commendations & Key Findings (Auto-populated & Editable for Slide 3 & Excel) */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Commendations &amp; Key Findings
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-populated from live audit scores and placed on Slide 3 of the PowerPoint report and Excel Scorecard. Edit, add, or reset any line before exporting.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200/90 lg:grid-cols-2 lg:divide-x lg:divide-y-0 dark:divide-slate-800">
          {/* Commendations Column */}
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/90 bg-emerald-50/70 px-5 py-3 dark:border-slate-800 dark:bg-emerald-950/35">
              <div className="flex items-baseline gap-2">
                <h4 className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  Commendations
                </h4>
                <span className="font-mono text-xs text-emerald-700/80 dark:text-emerald-400/80 tabular-nums">
                  {commAndFindings.commendations.length}
                </span>
                {commAndFindings.isCustomCommendations && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">· Customized</span>
                )}
              </div>
              {commAndFindings.isCustomCommendations && (
                <button
                  type="button"
                  onClick={() => onUpdateCommendations(undefined)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to Auto
                </button>
              )}
            </div>

            <div className="flex-1 space-y-2.5 p-5">
              {commAndFindings.commendations.map((entry, idx) => (
                <div key={`comm-${idx}`} className="flex items-start gap-2">
                  <textarea
                    rows={2}
                    value={entry}
                    onChange={(e) => {
                      const next = [...commAndFindings.commendations];
                      next[idx] = e.target.value;
                      onUpdateCommendations(next);
                    }}
                    placeholder="Enter branch commendation..."
                    className="w-full rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                  />
                  <button
                    type="button"
                    aria-label="Remove commendation"
                    onClick={() => {
                      const next = commAndFindings.commendations.filter((_, i) => i !== idx);
                      onUpdateCommendations(next);
                    }}
                    className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-slate-200/90 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-500 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  onUpdateCommendations([...commAndFindings.commendations, ''])
                }
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                Add Commendation
              </button>
            </div>
          </div>

          {/* Key Findings Column */}
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/90 bg-red-50/70 px-5 py-3 dark:border-slate-800 dark:bg-red-950/35">
              <div className="flex items-baseline gap-2">
                <h4 className="text-xs font-bold text-red-800 dark:text-red-300">
                  Key Findings
                </h4>
                <span className="font-mono text-xs text-red-700/80 dark:text-red-400/80 tabular-nums">
                  {commAndFindings.findings.length}
                </span>
                {commAndFindings.isCustomFindings && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">· Customized</span>
                )}
              </div>
              {commAndFindings.isCustomFindings && (
                <button
                  type="button"
                  onClick={() => onUpdateFindings(undefined)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 dark:text-red-300 hover:underline whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to Auto
                </button>
              )}
            </div>

            <div className="flex-1 space-y-2.5 p-5">
              {commAndFindings.findings.map((entry, idx) => (
                <div key={`find-${idx}`} className="flex items-start gap-2">
                  <textarea
                    rows={2}
                    value={entry}
                    onChange={(e) => {
                      const next = [...commAndFindings.findings];
                      next[idx] = e.target.value;
                      onUpdateFindings(next);
                    }}
                    placeholder="Enter key operational finding..."
                    className="w-full rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                  />
                  <button
                    type="button"
                    aria-label="Remove finding"
                    onClick={() => {
                      const next = commAndFindings.findings.filter((_, i) => i !== idx);
                      onUpdateFindings(next);
                    }}
                    className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-slate-200/90 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-500 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() => onUpdateFindings([...commAndFindings.findings, ''])}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 text-red-700 dark:text-red-400" />
                Add Finding
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Rule-Based Executive Summary */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 space-y-5 dark:border-slate-800 dark:bg-[#131D2E]">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Deterministic Offline Summary (included on Slide 4 of PowerPoint)
          </p>
          <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
            {execSummary.headline}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {execSummary.overview}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 border-t border-slate-200/90 pt-5 lg:grid-cols-3 dark:border-slate-800">
          <div>
            <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
              Key Strengths
            </h4>
            <ul className="mt-2.5 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              {execSummary.strengths.map((s, idx) => (
                <li key={idx} className="leading-relaxed">
                  {s}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-bold text-red-700 dark:text-red-400">
              Critical Gaps (NC / PC)
            </h4>
            <ul className="mt-2.5 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              {execSummary.criticalGaps.map((g, idx) => (
                <li key={idx} className="leading-relaxed">
                  {g}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-bold text-[#0F2942] dark:text-sky-300">
              Recommended Next Steps
            </h4>
            <ul className="mt-2.5 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              {execSummary.recommendations.map((r, idx) => (
                <li key={idx} className="leading-relaxed">
                  {r}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Corrective Action Plan (CAP) Editable Table */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Corrective Action Plan (CAP)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every No Compliance (NC) and Partial Compliance (PC) item is queued here. Adjust Priority, Owner, or Target Date before exporting `.pptx`.
          </p>
        </div>

        {capRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {scoreSummary.checkedItems === 0
                ? 'No findings recorded yet'
                : 'Zero corrective actions required'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              {scoreSummary.checkedItems === 0
                ? 'Score checklist items in Active Audit or click Load Sample Completed Audit above to preview a completed 13-section CAP.'
                : 'All evaluated checkpoints met Full Compliance (FC) standards.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/90 bg-[#EEF2F6]/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-[#0F172A]/80 dark:text-slate-400">
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Checkpoint &amp; Finding</th>
                  <th className="px-4 py-3 text-right">Rating</th>
                  <th className="px-4 py-3">Assigned Owner</th>
                  <th className="px-4 py-3">Target Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 text-sm dark:divide-slate-800/80">
                {capRows.map((row) => (
                  <tr
                    key={row.itemId}
                    className="align-top hover:bg-[#F3F5F8]/60 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3.5">
                      <select
                        value={row.priority}
                        onChange={(e) =>
                          onUpdateCapOverride(row.itemId, {
                            priority: e.target.value as CapPriority,
                          })
                        }
                        aria-label={`Priority for ${row.itemCode}`}
                        className={`min-h-[40px] rounded-xl border px-2.5 py-1 text-xs font-semibold focus:outline-none ${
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
                    <td className="px-4 py-3.5 max-w-md">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-[#0F2942] dark:text-sky-300">
                          {row.itemCode}
                        </span>{' '}
                        · {row.itemTitle}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {row.sectionTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {row.findingNote}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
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
                    <td className="px-4 py-3.5">
                      <input
                        type="text"
                        value={row.owner}
                        onChange={(e) =>
                          onUpdateCapOverride(row.itemId, { owner: e.target.value })
                        }
                        aria-label={`Owner for ${row.itemCode}`}
                        className="w-44 min-h-[40px] rounded-xl border border-slate-200/90 bg-[#FCFDFE] px-3 py-1 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <input
                        type="date"
                        value={row.targetDate}
                        onChange={(e) =>
                          onUpdateCapOverride(row.itemId, { targetDate: e.target.value })
                        }
                        aria-label={`Target date for ${row.itemCode}`}
                        className="min-h-[40px] rounded-xl border border-slate-200/90 bg-[#FCFDFE] px-3 py-1 font-mono text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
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
        <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-6 space-y-4 dark:border-slate-800 dark:bg-[#131D2E]">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Visual Evidence Attached ({galleryEntries.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Embedded directly onto Section Breakdown slides in the exported PowerPoint presentation.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {galleryEntries.map((entry) => {
              const src =
                photoUrls[entry.photo.id] || entry.photo.fallbackAssetUrl || null;
              return (
                <div
                  key={entry.photo.id}
                  className="overflow-hidden rounded-xl border border-slate-200/90 bg-[#F3F5F8]/80 flex flex-col dark:border-slate-800 dark:bg-[#0F172A]"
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
                        <HardDrive className="h-6 w-6" />
                      </div>
                    )}
                  </button>
                  <div className="flex flex-1 flex-col justify-between p-3 space-y-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                        {entry.itemLabel}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {entry.photo.caption || entry.sectionCode}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] dark:border-slate-800">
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

      {/* Historical Audits List */}
      <section className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Saved Branch Audits ({allAudits.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-saved locally in your browser so mobile refreshes never lose inspection records.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartNewAudit}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Branch Audit
          </button>
        </div>

        <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
          {allAudits.map((record) => {
            const recSum = calculateAuditScore(record);
            const isCurrent = record.id === audit.id;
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
                className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {record.branchName.trim() || 'Untitled Branch Audit'}
                    </span>
                    {isCurrent && (
                      <span className="text-xs font-semibold text-[#0F2942] dark:text-sky-300">
                        · Active
                      </span>
                    )}
                    {record.isSample && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">· Sample</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {record.auditDate} · {recSum.selectedSectionCount}/{recSum.totalSectionCount} sections ·{' '}
                    {recSum.checkedItems}/{recSum.totalItems} items · {recSum.totalPhotos} photos
                  </p>
                </button>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-[#0F2942] dark:text-sky-300 tabular-nums">
                      {recSum.totalWeightedScore.toFixed(1)}%
                    </p>
                    <p className={`text-[11px] font-semibold ${recTone}`}>{recSum.status}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDuplicateAudit(record.id)}
                    title="Duplicate audit"
                    aria-label={`Duplicate ${record.branchName || 'audit'}`}
                    className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200/90 text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <Copy className="h-4 w-4" />
                  </button>

                  {allAudits.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteAudit(record.id)}
                      title="Delete audit"
                      aria-label={`Delete ${record.branchName || 'audit'}`}
                      className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200/90 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-400 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {scoreSummary.checkedItems < scoreSummary.totalItems && (
        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-[#FCFDFE] px-4 py-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#131D2E] dark:text-slate-400">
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
