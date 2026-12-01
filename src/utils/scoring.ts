import {
  AuditRecord,
  AuditScoreSummary,
  CapPriority,
  CapRow,
  ComplianceStatus,
  ExecutiveSummaryReport,
  SectionScoreSummary,
} from '../types/soca';

export function getComplianceStatus(score: number, checkedItems: number): ComplianceStatus {
  if (checkedItems === 0) return 'Not Started';
  if (score >= 90) return 'Exemplary';
  if (score >= 75) return 'Compliant';
  return 'Action Required';
}

export function getIncludedSectionIdSet(audit: AuditRecord): Set<string> {
  if (Array.isArray(audit.selectedSectionIds) && audit.selectedSectionIds.length > 0) {
    const valid = audit.selectedSectionIds.filter((id) =>
      audit.sections.some((s) => s.id === id)
    );
    if (valid.length > 0) return new Set(valid);
  }
  return new Set(audit.sections.map((s) => s.id));
}

export function calculateAuditScore(audit: AuditRecord): AuditScoreSummary {
  const includedSet = getIncludedSectionIdSet(audit);

  const totalWeightConfigured = audit.sections.reduce(
    (sum, s) => sum + (Number.isFinite(s.weight) ? s.weight : 0),
    0
  );
  const selectedBaseWeight = audit.sections
    .filter((s) => includedSet.has(s.id))
    .reduce((sum, s) => sum + (Number.isFinite(s.weight) ? s.weight : 0), 0);

  const selectedSectionCount = audit.sections.filter((s) => includedSet.has(s.id)).length;
  const totalSectionCount = audit.sections.length;
  const isPartialScope = selectedSectionCount < totalSectionCount;

  let totalItems = 0;
  let checkedItems = 0;
  let naItems = 0;
  let passedItems = 0;
  let partialItems = 0;
  let failedItems = 0;
  let totalPhotos = 0;
  let syncedPhotos = 0;
  let localPhotos = 0;
  let rawActiveEffectiveWeight = 0;
  let rawWeightedSum = 0;

  const allSectionSummaries: SectionScoreSummary[] = audit.sections.map((section) => {
    const isIncluded = includedSet.has(section.id);

    // Proportional re-weighting to 100% when auditing a subset of sections;
    // when auditing the full template, keep exact configured section weights.
    const rawEffectiveWeight = !isIncluded
      ? 0
      : isPartialScope
      ? selectedBaseWeight > 0
        ? (section.weight / selectedBaseWeight) * 100
        : 100 / Math.max(1, selectedSectionCount)
      : section.weight;

    let earnedPoints = 0;
    let applicableMaxPoints = 0;
    let totalMaxPoints = 0;
    let sectionChecked = 0;
    let sectionNA = 0;
    let sectionFailed = 0;
    let sectionPartial = 0;
    let sectionPassed = 0;
    let sectionPhotos = 0;

    for (const item of section.items) {
      totalMaxPoints += item.maxPoints;
      const resp = audit.responses[item.id];
      const photos = resp?.photos ?? [];
      sectionPhotos += photos.length;

      if (isIncluded) {
        totalItems += 1;
        totalPhotos += photos.length;
        for (const photo of photos) {
          if (photo.syncStatus === 'synced') syncedPhotos += 1;
          else localPhotos += 1;
        }
      }

      if (resp?.isNA) {
        sectionNA += 1;
        sectionChecked += 1;
        if (isIncluded) {
          naItems += 1;
          checkedItems += 1;
        }
        continue;
      }

      applicableMaxPoints += item.maxPoints;

      if (resp && resp.score !== null) {
        const clampedScore = Math.max(0, Math.min(item.maxPoints, resp.score));
        earnedPoints += clampedScore;
        sectionChecked += 1;
        if (isIncluded) checkedItems += 1;

        if (clampedScore >= item.maxPoints) {
          sectionPassed += 1;
          if (isIncluded) passedItems += 1;
        } else if (clampedScore === 0) {
          sectionFailed += 1;
          if (isIncluded) failedItems += 1;
        } else {
          sectionPartial += 1;
          if (isIncluded) partialItems += 1;
        }
      }
    }

    const sectionPercent =
      applicableMaxPoints > 0 ? (earnedPoints / applicableMaxPoints) * 100 : null;

    const rawContribution =
      isIncluded && sectionPercent !== null
        ? (sectionPercent * rawEffectiveWeight) / 100
        : 0;

    if (isIncluded && sectionPercent !== null) {
      rawActiveEffectiveWeight += rawEffectiveWeight;
      rawWeightedSum += rawContribution;
    }

    return {
      sectionId: section.id,
      code: section.code,
      pillar: section.pillar,
      title: section.title,
      isIncluded,
      baseWeight: section.weight,
      effectiveWeight: Number(rawEffectiveWeight.toFixed(2)),
      earnedPoints,
      applicableMaxPoints,
      totalMaxPoints,
      sectionPercent,
      weightedContribution: rawContribution,
      checkedCount: sectionChecked,
      totalItems: section.items.length,
      naCount: sectionNA,
      failedCount: sectionFailed,
      partialCount: sectionPartial,
      passedCount: sectionPassed,
      photoCount: sectionPhotos,
    };
  });

  const sectionSummaries = allSectionSummaries.filter((s) => s.isIncluded);

  // Target total weight is 100% for partial scope, or selectedBaseWeight for full scope.
  // If an entire section is marked N/A (rawActiveEffectiveWeight < targetWeight), re-normalize
  // across evaluated sections so N/A sections never penalize the branch.
  const targetWeight = isPartialScope ? 100 : selectedBaseWeight;
  const computedTotal =
    rawActiveEffectiveWeight > 0 && rawActiveEffectiveWeight < targetWeight - 0.001
      ? (rawWeightedSum / rawActiveEffectiveWeight) * targetWeight
      : rawWeightedSum;

  const clampedTotal = Math.max(0, Math.min(100, computedTotal));
  const totalWeightedScore = Number(clampedTotal.toFixed(1));
  const status = getComplianceStatus(totalWeightedScore, checkedItems);
  const completionPercent = totalItems > 0 ? (checkedItems / totalItems) * 100 : 0;

  return {
    totalWeightedScore,
    totalWeightConfigured,
    selectedBaseWeight,
    selectedSectionCount,
    totalSectionCount,
    isPartialScope,
    activeEffectiveWeight: Number(rawActiveEffectiveWeight.toFixed(1)),
    status,
    checkedItems,
    totalItems,
    naItems,
    passedItems,
    partialItems,
    failedItems,
    totalPhotos,
    syncedPhotos,
    localPhotos,
    completionPercent: Number(completionPercent.toFixed(0)),
    sectionSummaries,
    allSectionSummaries,
  };
}

function addDaysToIsoDate(baseDate: string, days: number): string {
  const parsed = new Date(`${baseDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  parsed.setDate(parsed.getDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function extractCapRows(audit: AuditRecord): CapRow[] {
  const includedSet = getIncludedSectionIdSet(audit);
  const rows: CapRow[] = [];

  for (const section of audit.sections) {
    if (!includedSet.has(section.id)) continue;

    for (const item of section.items) {
      const resp = audit.responses[item.id];
      if (!resp || resp.isNA || resp.score === null) continue;
      if (resp.score >= item.maxPoints) continue;

      const severity: 'fail' | 'partial' = resp.score === 0 ? 'fail' : 'partial';
      const ratingLabel: 'NC' | 'PC' = severity === 'fail' ? 'NC' : 'PC';
      const pct = item.maxPoints > 0 ? (resp.score / item.maxPoints) * 100 : 0;
      const isCriticalDomain =
        /statutory|bir|permit|fire|safety|exit|cash|pcf|vault|extinguisher|icc/i.test(
          `${section.title} ${item.title}`
        );

      let defaultPriority: CapPriority = 'Low';
      if (severity === 'fail' || (isCriticalDomain && pct < 60)) {
        defaultPriority = 'High';
      } else if (pct <= 50 || isCriticalDomain) {
        defaultPriority = 'Medium';
      }

      const defaultDays =
        defaultPriority === 'High' ? 3 : defaultPriority === 'Medium' ? 7 : 14;

      const override = audit.capOverrides[item.id];
      const priority = override?.priority ?? defaultPriority;
      const targetDate =
        override?.targetDate ?? addDaysToIsoDate(audit.auditDate, defaultDays);
      const owner =
        override?.owner ??
        (audit.storeManager ? `${audit.storeManager} (Store Manager)` : 'Store Manager');

      rows.push({
        itemId: item.id,
        itemCode: item.code,
        sectionId: section.id,
        sectionCode: section.code,
        sectionTitle: section.title,
        itemTitle: item.title,
        earnedScore: resp.score,
        maxPoints: item.maxPoints,
        ratingLabel,
        severity,
        findingNote:
          resp.notes.trim() ||
          (severity === 'fail'
            ? 'No Compliance (NC) recorded during audit; immediate corrective action required.'
            : 'Partial Compliance (PC) noted; close gap to achieve Full Compliance (FC).'),
        priority,
        targetDate,
        owner,
        photoCount: resp.photos?.length ?? 0,
      });
    }
  }

  const priorityOrder: Record<CapPriority, number> = { High: 0, Medium: 1, Low: 2 };
  rows.sort((a, b) => {
    const pDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
    if (pDiff !== 0) return pDiff;
    return a.earnedScore / Math.max(1, a.maxPoints) - b.earnedScore / Math.max(1, b.maxPoints);
  });

  return rows;
}

export function generateExecutiveSummary(
  audit: AuditRecord,
  summary: AuditScoreSummary
): ExecutiveSummaryReport {
  const branch = audit.branchName.trim() || 'Unnamed Branch';

  if (summary.checkedItems === 0) {
    return {
      headline: `${branch} — Inspection Pending`,
      overview:
        'No checklist checkpoints have been scored yet. Select your target sections and record FC (2), PC (1), NC (0), or N/A ratings in Active Audit to generate weighted compliance insights.',
      strengths: ['Official 13-section checklist loaded and ready for branch inspection.'],
      criticalGaps: ['Awaiting field inspection entries.'],
      recommendations: [
        'Choose any section to begin auditing and attach photo evidence for PC or NC findings.',
      ],
    };
  }

  const evaluatedSections = summary.sectionSummaries.filter(
    (s) => s.sectionPercent !== null
  );
  const sortedBest = [...evaluatedSections].sort(
    (a, b) => (b.sectionPercent ?? 0) - (a.sectionPercent ?? 0)
  );
  const sortedLowest = [...evaluatedSections].sort(
    (a, b) => (a.sectionPercent ?? 0) - (b.sectionPercent ?? 0)
  );

  const scopeNote = summary.isPartialScope
    ? ` Focused audit covered ${summary.selectedSectionCount} of ${summary.totalSectionCount} sections (re-weighted proportionally from ${summary.selectedBaseWeight}% base weight to 100%).`
    : ` Full ${summary.totalSectionCount}-section compliance audit evaluated across all operational pillars.`;

  const completenessNote =
    summary.checkedItems < summary.totalItems
      ? ` Currently ${summary.completionPercent}% complete (${summary.checkedItems}/${summary.totalItems} checkpoints scored).`
      : ` All ${summary.totalItems} in-scope checkpoints evaluated (${summary.naItems} marked N/A and excluded from denominator).`;

  const headline = `${branch} achieved ${summary.totalWeightedScore.toFixed(1)}% (${summary.status})`;

  const overview = `Overall branch compliance stands at ${summary.totalWeightedScore.toFixed(
    1
  )}% with ${summary.passedItems} FC (Full Compliance), ${summary.partialItems} PC (Partial Compliance), and ${
    summary.failedItems
  } NC (No Compliance) checkpoints.${scopeNote}${completenessNote}`;

  const strengths: string[] = [];
  const perfectSections = sortedBest.filter((s) => (s.sectionPercent ?? 0) >= 95);
  if (perfectSections.length > 0) {
    const listed = perfectSections
      .slice(0, 4)
      .map((s) => `${s.code} (${(s.sectionPercent ?? 0).toFixed(0)}%)`)
      .join(', ');
    strengths.push(
      `${perfectSections.length} section${
        perfectSections.length === 1 ? '' : 's'
      } scored 95% or higher: ${listed}${perfectSections.length > 4 ? ', and more' : ''}.`
    );
  } else if (sortedBest[0]) {
    strengths.push(
      `Strongest performance recorded in ${sortedBest[0].title} at ${(
        sortedBest[0].sectionPercent ?? 0
      ).toFixed(1)}%.`
    );
  }

  if (summary.passedItems > 0) {
    strengths.push(
      `${summary.passedItems} checkpoints met Full Compliance (FC = 2 pts) standards.`
    );
  }

  if (summary.totalPhotos > 0) {
    strengths.push(
      `${summary.totalPhotos} photo evidence attachment${
        summary.totalPhotos === 1 ? '' : 's'
      } captured (${summary.syncedPhotos} synced to OneDrive, ${summary.localPhotos} stored locally).`
    );
  }

  const criticalGaps: string[] = [];
  const capRows = extractCapRows(audit);
  const ncs = capRows.filter((r) => r.ratingLabel === 'NC');
  const pcs = capRows.filter((r) => r.ratingLabel === 'PC');

  for (const f of ncs.slice(0, 3)) {
    criticalGaps.push(`NC (0/2) — ${f.itemCode} ${f.itemTitle}: ${f.findingNote}`);
  }
  for (const p of pcs.slice(0, Math.max(0, 4 - criticalGaps.length))) {
    criticalGaps.push(
      `PC (${p.earnedScore}/${p.maxPoints}) — ${p.itemCode} ${p.itemTitle}: ${p.findingNote}`
    );
  }
  if (criticalGaps.length === 0) {
    criticalGaps.push('Zero No Compliance (NC) or Partial Compliance (PC) gaps recorded.');
  }

  const recommendations: string[] = [];
  if (ncs.length > 0) {
    recommendations.push(
      `Close ${ncs.length} No Compliance (NC) critical finding${
        ncs.length === 1 ? '' : 's'
      } within 72 hours with photo proof submitted to Regional Operations.`
    );
  }
  if (sortedLowest[0] && (sortedLowest[0].sectionPercent ?? 100) < 90) {
    const weak = sortedLowest[0];
    recommendations.push(
      `Focus Store Manager follow-up on ${weak.code} (${(
        weak.sectionPercent ?? 0
      ).toFixed(1)}%, carrying ${weak.effectiveWeight.toFixed(1)}% effective weight).`
    );
  }
  if (pcs.length > 0) {
    recommendations.push(
      `Remediate ${pcs.length} Partial Compliance (PC) item${
        pcs.length === 1 ? '' : 's'
      } ahead of next cycle to bring branch compliance above 95%.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Maintain daily opening, financial, and safety routines and share best practices across district stores.'
    );
  }

  return {
    headline,
    overview,
    strengths,
    criticalGaps,
    recommendations,
  };
}

export interface CommendationsAndFindings {
  commendations: string[];
  findings: string[];
  isCustomCommendations: boolean;
  isCustomFindings: boolean;
}

export function buildAutoCommendations(
  audit: AuditRecord,
  summary: AuditScoreSummary
): string[] {
  if (summary.checkedItems === 0) {
    return ['Score audit checkpoints to automatically generate branch commendations.'];
  }

  const items: string[] = [];
  const evaluated = summary.sectionSummaries.filter((s) => s.sectionPercent !== null);
  const perfectSections = evaluated.filter((s) => (s.sectionPercent ?? 0) >= 100);

  if (summary.totalWeightedScore >= 90) {
    items.push(
      `Exemplary overall store compliance at ${summary.totalWeightedScore.toFixed(
        1
      )}% with ${summary.passedItems} Full Compliance (FC) checkpoints achieved.`
    );
  } else if (summary.totalWeightedScore >= 75) {
    items.push(
      `Solid store compliance standing at ${summary.totalWeightedScore.toFixed(
        1
      )}% (${summary.passedItems} checkpoints rated Full Compliance).`
    );
  }

  if (perfectSections.length > 0 && perfectSections.length <= 4) {
    for (const sec of perfectSections) {
      items.push(
        `100% Full Compliance in ${sec.title} (${sec.earnedPoints}/${sec.applicableMaxPoints} pts, zero non-compliance items).`
      );
    }
  } else if (perfectSections.length > 4) {
    const topCodes = perfectSections.map((s) => s.code).join(', ');
    items.push(
      `Achieved 100% Full Compliance across ${perfectSections.length} sections (${topCodes}) with zero deficiencies.`
    );
    for (const sec of perfectSections.slice(0, 3)) {
      items.push(
        `Perfect execution in ${sec.title} (${sec.earnedPoints}/${sec.applicableMaxPoints} pts).`
      );
    }
  } else {
    const topTwo = [...evaluated]
      .sort((a, b) => (b.sectionPercent ?? 0) - (a.sectionPercent ?? 0))
      .slice(0, 2);
    for (const sec of topTwo) {
      if ((sec.sectionPercent ?? 0) >= 85) {
        items.push(
          `Strong performance in ${sec.title} at ${(sec.sectionPercent ?? 0).toFixed(
            1
          )}% (${sec.earnedPoints}/${sec.applicableMaxPoints} pts).`
        );
      }
    }
  }

  // Highlight any positive auditor notes attached to FC (full-score) checkpoints
  const includedSet = getIncludedSectionIdSet(audit);
  for (const section of audit.sections) {
    if (!includedSet.has(section.id)) continue;
    for (const item of section.items) {
      if (items.length >= 6) break;
      const resp = audit.responses[item.id];
      if (!resp || resp.isNA || resp.score === null) continue;
      if (resp.score >= item.maxPoints && resp.notes?.trim()) {
        items.push(`${item.code} (${item.title}): ${resp.notes.trim()}`);
      }
    }
  }

  if (items.length === 0) {
    items.push(
      `Branch completed ${summary.checkedItems} of ${summary.totalItems} checkpoints with ${summary.passedItems} Full Compliance (FC) ratings.`
    );
  }

  return items;
}

export function buildAutoFindings(
  audit: AuditRecord,
  summary: AuditScoreSummary
): string[] {
  if (summary.checkedItems === 0) {
    return ['No findings recorded yet. Score checkpoints in Active Audit to populate findings.'];
  }

  const capRows = extractCapRows(audit);
  if (capRows.length === 0) {
    return ['Zero No Compliance (NC) or Partial Compliance (PC) findings recorded during this inspection.'];
  }

  return capRows.map(
    (row) =>
      `[${row.ratingLabel} · ${row.priority}] ${row.itemCode} ${row.itemTitle} — ${row.findingNote}`
  );
}

export function resolveCommendationsAndFindings(
  audit: AuditRecord,
  summary: AuditScoreSummary
): CommendationsAndFindings {
  const isCustomCommendations = audit.customCommendations !== undefined;
  const isCustomFindings = audit.customFindings !== undefined;

  return {
    commendations: isCustomCommendations
      ? audit.customCommendations!
      : buildAutoCommendations(audit, summary),
    findings: isCustomFindings
      ? audit.customFindings!
      : buildAutoFindings(audit, summary),
    isCustomCommendations,
    isCustomFindings,
  };
}

