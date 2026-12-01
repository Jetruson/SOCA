import ExcelJS from 'exceljs';
import { AppSettings, AuditRecord } from '../types/soca';
import {
  calculateAuditScore,
  extractCapRows,
  generateExecutiveSummary,
  getIncludedSectionIdSet,
  resolveCommendationsAndFindings,
} from './scoring';

const PALETTE = {
  navy: 'FF0F2942',
  navyMid: 'FF173A5C',
  slateHeaderBg: 'FFE2E8F0',
  slateZebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  border: 'FFCBD5E1',
  textDark: 'FF0F172A',
  textMuted: 'FF475569',
  greenText: 'FF166534',
  greenBg: 'FFF0FDF4',
  amberText: 'FF92400E',
  amberBg: 'FFFFFBEB',
  redText: 'FF991B1B',
  redBg: 'FFFEF2F2',
  blueLink: 'FF1D4ED8',
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: PALETTE.border } },
  left: { style: 'thin', color: { argb: PALETTE.border } },
  bottom: { style: 'thin', color: { argb: PALETTE.border } },
  right: { style: 'thin', color: { argb: PALETTE.border } },
};

function estimateExcelRowHeight(texts: string[], widths: number[], minH = 20): number {
  let maxLines = 1;
  for (let i = 0; i < texts.length; i += 1) {
    const val = texts[i] || '';
    const w = Math.max(8, (widths[i] ?? 20) - 2);
    const paras = val.split('\n');
    let lines = 0;
    for (const p of paras) {
      lines += Math.max(1, Math.ceil(p.length / w));
    }
    if (lines > maxLines) maxLines = lines;
  }
  return Math.max(minH, maxLines * 15.5 + 6);
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 26;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: PALETTE.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navy } };
    cell.alignment = { vertical: 'middle', horizontal: cell.alignment?.horizontal ?? 'left', wrapText: true };
    cell.border = THIN_BORDER;
  }
}

export async function buildAuditExcelWorkbook(
  audit: AuditRecord,
  settings: AppSettings
): Promise<{ workbook: ExcelJS.Workbook; fileName: string }> {
  const includedSet = getIncludedSectionIdSet(audit);
  const includedSections = audit.sections.filter((s) => includedSet.has(s.id));
  const summary = calculateAuditScore(audit);
  const execSummary = generateExecutiveSummary(audit, summary);
  const capRows = extractCapRows(audit);
  const commAndFindings = resolveCommendationsAndFindings(audit, summary);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = audit.auditorName || settings.auditorName || 'SOCA Auditor';
  workbook.company = settings.organizationName || 'Store Operations Compliance';
  workbook.created = new Date();
  workbook.modified = new Date();

  const branchTitle = audit.branchName.trim() || 'Retail Branch Audit';

  // =========================================================================
  // SHEET 1: EXECUTIVE SCORECARD & SUMMARY
  // =========================================================================
  const wsScore = workbook.addWorksheet('Executive Scorecard', {
    views: [{ state: 'frozen', ySplit: 10 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const scWidths = [10, 44, 13, 14, 13, 14, 14, 16, 8, 8, 8, 8];
  wsScore.columns = scWidths.map((width) => ({ width }));

  // Title Banner
  wsScore.mergeCells('A1:L1');
  const titleCell = wsScore.getCell('A1');
  titleCell.value = 'SOCA — STORE OPERATIONS COMPLIANCE AUDIT REPORT';
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: PALETTE.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navy } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsScore.getRow(1).height = 32;

  wsScore.mergeCells('A2:L2');
  const subCell = wsScore.getCell('A2');
  subCell.value = `${branchTitle}${audit.branchCode ? ` (${audit.branchCode})` : ''}  |  ${
    settings.organizationName || 'Store Operations Compliance'
  }`;
  subCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.navy } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.slateHeaderBg } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsScore.getRow(2).height = 24;

  // Metadata Block (Rows 4-7)
  const metaPairs: Array<[string, string, string, string]> = [
    ['Branch Name', branchTitle, 'Audit Date', audit.auditDate || 'Not Specified'],
    ['Branch Code', audit.branchCode || '—', 'Auditor', audit.auditorName || 'Not Specified'],
    ['Store Manager', audit.storeManager || 'Not Specified', 'Audit Scope', summary.isPartialScope ? `Focused (${summary.selectedSectionCount}/${summary.totalSectionCount} sections, re-weighted to 100%)` : `Full Audit (${summary.totalSectionCount} sections)`],
    ['Overall Score', `${summary.totalWeightedScore.toFixed(1)}% (${summary.status})`, 'Checkpoints', `${summary.checkedItems}/${summary.totalItems} checked (${summary.passedItems} FC, ${summary.partialItems} PC, ${summary.failedItems} NC, ${summary.naItems} N/A)`],
  ];

  metaPairs.forEach(([k1, v1, k2, v2], idx) => {
    const rNum = 4 + idx;
    const row = wsScore.getRow(rNum);
    row.height = 20;
    wsScore.mergeCells(`B${rNum}:E${rNum}`);
    wsScore.mergeCells(`G${rNum}:L${rNum}`);

    const cK1 = row.getCell(1);
    const cV1 = row.getCell(2);
    const cK2 = row.getCell(6);
    const cV2 = row.getCell(7);

    cK1.value = k1;
    cV1.value = v1;
    cK2.value = k2;
    cV2.value = v2;

    [cK1, cK2].forEach((c) => {
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.textMuted } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.slateZebra } };
      c.alignment = { vertical: 'middle', horizontal: 'left' };
      c.border = THIN_BORDER;
    });
    [cV1, cV2].forEach((c) => {
      c.font = {
        name: 'Calibri',
        size: 10,
        bold: rNum === 7 && c === cV1,
        color: { argb: rNum === 7 && c === cV1 ? PALETTE.navy : PALETTE.textDark },
      };
      c.alignment = { vertical: 'middle', horizontal: 'left' };
      c.border = THIN_BORDER;
    });
    for (let col = 1; col <= 12; col += 1) {
      row.getCell(col).border = THIN_BORDER;
    }
  });

  // Scorecard Table Header (Row 10)
  const scHeader = wsScore.getRow(10);
  scHeader.values = [
    'Code',
    'Audit Section',
    'Base Weight',
    'Effective Wt',
    'Earned Pts',
    'Applicable Max',
    'Section %',
    'Weighted Score',
    'FC',
    'PC',
    'NC',
    'N/A',
  ];
  [3, 4, 5, 6, 7, 8].forEach((col) => {
    scHeader.getCell(col).alignment = { horizontal: 'right', vertical: 'middle' };
  });
  [9, 10, 11, 12].forEach((col) => {
    scHeader.getCell(col).alignment = { horizontal: 'center', vertical: 'middle' };
  });
  styleHeaderRow(scHeader, 12);

  let currRow = 11;
  summary.sectionSummaries.forEach((sec, idx) => {
    const row = wsScore.getRow(currRow);
    const bg = idx % 2 === 0 ? PALETTE.white : PALETTE.slateZebra;
    row.values = [
      sec.code,
      sec.title,
      sec.baseWeight / 100,
      sec.effectiveWeight / 100,
      sec.earnedPoints,
      sec.applicableMaxPoints,
      sec.sectionPercent !== null ? sec.sectionPercent / 100 : 'N/A',
      sec.weightedContribution / 100,
      sec.passedCount,
      sec.partialCount,
      sec.failedCount,
      sec.naCount,
    ];
    row.height = 21;

    for (let c = 1; c <= 12; c += 1) {
      const cell = row.getCell(c);
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: c === 1 || c === 7 || c === 8,
        color: { argb: c === 1 || c === 8 ? PALETTE.navy : PALETTE.textDark },
      };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: c <= 2 ? 'left' : c <= 8 ? 'right' : 'center',
      };
    }

    row.getCell(3).numFmt = '0.0%';
    row.getCell(4).numFmt = '0.0%';
    row.getCell(5).numFmt = '#,##0';
    row.getCell(6).numFmt = '#,##0';
    if (sec.sectionPercent !== null) {
      row.getCell(7).numFmt = '0.0%';
      const secColor =
        sec.sectionPercent >= 90
          ? { text: PALETTE.greenText, bg: PALETTE.greenBg }
          : sec.sectionPercent >= 75
          ? { text: PALETTE.amberText, bg: PALETTE.amberBg }
          : { text: PALETTE.redText, bg: PALETTE.redBg };
      row.getCell(7).font = { name: 'Calibri', size: 10, bold: true, color: { argb: secColor.text } };
      row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: secColor.bg } };
    }
    row.getCell(8).numFmt = '0.0%';
    currRow += 1;
  });

  // Total Weighted Row
  const totalRow = wsScore.getRow(currRow);
  const totalEarned = summary.sectionSummaries.reduce((s, x) => s + x.earnedPoints, 0);
  const totalApplicableMax = summary.sectionSummaries.reduce((s, x) => s + x.applicableMaxPoints, 0);
  totalRow.values = [
    'TOTAL',
    'OVERALL WEIGHTED COMPLIANCE SCORE',
    summary.selectedBaseWeight / 100,
    (summary.isPartialScope ? 100 : summary.selectedBaseWeight) / 100,
    totalEarned,
    totalApplicableMax,
    summary.status,
    summary.totalWeightedScore / 100,
    summary.passedItems,
    summary.partialItems,
    summary.failedItems,
    summary.naItems,
  ];
  totalRow.height = 25;
  for (let c = 1; c <= 12; c += 1) {
    const cell = totalRow.getCell(c);
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: PALETTE.navy } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.slateHeaderBg } };
    cell.border = THIN_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: c <= 2 ? 'left' : c <= 8 ? 'right' : 'center',
    };
  }
  totalRow.getCell(3).numFmt = '0.0%';
  totalRow.getCell(4).numFmt = '0.0%';
  totalRow.getCell(5).numFmt = '#,##0';
  totalRow.getCell(6).numFmt = '#,##0';
  totalRow.getCell(8).numFmt = '0.0%';

  // Executive Summary Insights Block below table
  currRow += 2;
  wsScore.mergeCells(`A${currRow}:L${currRow}`);
  const sumHdr = wsScore.getCell(`A${currRow}`);
  sumHdr.value = `EXECUTIVE SUMMARY — ${execSummary.headline}`;
  sumHdr.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.white } };
  sumHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyMid } };
  sumHdr.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsScore.getRow(currRow).height = 24;

  currRow += 1;
  wsScore.mergeCells(`A${currRow}:L${currRow}`);
  const ovCell = wsScore.getCell(`A${currRow}`);
  ovCell.value = execSummary.overview;
  ovCell.font = { name: 'Calibri', size: 10, color: { argb: PALETTE.textDark } };
  ovCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  ovCell.border = THIN_BORDER;
  wsScore.getRow(currRow).height = estimateExcelRowHeight([execSummary.overview], [130], 28);

  const appendInsightGroup = (heading: string, bullets: string[], fillArgb: string, textArgb: string) => {
    currRow += 1;
    wsScore.mergeCells(`A${currRow}:L${currRow}`);
    const hCell = wsScore.getCell(`A${currRow}`);
    hCell.value = heading;
    hCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: textArgb } };
    hCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    hCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    hCell.border = THIN_BORDER;
    wsScore.getRow(currRow).height = 21;

    for (const b of bullets) {
      currRow += 1;
      wsScore.mergeCells(`A${currRow}:L${currRow}`);
      const bCell = wsScore.getCell(`A${currRow}`);
      bCell.value = `• ${b}`;
      bCell.font = { name: 'Calibri', size: 9.8, color: { argb: PALETTE.textDark } };
      bCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
      bCell.border = THIN_BORDER;
      wsScore.getRow(currRow).height = estimateExcelRowHeight([b], [125], 20);
    }
  };

  const cleanComm = commAndFindings.commendations.map((s) => s.trim()).filter(Boolean);
  const cleanFind = commAndFindings.findings.map((s) => s.trim()).filter(Boolean);

  appendInsightGroup(
    'Commendations',
    cleanComm.length > 0 ? cleanComm : ['No specific commendations recorded.'],
    PALETTE.greenBg,
    PALETTE.greenText
  );
  appendInsightGroup(
    'Key Findings',
    cleanFind.length > 0 ? cleanFind : ['Zero compliance findings recorded.'],
    PALETTE.redBg,
    PALETTE.redText
  );
  appendInsightGroup('Recommended Next Steps', execSummary.recommendations, PALETTE.slateZebra, PALETTE.navy);

  // =========================================================================
  // SHEET 2: FULL CHECKLIST RESULTS
  // =========================================================================
  const wsItems = workbook.addWorksheet('Full Checklist Results', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const itemWidths = [10, 32, 22, 10, 48, 12, 10, 10, 18, 42, 9, 32];
  wsItems.columns = itemWidths.map((width) => ({ width }));

  const itemHeader = wsItems.getRow(1);
  itemHeader.values = [
    'Section',
    'Section Title',
    'Pillar',
    'Code',
    'Checkpoint Requirement',
    'Rating',
    'Earned',
    'Max Pts',
    'Sub-Step Guide',
    'Auditor Notes / Finding',
    'Photos',
    'OneDrive Evidence Links',
  ];
  [6, 7, 8, 11].forEach((c) => {
    itemHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' };
  });
  styleHeaderRow(itemHeader, 12);

  let itemRowIdx = 2;
  for (const section of includedSections) {
    for (const item of section.items) {
      const resp = audit.responses[item.id];
      const isNA = Boolean(resp?.isNA);
      const score = resp?.score ?? null;
      const isFail = !isNA && score === 0;
      const isPartial = !isNA && score !== null && score > 0 && score < item.maxPoints;
      const isPass = !isNA && score !== null && score >= item.maxPoints;

      const ratingLabel = isNA
        ? 'N/A'
        : score === null
        ? 'Pending'
        : item.maxPoints === 2
        ? isPass
          ? 'FC (2/2)'
          : isFail
          ? 'NC (0/2)'
          : `PC (${score}/2)`
        : `${score}/${item.maxPoints}`;

      const subStepText =
        item.subSteps && item.subSteps.length > 0
          ? `${resp?.checkedSubSteps?.length ?? 0} / ${item.subSteps.length} steps observed`
          : '—';

      const notesText = resp?.notes?.trim() ?? '';
      const photos = resp?.photos ?? [];
      const linksText = photos
        .map((p) => p.oneDriveUrl)
        .filter((u): u is string => Boolean(u))
        .join('\n');

      const row = wsItems.getRow(itemRowIdx);
      const bg = itemRowIdx % 2 === 0 ? PALETTE.white : PALETTE.slateZebra;
      row.values = [
        section.code,
        section.title,
        section.pillar,
        item.code,
        item.title,
        ratingLabel,
        isNA || score === null ? '—' : score,
        isNA ? 'Excluded' : item.maxPoints,
        subStepText,
        notesText || '—',
        photos.length,
        linksText || (photos.length > 0 ? 'Stored locally in browser' : '—'),
      ];

      row.height = estimateExcelRowHeight(
        [section.title, item.title, notesText, linksText],
        [32, 48, 42, 32],
        21
      );

      for (let c = 1; c <= 12; c += 1) {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Calibri',
          size: 9.8,
          bold: c === 1 || c === 4,
          color: { argb: c === 1 || c === 4 ? PALETTE.navy : PALETTE.textDark },
        };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: [6, 7, 8, 11].includes(c) ? 'center' : 'left',
          wrapText: true,
        };
      }

      const ratingCell = row.getCell(6);
      if (isPass) {
        ratingCell.font = { name: 'Calibri', size: 9.8, bold: true, color: { argb: PALETTE.greenText } };
        ratingCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenBg } };
      } else if (isPartial) {
        ratingCell.font = { name: 'Calibri', size: 9.8, bold: true, color: { argb: PALETTE.amberText } };
        ratingCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.amberBg } };
      } else if (isFail) {
        ratingCell.font = { name: 'Calibri', size: 9.8, bold: true, color: { argb: PALETTE.redText } };
        ratingCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.redBg } };
      } else {
        ratingCell.font = { name: 'Calibri', size: 9.8, bold: true, color: { argb: PALETTE.textMuted } };
      }

      itemRowIdx += 1;
    }
  }

  wsItems.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, itemRowIdx - 1), column: 12 },
  };

  // =========================================================================
  // SHEET 3: CORRECTIVE ACTION PLAN (CAP)
  // =========================================================================
  const wsCap = workbook.addWorksheet('Corrective Action Plan', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const capWidths = [12, 10, 30, 40, 10, 10, 44, 24, 14, 9];
  wsCap.columns = capWidths.map((width) => ({ width }));

  const capHeader = wsCap.getRow(1);
  capHeader.values = [
    'Priority',
    'Code',
    'Audit Section',
    'Checkpoint',
    'Rating',
    'Score',
    'Finding & Required Action',
    'Action Owner',
    'Target Date',
    'Photos',
  ];
  [1, 5, 6, 9, 10].forEach((c) => {
    capHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' };
  });
  styleHeaderRow(capHeader, 10);

  if (capRows.length === 0) {
    wsCap.mergeCells('A2:J2');
    const c = wsCap.getCell('A2');
    c.value = '100% Compliance Achieved — Zero Corrective Actions Required.';
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.greenText } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenBg } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
    wsCap.getRow(2).height = 28;
  } else {
    capRows.forEach((cap, idx) => {
      const rNum = 2 + idx;
      const row = wsCap.getRow(rNum);
      const bg = idx % 2 === 0 ? PALETTE.white : PALETTE.slateZebra;

      row.values = [
        cap.priority.toUpperCase(),
        cap.itemCode,
        cap.sectionTitle,
        cap.itemTitle,
        cap.ratingLabel,
        `${cap.earnedScore}/${cap.maxPoints}`,
        cap.findingNote,
        cap.owner,
        cap.targetDate,
        cap.photoCount,
      ];

      row.height = estimateExcelRowHeight(
        [cap.sectionTitle, cap.itemTitle, cap.findingNote, cap.owner],
        [30, 40, 44, 24],
        24
      );

      for (let c = 1; c <= 10; c += 1) {
        const cell = row.getCell(c);
        cell.font = {
          name: 'Calibri',
          size: 9.8,
          bold: c === 1 || c === 2 || c === 5 || c === 9,
          color: { argb: c === 2 || c === 9 ? PALETTE.navy : PALETTE.textDark },
        };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: [1, 5, 6, 9, 10].includes(c) ? 'center' : 'left',
          wrapText: true,
        };
      }

      const pCell = row.getCell(1);
      if (cap.priority === 'High') {
        pCell.font = { name: 'Calibri', size: 9.8, bold: true, color: { argb: PALETTE.redText } };
        pCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.redBg } };
      } else if (cap.priority === 'Medium') {
        pCell.font = { name: 'Calibri', size: 9.8, bold: true, color: { argb: PALETTE.amberText } };
        pCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.amberBg } };
      }
    });

    wsCap.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1 + capRows.length, column: 10 },
    };
  }

  // =========================================================================
  // SHEET 4: PHOTO EVIDENCE LOG
  // =========================================================================
  const wsPhotos = workbook.addWorksheet('Photo Evidence Log', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const photoWidths = [10, 10, 38, 28, 38, 22, 16, 44];
  wsPhotos.columns = photoWidths.map((width) => ({ width }));

  const photoHeader = wsPhotos.getRow(1);
  photoHeader.values = [
    'Section',
    'Code',
    'Checkpoint',
    'File Name',
    'Caption / Annotation',
    'Captured At',
    'Sync Status',
    'OneDrive URL',
  ];
  [7].forEach((c) => {
    photoHeader.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' };
  });
  styleHeaderRow(photoHeader, 8);

  let photoRowIdx = 2;
  for (const section of includedSections) {
    for (const item of section.items) {
      const photos = audit.responses[item.id]?.photos ?? [];
      for (const p of photos) {
        const row = wsPhotos.getRow(photoRowIdx);
        const bg = photoRowIdx % 2 === 0 ? PALETTE.white : PALETTE.slateZebra;

        row.values = [
          section.code,
          item.code,
          item.title,
          p.fileName,
          p.caption || '—',
          p.capturedAt ? new Date(p.capturedAt).toLocaleString() : '—',
          p.syncStatus === 'synced' ? 'Synced' : p.syncStatus === 'error' ? 'Error' : 'Local Only',
          p.oneDriveUrl || 'Stored locally (not uploaded to OneDrive)',
        ];

        row.height = estimateExcelRowHeight([item.title, p.caption || '', p.fileName], [38, 38, 28], 22);

        for (let c = 1; c <= 8; c += 1) {
          const cell = row.getCell(c);
          cell.font = {
            name: 'Calibri',
            size: 9.8,
            bold: c === 1 || c === 2,
            color: { argb: c === 1 || c === 2 ? PALETTE.navy : PALETTE.textDark },
          };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
          cell.border = THIN_BORDER;
          cell.alignment = {
            vertical: 'middle',
            horizontal: c === 7 ? 'center' : 'left',
            wrapText: true,
          };
        }

        if (p.oneDriveUrl) {
          const linkCell = row.getCell(8);
          linkCell.value = { text: p.oneDriveUrl, hyperlink: p.oneDriveUrl };
          linkCell.font = {
            name: 'Calibri',
            size: 9.8,
            color: { argb: PALETTE.blueLink },
            underline: true,
          };
        }

        photoRowIdx += 1;
      }
    }
  }

  if (photoRowIdx === 2) {
    wsPhotos.mergeCells('A2:H2');
    const c = wsPhotos.getCell('A2');
    c.value = 'No photographic evidence attached to this audit.';
    c.font = { name: 'Calibri', size: 10, italic: true, color: { argb: PALETTE.textMuted } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = THIN_BORDER;
    wsPhotos.getRow(2).height = 24;
  }

  const safeCode = (audit.branchCode || audit.branchName || 'Store')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `SOCA_Audit_${safeCode}_${audit.auditDate || 'Report'}.xlsx`;

  return { workbook, fileName };
}

export async function generateAuditExcel(
  audit: AuditRecord,
  settings: AppSettings
): Promise<string> {
  const { workbook, fileName } = await buildAuditExcelWorkbook(audit, settings);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileName;
}
