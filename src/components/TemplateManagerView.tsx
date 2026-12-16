import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Trash2,
} from 'lucide-react';
import { generateId } from '../data/defaultTemplate';
import { AuditTemplate, TemplateSection } from '../types/soca';

interface TemplateManagerViewProps {
  template: AuditTemplate;
  onUpdateTemplate: (next: AuditTemplate) => void;
  onResetDefaultTemplate: () => void;
  onStartAuditWithTemplate: () => void;
}

export const TemplateManagerView: React.FC<TemplateManagerViewProps> = ({
  template,
  onUpdateTemplate,
  onResetDefaultTemplate,
  onStartAuditWithTemplate,
}) => {
  // Expand the first section by default for mobile/tablet accordion view
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    if (template.sections[0]) init[template.sections[0].id] = true;
    return init;
  });

  // Active section selected in Desktop Master-Detail view
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    () => template.sections[0]?.id ?? ''
  );

  const selectedSectionIndex = Math.max(
    0,
    template.sections.findIndex((s) => s.id === selectedSectionId)
  );
  const activeSection = template.sections[selectedSectionIndex] ?? template.sections[0];

  const totalWeight = template.sections.reduce(
    (sum, s) => sum + (Number.isFinite(s.weight) ? s.weight : 0),
    0
  );
  const weightValid = Math.abs(totalWeight - 100) < 0.01;
  const totalItems = template.sections.reduce((sum, s) => sum + s.items.length, 0);

  const commitSections = (sections: TemplateSection[]) => {
    onUpdateTemplate({
      ...template,
      updatedAt: new Date().toISOString(),
      sections,
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleNormalizeWeights = () => {
    if (template.sections.length === 0) return;
    if (totalWeight <= 0) {
      const equal = Math.floor(100 / template.sections.length);
      const remainder = 100 - equal * template.sections.length;
      commitSections(
        template.sections.map((s, idx) => ({
          ...s,
          weight: equal + (idx === 0 ? remainder : 0),
        }))
      );
      return;
    }

    const scaled = template.sections.map((s) =>
      Math.round((s.weight / totalWeight) * 100)
    );
    const diff = 100 - scaled.reduce((a, b) => a + b, 0);
    if (scaled.length > 0) {
      scaled[0] = Math.max(0, scaled[0] + diff);
    }
    commitSections(
      template.sections.map((s, idx) => ({
        ...s,
        weight: scaled[idx],
      }))
    );
  };

  const handleAddSection = () => {
    const code = `V.${String.fromCharCode(65 + (template.sections.length % 26))}`;
    const newId = generateId('sec');
    const newSec: TemplateSection = {
      id: newId,
      code,
      pillar: 'V. Custom Compliance',
      title: `${code} CUSTOM COMPLIANCE SCORE`,
      description: 'Operational standards and branch execution criteria.',
      weight: Math.max(0, 100 - totalWeight),
      items: [
        {
          id: generateId('item'),
          code: `${code}.1`,
          title: 'New Inspection Checkpoint',
          criteria: '',
          maxPoints: 2,
        },
      ],
    };
    commitSections([...template.sections, newSec]);
    setExpandedSections((prev) => ({ ...prev, [newId]: true }));
    setSelectedSectionId(newId);
  };

  const handleMoveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= template.sections.length) return;
    const copy = [...template.sections];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    commitSections(copy);
  };

  const handleUpdateSection = (
    sectionId: string,
    patch: Partial<TemplateSection>
  ) => {
    commitSections(
      template.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s))
    );
  };

  const handleDeleteSection = (sectionId: string) => {
    if (template.sections.length <= 1) return;
    const next = template.sections.filter((s) => s.id !== sectionId);
    commitSections(next);
    if (selectedSectionId === sectionId && next[0]) {
      setSelectedSectionId(next[0].id);
    }
  };

  const handleAddItem = (sectionId: string) => {
    commitSections(
      template.sections.map((s) => {
        if (s.id !== sectionId) return s;
        const nextNum = s.items.length + 1;
        return {
          ...s,
          items: [
            ...s.items,
            {
              id: generateId('item'),
              code: `${s.code}.${nextNum}`,
              title: 'New Checklist Checkpoint',
              criteria: '',
              maxPoints: 2,
            },
          ],
        };
      })
    );
    setExpandedSections((prev) => ({ ...prev, [sectionId]: true }));
  };

  const handleUpdateItem = (
    sectionId: string,
    itemId: string,
    patch: Partial<{ code: string; title: string; criteria: string; maxPoints: number }>
  ) => {
    commitSections(
      template.sections.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              items: s.items.map((item) =>
                item.id === itemId ? { ...item, ...patch } : item
              ),
            }
          : s
      )
    );
  };

  const handleDeleteItem = (sectionId: string, itemId: string) => {
    commitSections(
      template.sections.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              items:
                s.items.length > 1
                  ? s.items.filter((i) => i.id !== itemId)
                  : s.items,
            }
          : s
      )
    );
  };

  const activeSectionMaxPoints = activeSection
    ? activeSection.items.reduce(
        (acc, item) => acc + (Number.isFinite(item.maxPoints) ? item.maxPoints : 0),
        0
      )
    : 0;

  return (
    <div className="space-y-5 lg:space-y-3.5">
      {/* Template Header & Live 100% Weight Validator */}
      <section className="rounded-2xl lg:rounded-xl border border-slate-200/90 bg-[#FCFDFE] p-5 lg:p-3.5 space-y-4 lg:space-y-2.5 dark:border-slate-800 dark:bg-[#131D2E]">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex-1 max-w-xl">
            <label
              htmlFor="template-name"
              className="mb-1 block text-xs lg:text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              Active Checklist Template · {template.sections.length} Sections · {totalItems}{' '}
              Checkpoints
            </label>
            <input
              id="template-name"
              type="text"
              value={template.name}
              onChange={(e) =>
                onUpdateTemplate({
                  ...template,
                  name: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="w-full min-h-[44px] lg:min-h-0 lg:h-8 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-base lg:text-sm font-bold text-slate-900 focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15 dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-400/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResetDefaultTemplate}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3.5 lg:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Official 13-Section Template
            </button>
            <button
              type="button"
              disabled={!weightValid}
              onClick={onStartAuditWithTemplate}
              className="inline-flex min-h-[44px] lg:min-h-0 lg:h-8 items-center gap-1.5 rounded-xl lg:rounded-lg bg-[#0F2942] px-3.5 lg:px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              Start New Audit with Template
            </button>
          </div>
        </div>

        {/* Weight Validation Status Strip */}
        <div
          className={`flex flex-col gap-2.5 rounded-xl lg:rounded-lg border p-3.5 lg:px-3.5 lg:py-2 sm:flex-row sm:items-center sm:justify-between ${
            weightValid
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-200'
              : 'border-red-300 bg-red-50 text-red-950 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-200'
          }`}
        >
          <div className="flex items-start lg:items-center gap-2.5">
            {weightValid ? (
              <CheckCircle2 className="mt-0.5 lg:mt-0 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 lg:mt-0 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            )}
            <div className="lg:flex lg:flex-wrap lg:items-baseline lg:gap-x-2.5">
              <p className="text-sm lg:text-xs font-bold">
                Total Section Weights:{' '}
                <span className="font-mono tabular-nums">{totalWeight}%</span>{' '}
                {weightValid ? '— Balanced (100%)' : '— Must Equal 100%'}
              </p>
              <p className="mt-0.5 lg:mt-0 text-xs lg:text-[11px] opacity-85">
                {weightValid
                  ? 'FC = 2 pts · PC = 1 pt · NC = 0 pts. Edits apply to new audits without altering historical records.'
                  : `Section weights are ${
                      totalWeight > 100
                        ? `over by ${totalWeight - 100}%`
                        : `short by ${100 - totalWeight}%`
                    }. Adjust weights or click Normalize to 100%.`}
              </p>
            </div>
          </div>

          {!weightValid && (
            <button
              type="button"
              onClick={handleNormalizeWeights}
              className="inline-flex min-h-[40px] lg:min-h-0 lg:h-7 items-center gap-1.5 rounded-xl lg:rounded-md bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500 whitespace-nowrap shrink-0"
            >
              <Scale className="h-3.5 w-3.5" />
              Normalize to 100%
            </button>
          )}
        </div>
      </section>

      {/* DESKTOP MASTER-DETAIL WORKSPACE (lg+) */}
      <div className="hidden lg:flex lg:items-start lg:gap-3.5">
        {/* Left Sticky Section Rail with Inline Weight Inputs */}
        <aside className="w-[295px] xl:w-[320px] shrink-0 sticky top-14 rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="flex items-center justify-between border-b border-slate-200/90 bg-[#EEF2F6]/70 px-3 py-2 dark:border-slate-800 dark:bg-[#0F172A]/80">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Sections ({template.sections.length})
            </span>
            <span
              className={`font-mono text-[11px] font-bold tabular-nums ${
                weightValid
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              Total {totalWeight}%
            </span>
          </div>

          <div className="max-h-[calc(100vh-245px)] overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800/70">
            {template.sections.map((sec) => {
              const isSelected = activeSection?.id === sec.id;
              return (
                <div
                  key={sec.id}
                  className={`flex items-center gap-2 px-2.5 py-1.5 transition-colors ${
                    isSelected
                      ? 'bg-[#0F2942]/[0.08] dark:bg-sky-500/15'
                      : 'hover:bg-[#F3F5F8] dark:hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSectionId(sec.id)}
                    className="min-w-0 flex-1 text-left focus:outline-none"
                  >
                    <p
                      className={`truncate text-xs font-semibold ${
                        isSelected
                          ? 'text-[#0F2942] dark:text-sky-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <span className="font-mono font-bold mr-1.5">{sec.code}</span>
                      {sec.title.replace(new RegExp(`^${sec.code}\\s*`, 'i'), '')}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {sec.items.length} items · {sec.pillar}
                    </p>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={sec.weight}
                      aria-label={`Weight percentage for ${sec.code}`}
                      onChange={(e) =>
                        handleUpdateSection(sec.id, {
                          weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        })
                      }
                      className="h-7 w-13 rounded-md border border-slate-300/90 bg-[#FCFDFE] px-1.5 text-right font-mono text-xs font-bold text-[#0F2942] tabular-nums focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-sky-300 dark:focus:border-sky-400"
                    />
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">%</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-slate-200/90 bg-[#EEF2F6]/50 p-2 dark:border-slate-800 dark:bg-[#0F172A]/60">
            <button
              type="button"
              onClick={handleAddSection}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-[#FCFDFE] px-3 text-xs font-semibold text-[#0F2942] hover:border-[#0F2942] hover:bg-slate-100/70 dark:border-slate-700 dark:bg-[#131D2E] dark:text-sky-300 dark:hover:border-sky-400 dark:hover:bg-slate-800/70 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Add New Audit Section
            </button>
          </div>
        </aside>

        {/* Right Active Section & Checkpoint Table Editor */}
        {activeSection && (
          <section className="min-w-0 flex-1 rounded-xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]">
            {/* Compact Section Metadata Header */}
            <div className="border-b border-slate-200/90 bg-[#EEF2F6]/65 px-4 py-3 space-y-2.5 dark:border-slate-800 dark:bg-[#0F172A]/75">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Editing Section {selectedSectionIndex + 1} of {template.sections.length} ·{' '}
                  <span className="font-mono text-[#0F2942] dark:text-sky-300">
                    {activeSection.code}
                  </span>
                </p>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={selectedSectionIndex === 0}
                    onClick={() => handleMoveSection(selectedSectionIndex, -1)}
                    title="Move section up"
                    aria-label="Move section up"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200/90 bg-[#FCFDFE] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-400 dark:hover:bg-slate-800 disabled:opacity-35"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedSectionIndex === template.sections.length - 1}
                    onClick={() => handleMoveSection(selectedSectionIndex, 1)}
                    title="Move section down"
                    aria-label="Move section down"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200/90 bg-[#FCFDFE] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-400 dark:hover:bg-slate-800 disabled:opacity-35"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={template.sections.length <= 1}
                    onClick={() => handleDeleteSection(activeSection.id)}
                    title="Delete section"
                    aria-label={`Delete ${activeSection.title}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200/90 bg-[#FCFDFE] text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-400 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 disabled:opacity-35"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Code
                  </label>
                  <input
                    type="text"
                    value={activeSection.code}
                    onChange={(e) =>
                      handleUpdateSection(activeSection.id, { code: e.target.value })
                    }
                    className="h-8 w-full rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-2.5 font-mono text-xs font-bold text-[#0F2942] focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-sky-300 dark:focus:border-sky-400"
                  />
                </div>
                <div className="col-span-5">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Section Title
                  </label>
                  <input
                    type="text"
                    value={activeSection.title}
                    onChange={(e) =>
                      handleUpdateSection(activeSection.id, { title: e.target.value })
                    }
                    className="h-8 w-full rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-2.5 text-xs font-semibold text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-100 dark:focus:border-sky-400"
                  />
                </div>
                <div className="col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Pillar Group
                  </label>
                  <input
                    type="text"
                    value={activeSection.pillar}
                    onChange={(e) =>
                      handleUpdateSection(activeSection.id, { pillar: e.target.value })
                    }
                    className="h-8 w-full rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-2.5 text-xs text-slate-800 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:focus:border-sky-400"
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Weight (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={activeSection.weight}
                    onChange={(e) =>
                      handleUpdateSection(activeSection.id, {
                        weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      })
                    }
                    className="h-8 w-full rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-2.5 font-mono text-xs font-bold text-[#0F2942] tabular-nums focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-sky-300 dark:focus:border-sky-400"
                  />
                </div>
              </div>
            </div>

            {/* Dense Checkpoint Editor Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-[#F3F5F8] text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-[#0F172A]/60 dark:text-slate-400">
                    <th className="w-28 px-3.5 py-2">Code</th>
                    <th className="px-3 py-2">Checkpoint Title</th>
                    <th className="w-24 px-3 py-2 text-right">Max Pts</th>
                    <th className="w-14 px-3 py-2 text-right">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                  {activeSection.items.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F3F5F8]/60 dark:hover:bg-slate-800/35"
                    >
                      <td className="px-3.5 py-1.5">
                        <input
                          type="text"
                          value={item.code}
                          onChange={(e) =>
                            handleUpdateItem(activeSection.id, item.id, {
                              code: e.target.value,
                            })
                          }
                          aria-label="Item code"
                          className="h-8 w-full rounded-lg border border-slate-200/90 bg-[#F3F5F8] px-2.5 font-mono text-xs font-semibold text-[#0F2942] focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-sky-300 dark:focus:border-sky-400"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) =>
                            handleUpdateItem(activeSection.id, item.id, {
                              title: e.target.value,
                            })
                          }
                          aria-label="Checkpoint title"
                          className="h-8 w-full rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-2.5 text-xs text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <input
                          type="number"
                          min={1}
                          max={100}
                          step={1}
                          value={item.maxPoints}
                          onChange={(e) =>
                            handleUpdateItem(activeSection.id, item.id, {
                              maxPoints: Math.max(1, Number(e.target.value) || 2),
                            })
                          }
                          aria-label={`Max points for ${item.code}`}
                          className="h-8 w-16 rounded-lg border border-slate-200/90 bg-[#FCFDFE] px-2 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          disabled={activeSection.items.length <= 1}
                          onClick={() => handleDeleteItem(activeSection.id, item.id)}
                          aria-label={`Delete ${item.code}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/90 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-500 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200/90 bg-[#EEF2F6]/50 px-4 py-2 dark:border-slate-800 dark:bg-[#0F172A]/60">
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {activeSection.items.length} checkpoints · {activeSectionMaxPoints} max pts
              </span>
              <button
                type="button"
                onClick={() => handleAddItem(activeSection.id)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300/90 bg-[#FCFDFE] px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Checkpoint
              </button>
            </div>
          </section>
        )}
      </div>

      {/* MOBILE / TABLET ACCORDION LIST (< lg) */}
      <div className="lg:hidden space-y-4">
        {template.sections.map((section, sIdx) => {
          const isExpanded = Boolean(expandedSections[section.id]);
          const sectionMaxPoints = section.items.reduce(
            (acc, item) => acc + (Number.isFinite(item.maxPoints) ? item.maxPoints : 0),
            0
          );

          return (
            <section
              key={section.id}
              className="rounded-2xl border border-slate-200/90 bg-[#FCFDFE] overflow-hidden dark:border-slate-800 dark:bg-[#131D2E]"
            >
              {/* Section Summary Header Row */}
              <div className="bg-[#EEF2F6]/65 p-4 lg:px-5 dark:bg-[#0F172A]/75">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-end">
                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Code
                    </label>
                    <input
                      type="text"
                      value={section.code}
                      onChange={(e) =>
                        handleUpdateSection(section.id, { code: e.target.value })
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 font-mono text-sm font-bold text-[#0F2942] focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-sky-300 dark:focus:border-sky-400"
                    />
                  </div>

                  <div className="lg:col-span-5">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Section Title ({section.pillar})
                    </label>
                    <input
                      type="text"
                      value={section.title}
                      onChange={(e) =>
                        handleUpdateSection(section.id, { title: e.target.value })
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-100 dark:focus:border-sky-400"
                    />
                  </div>

                  <div className="flex flex-wrap items-end justify-between gap-2 lg:col-span-5">
                    <div className="w-24">
                      <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Weight (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={section.weight}
                        onChange={(e) =>
                          handleUpdateSection(section.id, {
                            weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 font-mono text-sm font-bold text-[#0F2942] tabular-nums focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#131D2E] dark:text-sky-300 dark:focus:border-sky-400"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleExpand(section.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <span>
                          {section.items.length} items ({sectionMaxPoints} pts)
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={sIdx === 0}
                        onClick={() => handleMoveSection(sIdx, -1)}
                        aria-label="Move section up"
                        className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#FCFDFE] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-400 dark:hover:bg-slate-800 disabled:opacity-35"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={sIdx === template.sections.length - 1}
                        onClick={() => handleMoveSection(sIdx, 1)}
                        aria-label="Move section down"
                        className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#FCFDFE] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-400 dark:hover:bg-slate-800 disabled:opacity-35"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={template.sections.length <= 1}
                        onClick={() => handleDeleteSection(section.id)}
                        aria-label={`Delete ${section.title}`}
                        className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200/90 bg-[#FCFDFE] text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:bg-[#131D2E] dark:text-slate-400 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 disabled:opacity-35"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Expanded Checklist Items Editor */}
              {isExpanded && (
                <>
                  <div className="divide-y divide-slate-200/60 border-t border-slate-200/90 dark:divide-slate-800/80 dark:border-slate-800">
                    {section.items.map((item) => (
                      <div
                        key={item.id}
                        className="grid grid-cols-1 gap-2.5 px-4 py-3 lg:grid-cols-12 lg:items-center lg:px-5"
                      >
                        <div className="lg:col-span-2">
                          <input
                            type="text"
                            value={item.code}
                            onChange={(e) =>
                              handleUpdateItem(section.id, item.id, {
                                code: e.target.value,
                              })
                            }
                            aria-label="Item code"
                            className="w-full min-h-[42px] rounded-xl border border-slate-200/90 bg-[#F3F5F8] px-3 py-1 font-mono text-xs font-semibold text-[#0F2942] focus:border-[#0F2942] focus:bg-[#FCFDFE] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-sky-300 dark:focus:border-sky-400"
                          />
                        </div>

                        <div className="lg:col-span-8">
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) =>
                              handleUpdateItem(section.id, item.id, {
                                title: e.target.value,
                              })
                            }
                            aria-label="Checkpoint title"
                            className="w-full min-h-[42px] rounded-xl border border-slate-200/90 bg-[#FCFDFE] px-3 py-1 text-sm text-slate-900 focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2 lg:col-span-2">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            step={1}
                            value={item.maxPoints}
                            onChange={(e) =>
                              handleUpdateItem(section.id, item.id, {
                                maxPoints: Math.max(1, Number(e.target.value) || 2),
                              })
                            }
                            aria-label={`Max points for ${item.code}`}
                            className="w-16 min-h-[42px] rounded-xl border border-slate-200/90 bg-[#FCFDFE] px-2.5 py-1 font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-[#0F2942] focus:outline-none dark:border-slate-700 dark:bg-[#0F172A] dark:text-slate-100 dark:focus:border-sky-400"
                          />
                          <button
                            type="button"
                            disabled={section.items.length <= 1}
                            onClick={() => handleDeleteItem(section.id, item.id)}
                            aria-label={`Delete ${item.code}`}
                            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-200/90 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-500 dark:hover:border-red-900/70 dark:hover:bg-red-950/60 dark:hover:text-red-400 disabled:opacity-30"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-200/90 bg-[#EEF2F6]/50 px-4 py-3 lg:px-5 dark:border-slate-800 dark:bg-[#0F172A]/60">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {section.items.length} checkpoints · {sectionMaxPoints} max pts
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddItem(section.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300/90 bg-[#FCFDFE] px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Checkpoint
                    </button>
                  </div>
                </>
              )}
            </section>
          );
        })}

        <button
          type="button"
          onClick={handleAddSection}
          className="flex w-full min-h-[54px] items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-[#FCFDFE] px-4 py-3 text-sm font-semibold text-[#0F2942] hover:border-[#0F2942] hover:bg-slate-100/70 dark:border-slate-700 dark:bg-[#131D2E] dark:text-sky-300 dark:hover:border-sky-400 dark:hover:bg-slate-800/70 transition-colors"
        >
          <Plus className="h-4 w-4" />
          Add New Audit Section
        </button>
      </div>
    </div>
  );
};
