import PptxGenJS from 'pptxgenjs';
import {
  AppSettings,
  AuditRecord,
  PhotoEvidenceMeta,
  PptxDetailMode,
} from '../types/soca';
import { fetchAssetAsDataUrl, getPhotosMap } from './mediaDb';
import {
  calculateAuditScore,
  extractCapRows,
  generateExecutiveSummary,
  getIncludedSectionIdSet,
  resolveCommendationsAndFindings,
} from './scoring';

const COLORS = {
  navy: '0F2942',
  navyLight: '173A5C',
  slateCanvas: 'F8FAFC',
  white: 'FFFFFF',
  border: 'CBD5E1',
  borderLight: 'E2E8F0',
  textDark: '0F172A',
  textMuted: '475569',
  textSoft: '64748B',
  green: '16A34A',
  greenBg: 'F0FDF4',
  amber: 'D97706',
  amberBg: 'FFFBEB',
  red: 'DC2626',
  redBg: 'FEF2F2',
  blueLink: '1D4ED8',
};

// Standard PowerPoint Widescreen 16:9 Slide Geometry (LAYOUT_WIDE = 13.333" x 7.50")
const SLIDE_W = 13.333;
const SLIDE_H = 7.5;
const CONTENT_X = 0.55;
const CONTENT_W = 12.23; // 0.55 + 12.23 = 12.78 (symmetric ~0.55" margins)
const CONTENT_TOP_Y = 1.08;
const CONTENT_MAX_Y = 6.78; // Generous 0.34" clearance above footer at y = 7.12"
const FOOTER_Y = 7.12;

function getStatusColor(status: string): string {
  if (status === 'Exemplary') return COLORS.green;
  if (status === 'Compliant') return COLORS.amber;
  if (status === 'Action Required') return COLORS.red;
  return COLORS.textSoft;
}

function truncateText(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Fallback binary header dimension reader for PNG, JPEG, and WebP base64 data URLs.
 * Ensures true aspect ratio is preserved even if DOM Image decoding is unavailable.
 */
function parseImageDimensionsFromBase64(dataUrl: string): ImageDimensions | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const base64 = dataUrl.slice(commaIdx + 1).trim();
  if (!base64) return null;

  let bytes: Uint8Array;
  try {
    if (typeof atob === 'function') {
      // Only decode up to the first 64 KB — plenty to locate PNG IHDR, WebP header, or JPEG SOF
      const sampleChars = Math.min(base64.length, 88000);
      const alignedChars = sampleChars - (sampleChars % 4);
      const bin = atob(base64.slice(0, alignedChars));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (bytes.length < 24) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at bytes 16..23
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const width =
      ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height =
      ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (width > 0 && height > 0) return { width, height };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8 ') {
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (width > 0 && height > 0) return { width, height };
    }
  }

  // JPEG: FF D8 followed by marker segments until a Start-of-Frame (SOF) marker
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      while (offset < bytes.length && bytes[offset] !== 0xff) {
        offset += 1;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;

      // Standalone markers without length field
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2) break;

      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 7 <= bytes.length) {
        const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        if (width > 0 && height > 0) return { width, height };
      }
      offset += segLen;
    }
  }

  return null;
}

/**
 * Measures the natural pixel width and height of an image data URL.
 * Uses browser Image decoding first, falling back to binary header parsing.
 */
async function measureImageDataUrl(dataUrl: string): Promise<ImageDimensions | null> {
  if (typeof Image !== 'undefined') {
    const domDims = await new Promise<ImageDimensions | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
    if (domDims) return domDims;
  }
  return parseImageDimensionsFromBase64(dataUrl);
}

/**
 * Calculates exact aspect-ratio-preserving image bounds (in inches) centered
 * inside the target slot so PowerPoint/Google Slides/Keynote never distort photos.
 */
function computeContainedImageRect(
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  dims: ImageDimensions | null
): { x: number; y: number; w: number; h: number } {
  const naturalW = dims && dims.width > 0 ? dims.width : 4;
  const naturalH = dims && dims.height > 0 ? dims.height : 3;
  const scale = Math.min(boxW / naturalW, boxH / naturalH);
  const drawW = Number((naturalW * scale).toFixed(4));
  const drawH = Number((naturalH * scale).toFixed(4));
  const drawX = Number((boxX + (boxW - drawW) / 2).toFixed(4));
  const drawY = Number((boxY + (boxH - drawH) / 2).toFixed(4));
  return { x: drawX, y: drawY, w: drawW, h: drawH };
}

/**
 * Conservatively estimates wrapped text height in inches for Calibri across
 * PowerPoint, Google Slides, Keynote, and WPS Office so table rows never expand
 * past the slide footer.
 */
function estimateTextHeightIn(
  text: string,
  colWidthIn: number,
  fontSizePt: number,
  horizontalMarginPt = 12
): number {
  const usableW = Math.max(0.5, colWidthIn - horizontalMarginPt / 72);
  // Conservative width factor (~0.60em) to account for font metric differences across viewers
  const avgCharW = (fontSizePt * 0.6) / 72;
  const charsPerLine = Math.max(6, Math.floor(usableW / avgCharW));
  const lineHeightIn = (fontSizePt * 1.38) / 72;

  const paragraphs = text.split('\n');
  let totalLines = 0;
  for (const para of paragraphs) {
    if (!para.trim()) {
      totalLines += 0.6;
    } else {
      totalLines += Math.max(1, Math.ceil(para.length / charsPerLine));
    }
  }
  return totalLines * lineHeightIn;
}

function estimateTableRowHeightIn(
  cellTexts: string[],
  colWidths: number[],
  fontSizePt: number,
  verticalPaddingPt = 7,
  minRowH = 0.3
): number {
  let maxTextH = 0;
  for (let i = 0; i < cellTexts.length; i += 1) {
    const h = estimateTextHeightIn(cellTexts[i] || '', colWidths[i] ?? 2, fontSizePt, 14);
    if (h > maxTextH) maxTextH = h;
  }
  const padIn = verticalPaddingPt / 72 + 0.06;
  return Number(Math.max(minRowH, maxTextH + padIn).toFixed(3));
}

function addSlideHeader(
  slide: PptxGenJS.Slide,
  title: string,
  subtitle: string,
  branchLabel: string,
  pageNum: number
): void {
  slide.addShape('rect', {
    x: 0,
    y: 0,
    w: SLIDE_W,
    h: 0.1,
    fill: { color: COLORS.navy },
  });

  slide.addText(truncateText(title, 78), {
    x: CONTENT_X,
    y: 0.2,
    w: 9.0,
    h: 0.38,
    fontFace: 'Calibri',
    fontSize: 18.5,
    bold: true,
    color: COLORS.navy,
    shrinkText: true,
    margin: 0,
  });

  slide.addText(truncateText(subtitle, 118), {
    x: CONTENT_X,
    y: 0.6,
    w: 9.4,
    h: 0.26,
    fontFace: 'Calibri',
    fontSize: 9.8,
    color: COLORS.textMuted,
    shrinkText: true,
    margin: 0,
  });

  slide.addText(truncateText(branchLabel, 38), {
    x: 9.65,
    y: 0.26,
    w: 3.13,
    h: 0.32,
    align: 'right',
    fontFace: 'Calibri',
    fontSize: 10,
    bold: true,
    color: COLORS.textMuted,
    shrinkText: true,
    margin: 0,
  });

  slide.addShape('line', {
    x: CONTENT_X,
    y: 0.93,
    w: CONTENT_W,
    h: 0,
    line: { color: COLORS.border, width: 0.75 },
  });

  slide.addText('SOCA — Store Operations Compliance Audit', {
    x: CONTENT_X,
    y: FOOTER_Y,
    w: 6.5,
    h: 0.24,
    fontFace: 'Calibri',
    fontSize: 9,
    color: COLORS.textSoft,
    margin: 0,
  });

  slide.addText(`Slide ${pageNum}`, {
    x: 11.2,
    y: FOOTER_Y,
    w: 1.58,
    h: 0.24,
    align: 'right',
    fontFace: 'Calibri',
    fontSize: 9,
    color: COLORS.textSoft,
    margin: 0,
  });
}

interface BuiltRow {
  cells: PptxGenJS.TableCell[];
  height: number;
}

function paginateBuiltRows(
  rows: BuiltRow[],
  headerHeight: number,
  maxTableHeight: number
): BuiltRow[][] {
  if (rows.length === 0) return [];
  const pages: BuiltRow[][] = [];
  let current: BuiltRow[] = [];
  let usedH = headerHeight;

  for (const row of rows) {
    if (current.length > 0 && usedH + row.height > maxTableHeight) {
      pages.push(current);
      current = [row];
      usedH = headerHeight + row.height;
    } else {
      current.push(row);
      usedH += row.height;
    }
  }
  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

export interface BuildPptxOptions {
  detailMode?: PptxDetailMode;
  photoDataOverride?: Record<string, string>;
}

export async function buildExecutivePptx(
  audit: AuditRecord,
  settings: AppSettings,
  options: BuildPptxOptions = {}
): Promise<{ pptx: PptxGenJS; fileName: string; slideCount: number }> {
  const detailMode: PptxDetailMode = options.detailMode ?? 'findings';
  const includedSet = getIncludedSectionIdSet(audit);
  const includedSections = audit.sections.filter((s) => includedSet.has(s.id));
  const summary = calculateAuditScore(audit);
  const execSummary = generateExecutiveSummary(audit, summary);
  const capRows = extractCapRows(audit);
  const commAndFindings = resolveCommendationsAndFindings(audit, summary);

  // Resolve photo data URLs (accepting optional override for headless tests)
  let photoDataMap: Record<string, string> = { ...(options.photoDataOverride ?? {}) };
  if (!options.photoDataOverride) {
    const allPhotos: PhotoEvidenceMeta[] = [];
    for (const section of includedSections) {
      for (const item of section.items) {
        const photos = audit.responses[item.id]?.photos ?? [];
        allPhotos.push(...photos);
      }
    }
    const dbMap = await getPhotosMap(allPhotos.map((p) => p.id));
    photoDataMap = { ...dbMap };
    for (const photo of allPhotos) {
      if (!photoDataMap[photo.id] && photo.fallbackAssetUrl) {
        const fetched = await fetchAssetAsDataUrl(photo.fallbackAssetUrl);
        if (fetched) photoDataMap[photo.id] = fetched;
      }
    }
  }

  // Measure true pixel dimensions for every attached photo so slide placement never stretches images
  const photoDimMap: Record<string, ImageDimensions> = {};
  await Promise.all(
    Object.entries(photoDataMap).map(async ([photoId, dataUrl]) => {
      const dims = await measureImageDataUrl(dataUrl);
      if (dims) photoDimMap[photoId] = dims;
    })
  );

  const pptx = new PptxGenJS();
  // True PowerPoint Widescreen 16:9 (13.333" x 7.50") — note: LAYOUT_16x9 in pptxgenjs is 10" x 5.625"!
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = audit.auditorName || settings.auditorName || 'SOCA Auditor';
  pptx.company = settings.organizationName || 'Store Operations Compliance';
  pptx.title = `SOCA Audit Report — ${audit.branchName || 'Store Audit'}`;

  const branchTitle = audit.branchName.trim() || 'Retail Branch Audit';
  const branchLabel = audit.branchCode.trim()
    ? `${branchTitle} (${audit.branchCode.trim()})`
    : branchTitle;
  const statusColor = getStatusColor(summary.status);
  let slideCount = 0;

  // =========================================================================
  // SLIDE 1: EXECUTIVE COVER SLIDE (Widescreen 16:9 = 13.333" x 7.50")
  // =========================================================================
  slideCount += 1;
  const s1 = pptx.addSlide();
  s1.background = { color: COLORS.slateCanvas };

  s1.addShape('rect', {
    x: 0,
    y: 0,
    w: 4.35,
    h: SLIDE_H,
    fill: { color: COLORS.navy },
  });

  s1.addShape('rect', {
    x: 0.6,
    y: 1.48,
    w: 0.9,
    h: 0.06,
    fill: { color: '60A5FA' },
  });

  s1.addText('SOCA', {
    x: 0.6,
    y: 0.78,
    w: 3.15,
    h: 0.55,
    fontFace: 'Calibri',
    fontSize: 30,
    bold: true,
    color: COLORS.white,
    margin: 0,
  });

  s1.addText('Store Operations\nCompliance Audit', {
    x: 0.6,
    y: 1.75,
    w: 3.2,
    h: 0.95,
    fontFace: 'Calibri',
    fontSize: 20,
    color: 'E2E8F0',
    margin: 0,
  });

  const scopeBadgeText = summary.isPartialScope
    ? `Focused Audit Scope:\n${summary.selectedSectionCount} of ${summary.totalSectionCount} Sections (Re-weighted to 100%)`
    : `Full Audit Scope:\nAll ${summary.totalSectionCount} Compliance Sections (100%)`;

  s1.addText(scopeBadgeText, {
    x: 0.6,
    y: 3.05,
    w: 3.2,
    h: 0.75,
    fontFace: 'Calibri',
    fontSize: 11,
    color: 'CBD5E1',
    margin: 0,
  });

  s1.addText(
    `Deck Mode: ${detailMode === 'findings' ? 'Findings & Evidence Focus' : 'Complete Full Checklist'}`,
    {
      x: 0.6,
      y: 3.92,
      w: 3.2,
      h: 0.34,
      fontFace: 'Calibri',
      fontSize: 10,
      color: '93C5FD',
      margin: 0,
    }
  );

  s1.addText('Scoring Key: FC = 2 pts  |  PC = 1 pt  |  NC = 0 pts  |  N/A = Excluded', {
    x: 0.6,
    y: 5.75,
    w: 3.2,
    h: 0.45,
    fontFace: 'Calibri',
    fontSize: 9.5,
    color: '94A3B8',
    margin: 0,
  });

  s1.addText(truncateText(settings.organizationName || 'Store Operations Compliance', 42), {
    x: 0.6,
    y: 6.4,
    w: 3.2,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 11,
    bold: true,
    color: 'CBD5E1',
    margin: 0,
  });

  s1.addText(truncateText(settings.district || 'Field Operations Division', 42), {
    x: 0.6,
    y: 6.72,
    w: 3.2,
    h: 0.25,
    fontFace: 'Calibri',
    fontSize: 10,
    color: '94A3B8',
    margin: 0,
  });

  // Right Panel: Executive Title & Compliance Callout
  s1.addText('EXECUTIVE BRANCH AUDIT REPORT', {
    x: 4.95,
    y: 0.72,
    w: 7.82,
    h: 0.28,
    fontFace: 'Calibri',
    fontSize: 10.5,
    bold: true,
    color: COLORS.textSoft,
    charSpacing: 1.4,
    margin: 0,
  });

  const titleFontSize =
    branchTitle.length > 42 ? 21 : branchTitle.length > 28 ? 25 : 30;

  s1.addText(branchTitle, {
    x: 4.95,
    y: 1.06,
    w: 7.82,
    h: 0.88,
    fontFace: 'Calibri',
    fontSize: titleFontSize,
    bold: true,
    color: COLORS.navy,
    valign: 'middle',
    shrinkText: true,
    margin: 0,
  });

  if (audit.branchCode.trim()) {
    s1.addText(`Branch Code: ${audit.branchCode.trim()}`, {
      x: 4.95,
      y: 1.98,
      w: 7.82,
      h: 0.3,
      fontFace: 'Calibri',
      fontSize: 12.5,
      color: COLORS.textMuted,
      margin: 0,
    });
  }

  // Score Summary Card (y: 2.48 -> 4.38)
  s1.addShape('rect', {
    x: 4.95,
    y: 2.48,
    w: 7.82,
    h: 1.9,
    fill: { color: COLORS.white },
    line: { color: COLORS.border, width: 1 },
  });

  s1.addText('OVERALL WEIGHTED COMPLIANCE SCORE', {
    x: 5.25,
    y: 2.68,
    w: 4.5,
    h: 0.24,
    fontFace: 'Calibri',
    fontSize: 9.5,
    bold: true,
    color: COLORS.textSoft,
    margin: 0,
  });

  s1.addText(`${summary.totalWeightedScore.toFixed(1)}%`, {
    x: 5.25,
    y: 2.98,
    w: 3.4,
    h: 1.05,
    fontFace: 'Calibri',
    fontSize: 48,
    bold: true,
    color: COLORS.navy,
    margin: 0,
  });

  s1.addShape('rect', {
    x: 9.15,
    y: 2.92,
    w: 3.25,
    h: 0.54,
    fill: { color: statusColor },
  });
  s1.addText(summary.status.toUpperCase(), {
    x: 9.15,
    y: 2.94,
    w: 3.25,
    h: 0.5,
    align: 'center',
    valign: 'middle',
    fontFace: 'Calibri',
    fontSize: 13.5,
    bold: true,
    color: COLORS.white,
    margin: 0,
  });

  s1.addText(
    `${summary.checkedItems}/${summary.totalItems} checked  |  ${summary.passedItems} FC  |  ${summary.partialItems} PC  |  ${summary.failedItems} NC  |  ${summary.naItems} N/A`,
    {
      x: 8.85,
      y: 3.62,
      w: 3.8,
      h: 0.52,
      align: 'center',
      valign: 'middle',
      fontFace: 'Calibri',
      fontSize: 9.5,
      color: COLORS.textMuted,
      margin: 0,
    }
  );

  // Metadata 2x2 Grid (y: 4.68 -> 6.56)
  const metaItems = [
    { label: 'AUDIT DATE', value: audit.auditDate || 'Not Specified' },
    { label: 'AUDITOR', value: audit.auditorName || 'Not Specified' },
    { label: 'STORE MANAGER ON DUTY', value: audit.storeManager || 'Not Specified' },
    {
      label: 'VISUAL EVIDENCE',
      value: `${summary.totalPhotos} photo${summary.totalPhotos === 1 ? '' : 's'} attached`,
    },
  ];

  metaItems.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const mx = 4.95 + col * 4.0;
    const my = 4.68 + row * 0.98;
    s1.addShape('rect', {
      x: mx,
      y: my,
      w: 3.82,
      h: 0.84,
      fill: { color: COLORS.white },
      line: { color: COLORS.borderLight, width: 1 },
    });
    s1.addText(m.label, {
      x: mx + 0.18,
      y: my + 0.12,
      w: 3.46,
      h: 0.22,
      fontFace: 'Calibri',
      fontSize: 8.5,
      bold: true,
      color: COLORS.textSoft,
      margin: 0,
    });
    s1.addText(truncateText(m.value, 32), {
      x: mx + 0.18,
      y: my + 0.38,
      w: 3.46,
      h: 0.34,
      fontFace: 'Calibri',
      fontSize: 12.5,
      bold: true,
      color: COLORS.textDark,
      shrinkText: true,
      margin: 0,
    });
  });

  // =========================================================================
  // SLIDE 2: DEDICATED FULL-WIDTH 16:9 EXECUTIVE SCORECARD (12.23" wide)
  // =========================================================================
  const scColW = [5.43, 1.75, 1.55, 1.75, 1.75]; // Sum = 12.23"
  const scFontSize = summary.sectionSummaries.length > 10 ? 9.2 : 10.2;
  const scHeaderH = 0.35;
  const scRowMinH = summary.sectionSummaries.length > 10 ? 0.32 : 0.37;

  const scBuiltRows: BuiltRow[] = summary.sectionSummaries.map((sec, idx) => {
    const bg = idx % 2 === 0 ? COLORS.white : 'F1F5F9';
    const pctColor =
      sec.sectionPercent === null
        ? COLORS.textSoft
        : sec.sectionPercent >= 90
        ? COLORS.green
        : sec.sectionPercent >= 75
        ? COLORS.amber
        : COLORS.red;

    const weightText = summary.isPartialScope
      ? `${sec.baseWeight}% -> ${sec.effectiveWeight.toFixed(1)}%`
      : `${sec.baseWeight}%`;
    const rawText = `${sec.earnedPoints} / ${sec.applicableMaxPoints}`;
    const pctText =
      sec.sectionPercent !== null ? `${sec.sectionPercent.toFixed(1)}%` : 'N/A';
    const contribText = `${sec.weightedContribution.toFixed(1)}%`;

    const height = estimateTableRowHeightIn(
      [sec.title, weightText, rawText, pctText, contribText],
      scColW,
      scFontSize,
      6,
      scRowMinH
    );

    return {
      height,
      cells: [
        { text: sec.title, options: { color: COLORS.textDark, fill: { color: bg } } },
        { text: weightText, options: { align: 'right', color: COLORS.textMuted, fill: { color: bg } } },
        { text: rawText, options: { align: 'right', color: COLORS.textDark, fill: { color: bg } } },
        { text: pctText, options: { align: 'right', bold: true, color: pctColor, fill: { color: bg } } },
        { text: contribText, options: { align: 'right', bold: true, color: COLORS.navy, fill: { color: bg } } },
      ],
    };
  });

  // Reserve 0.44" for Total Row at bottom of last scorecard page
  const scPages = paginateBuiltRows(scBuiltRows, scHeaderH, CONTENT_MAX_Y - CONTENT_TOP_Y - 0.44);

  scPages.forEach((pageRows, pageIdx) => {
    slideCount += 1;
    const s2 = pptx.addSlide();
    s2.background = { color: COLORS.slateCanvas };
    const isLastScPage = pageIdx === scPages.length - 1;

    addSlideHeader(
      s2,
      scPages.length > 1
        ? `Executive Scorecard (${pageIdx + 1}/${scPages.length})`
        : 'Executive Scorecard',
      summary.isPartialScope
        ? `Focused Audit (${summary.selectedSectionCount}/${summary.totalSectionCount} sections) — Weights proportionally normalized to 100%`
        : 'Weighted compliance performance across all audited sections',
      branchLabel,
      slideCount
    );

    const headerCells: PptxGenJS.TableCell[] = [
      { text: 'Audit Section', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
      {
        text: summary.isPartialScope ? 'Base -> Eff. Wt' : 'Weight',
        options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } },
      },
      { text: 'Raw Score', options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } } },
      { text: 'Section %', options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } } },
      { text: 'Weighted', options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } } },
    ];

    const rows: PptxGenJS.TableRow[] = [headerCells, ...pageRows.map((r) => r.cells)];
    const rowH: number[] = [scHeaderH, ...pageRows.map((r) => r.height)];

    if (isLastScPage) {
      rows.push([
        {
          text: 'TOTAL WEIGHTED COMPLIANCE SCORE',
          options: { bold: true, color: COLORS.navy, fill: { color: 'E2E8F0' } },
        },
        {
          text: summary.isPartialScope
            ? `${summary.selectedBaseWeight}% -> 100%`
            : `${summary.selectedBaseWeight}%`,
          options: { bold: true, align: 'right', color: COLORS.navy, fill: { color: 'E2E8F0' } },
        },
        {
          text: `${summary.checkedItems}/${summary.totalItems} checked`,
          options: { bold: true, align: 'right', color: COLORS.textMuted, fill: { color: 'E2E8F0' } },
        },
        {
          text: summary.status,
          options: { bold: true, align: 'right', color: statusColor, fill: { color: 'E2E8F0' } },
        },
        {
          text: `${summary.totalWeightedScore.toFixed(1)}%`,
          options: { bold: true, align: 'right', color: COLORS.navy, fill: { color: 'E2E8F0' } },
        },
      ]);
      rowH.push(0.4);
    }

    s2.addTable(rows, {
      x: CONTENT_X,
      y: CONTENT_TOP_Y,
      w: CONTENT_W,
      colW: scColW,
      rowH,
      fontFace: 'Calibri',
      fontSize: scFontSize,
      border: { type: 'solid', pt: 0.5, color: COLORS.border },
      margin: [2, 5, 2, 5],
      valign: 'middle',
    });
  });

  // =========================================================================
  // SLIDE 3+: DEDICATED COMMENDATIONS SLIDE(S), FOLLOWED BY OBSERVATIONS SLIDE(S)
  // =========================================================================
  const cleanCommendations = commAndFindings.commendations
    .map((s) => s.trim())
    .filter(Boolean);
  const cleanObservations = commAndFindings.findings
    .map((s) => s.trim())
    .filter(Boolean);

  const narrativeCardY = CONTENT_TOP_Y;
  const narrativeCardH = CONTENT_MAX_Y - CONTENT_TOP_Y; // 5.70" (1.08 -> 6.78)
  const narrativeHeaderH = 0.48;
  const narrativeBodyH = narrativeCardH - narrativeHeaderH - 0.34; // 4.88" usable bullet area
  const narrativeFontSize = 12;
  const narrativeTextW = CONTENT_W - 0.6; // 11.63" wide full-width single column

  const paginateFullWidthBullets = (entries: string[]): string[][] => {
    const pages: string[][] = [];
    let current: string[] = [];
    let usedH = 0;

    for (const raw of entries) {
      const text = truncateText(raw, 320);
      // Account for 10pt paragraph spacing (~0.14") plus bullet indent safety margin
      const itemH = estimateTextHeightIn(text, narrativeTextW - 0.25, narrativeFontSize, 4) + 0.17;
      if (current.length > 0 && usedH + itemH > narrativeBodyH) {
        pages.push(current);
        current = [text];
        usedH = itemH;
      } else {
        current.push(text);
        usedH += itemH;
      }
    }
    if (current.length > 0) pages.push(current);
    return pages.length > 0 ? pages : [['—']];
  };

  const addFullWidthNarrativeSlides = (config: {
    slideTitle: string;
    subtitle: string;
    cardHeading: string;
    totalCount: number;
    entries: string[];
    emptyFallback: string;
    accent: string;
    tint: string;
    borderColor: string;
  }) => {
    const itemsToRender =
      config.entries.length > 0 ? config.entries : [config.emptyFallback];
    const pages = paginateFullWidthBullets(itemsToRender);
    const totalPages = pages.length;

    pages.forEach((pageEntries, pIdx) => {
      slideCount += 1;
      const slide = pptx.addSlide();
      slide.background = { color: COLORS.slateCanvas };

      addSlideHeader(
        slide,
        totalPages > 1
          ? `${config.slideTitle} (${pIdx + 1}/${totalPages})`
          : config.slideTitle,
        config.subtitle,
        branchLabel,
        slideCount
      );

      // Full-width white card
      slide.addShape('rect', {
        x: CONTENT_X,
        y: narrativeCardY,
        w: CONTENT_W,
        h: narrativeCardH,
        fill: { color: COLORS.white },
        line: { color: COLORS.border, width: 0.75 },
      });

      // Tinted card header strip
      slide.addShape('rect', {
        x: CONTENT_X,
        y: narrativeCardY,
        w: CONTENT_W,
        h: narrativeHeaderH,
        fill: { color: config.tint },
        line: { color: config.borderColor, width: 0.5 },
      });

      slide.addText(config.cardHeading, {
        x: CONTENT_X + 0.24,
        y: narrativeCardY + 0.08,
        w: 6.5,
        h: 0.32,
        fontFace: 'Calibri',
        fontSize: 12,
        bold: true,
        color: config.accent,
        valign: 'middle',
        margin: 0,
      });

      const countLabel =
        totalPages > 1
          ? `${config.totalCount} ${config.totalCount === 1 ? 'Item' : 'Items'} · Page ${pIdx + 1} of ${totalPages}`
          : `${config.totalCount} ${config.totalCount === 1 ? 'Item' : 'Items'}`;

      slide.addText(countLabel, {
        x: CONTENT_X + CONTENT_W - 3.24,
        y: narrativeCardY + 0.08,
        w: 3.0,
        h: 0.32,
        align: 'right',
        valign: 'middle',
        fontFace: 'Calibri',
        fontSize: 10,
        bold: true,
        color: COLORS.textMuted,
        margin: 0,
      });

      slide.addText(
        pageEntries.map((line) => ({
          text: line,
          options: { bullet: true, breakLine: true },
        })),
        {
          x: CONTENT_X + 0.3,
          y: narrativeCardY + narrativeHeaderH + 0.18,
          w: narrativeTextW,
          h: narrativeCardH - narrativeHeaderH - 0.32,
          fontFace: 'Calibri',
          fontSize: narrativeFontSize,
          color: config.entries.length > 0 ? COLORS.textDark : COLORS.textSoft,
          italic: config.entries.length === 0,
          valign: 'top',
          paraSpaceAfter: 10,
          shrinkText: true,
          margin: 0,
        }
      );
    });
  };

  // First: Commendations only
  addFullWidthNarrativeSlides({
    slideTitle: 'Commendations',
    subtitle: 'Recognized branch strengths and high-compliance practices observed on site',
    cardHeading: 'COMMENDATIONS',
    totalCount: cleanCommendations.length,
    entries: cleanCommendations,
    emptyFallback: 'No specific commendations recorded for this branch visit.',
    accent: COLORS.green,
    tint: COLORS.greenBg,
    borderColor: 'BBF7D0',
  });

  // Next: Observations only
  addFullWidthNarrativeSlides({
    slideTitle: 'Observations',
    subtitle: 'Compliance observations and priority operational gaps recorded during the branch audit',
    cardHeading: 'OBSERVATIONS',
    totalCount: cleanObservations.length,
    entries: cleanObservations,
    emptyFallback: 'Zero compliance observations recorded for this branch visit.',
    accent: COLORS.red,
    tint: COLORS.redBg,
    borderColor: 'FECACA',
  });

  // =========================================================================
  // SLIDE 4: DEDICATED EXECUTIVE SUMMARY & INSIGHTS (3 Spacious Columns)
  // =========================================================================
  slideCount += 1;
  const s3 = pptx.addSlide();
  s3.background = { color: COLORS.slateCanvas };
  addSlideHeader(
    s3,
    'Executive Summary & Operational Insights',
    'Rule-based compliance assessment highlighting branch strengths, gaps, and priorities',
    branchLabel,
    slideCount
  );

  // Top Overview Card (y: 1.08 -> 2.24)
  s3.addShape('rect', {
    x: CONTENT_X,
    y: CONTENT_TOP_Y,
    w: CONTENT_W,
    h: 1.16,
    fill: { color: COLORS.white },
    line: { color: COLORS.border, width: 0.75 },
  });

  s3.addText(truncateText(execSummary.headline, 92), {
    x: CONTENT_X + 0.22,
    y: CONTENT_TOP_Y + 0.14,
    w: CONTENT_W - 0.44,
    h: 0.32,
    fontFace: 'Calibri',
    fontSize: 15,
    bold: true,
    color: COLORS.navy,
    shrinkText: true,
    margin: 0,
  });

  s3.addText(truncateText(execSummary.overview, 340), {
    x: CONTENT_X + 0.22,
    y: CONTENT_TOP_Y + 0.48,
    w: CONTENT_W - 0.44,
    h: 0.58,
    fontFace: 'Calibri',
    fontSize: 10.2,
    color: COLORS.textMuted,
    valign: 'top',
    shrinkText: true,
    margin: 0,
  });

  // Three Spacious Insight Cards Below (y: 2.42 -> 6.78, h: 4.36)
  const insightCols = [
    {
      title: 'KEY STRENGTHS',
      accent: COLORS.green,
      tint: COLORS.greenBg,
      items: execSummary.strengths.slice(0, 4).map((t) => truncateText(t, 150)),
    },
    {
      title: 'CRITICAL GAPS (NC / PC)',
      accent: COLORS.red,
      tint: COLORS.redBg,
      items: execSummary.criticalGaps.slice(0, 4).map((t) => truncateText(t, 155)),
    },
    {
      title: 'RECOMMENDED NEXT STEPS',
      accent: COLORS.navy,
      tint: 'EFF6FF',
      items: execSummary.recommendations.slice(0, 4).map((t) => truncateText(t, 155)),
    },
  ];

  const cardW = 3.91;
  const cardGap = 0.25; // 3 * 3.91 + 2 * 0.25 = 12.23 exact
  const cardY = 2.42;
  const cardH = 4.36;

  insightCols.forEach((col, idx) => {
    const cx = CONTENT_X + idx * (cardW + cardGap);

    s3.addShape('rect', {
      x: cx,
      y: cardY,
      w: cardW,
      h: cardH,
      fill: { color: COLORS.white },
      line: { color: COLORS.border, width: 0.75 },
    });

    s3.addShape('rect', {
      x: cx,
      y: cardY,
      w: cardW,
      h: 0.44,
      fill: { color: col.tint },
      line: { color: COLORS.border, width: 0.5 },
    });

    s3.addText(col.title, {
      x: cx + 0.16,
      y: cardY + 0.08,
      w: cardW - 0.32,
      h: 0.28,
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: col.accent,
      valign: 'middle',
      margin: 0,
    });

    s3.addText(
      col.items.map((line) => ({
        text: line,
        options: { bullet: true, breakLine: true },
      })),
      {
        x: cx + 0.18,
        y: cardY + 0.58,
        w: cardW - 0.36,
        h: cardH - 0.74,
        fontFace: 'Calibri',
        fontSize: 9.8,
        color: COLORS.textDark,
        valign: 'top',
        paraSpaceAfter: 7,
        shrinkText: true,
        margin: 0,
      }
    );
  });

  // =========================================================================
  // SLIDE 4+: SECTION BREAKDOWN & VISUAL EVIDENCE (Height-Budget Paginated)
  // =========================================================================
  const cleanPassingSections: Array<{
    code: string;
    title: string;
    weightText: string;
    scoreText: string;
    pctText: string;
  }> = [];

  for (let sIdx = 0; sIdx < includedSections.length; sIdx += 1) {
    const section = includedSections[sIdx];
    const secSum = summary.sectionSummaries[sIdx];
    const secPctText =
      secSum.sectionPercent !== null ? `${secSum.sectionPercent.toFixed(1)}%` : 'N/A';
    const weightCaption = summary.isPartialScope
      ? `Base Wt: ${secSum.baseWeight}% -> Eff. Wt: ${secSum.effectiveWeight.toFixed(1)}%`
      : `Weight: ${secSum.baseWeight}%`;

    const secPhotos: Array<{
      itemLabel: string;
      photo: PhotoEvidenceMeta;
      dataUrl?: string;
      dims?: ImageDimensions;
      isPortrait: boolean;
    }> = [];
    for (const item of section.items) {
      const resp = audit.responses[item.id];
      for (const p of resp?.photos ?? []) {
        const dims = photoDimMap[p.id];
        secPhotos.push({
          itemLabel: `${item.code} ${item.title}`,
          photo: p,
          dataUrl: photoDataMap[p.id],
          dims,
          isPortrait: Boolean(dims && dims.height > dims.width * 1.02),
        });
      }
    }

    const itemsToDisplay =
      detailMode === 'full'
        ? section.items
        : section.items.filter((item) => {
            const resp = audit.responses[item.id];
            if (!resp) return false;
            const isSubPerfect =
              resp.isNA || (resp.score !== null && resp.score < item.maxPoints);
            const hasNote = Boolean(resp.notes?.trim());
            const hasPhoto = (resp.photos?.length ?? 0) > 0;
            return isSubPerfect || hasNote || hasPhoto;
          });

    if (detailMode === 'findings' && itemsToDisplay.length === 0 && secPhotos.length === 0) {
      cleanPassingSections.push({
        code: section.code,
        title: section.title,
        weightText: summary.isPartialScope
          ? `${secSum.baseWeight}% -> ${secSum.effectiveWeight.toFixed(1)}%`
          : `${secSum.baseWeight}%`,
        scoreText: `${secSum.earnedPoints} / ${secSum.applicableMaxPoints} (${secSum.passedCount} FC)`,
        pctText: secPctText,
      });
      continue;
    }

    const hasPhotos = secPhotos.length > 0;
    const colWPage1 = hasPhotos ? [0.78, 5.72, 1.05] : [0.92, 10.16, 1.15];
    const colWFull = [0.92, 10.16, 1.15];
    const itemFontSize = 8.6;
    const tblHeaderH = 0.34;
    const maxTableH = CONTENT_MAX_Y - CONTENT_TOP_Y; // 5.70"

    const buildRowForItem = (
      item: (typeof section.items)[number],
      idx: number,
      colW: number[]
    ): BuiltRow => {
      const resp = audit.responses[item.id];
      const isNA = Boolean(resp?.isNA);
      const score = resp?.score ?? null;
      const isFail = !isNA && score === 0;
      const isPartial = !isNA && score !== null && score > 0 && score < item.maxPoints;
      const isPass = !isNA && score !== null && score >= item.maxPoints;

      const rowBg = isFail
        ? COLORS.redBg
        : isPartial
        ? COLORS.amberBg
        : idx % 2 === 0
        ? COLORS.white
        : 'F8FAFC';

      const ratingColor = isFail
        ? COLORS.red
        : isPartial
        ? COLORS.amber
        : isPass
        ? COLORS.green
        : COLORS.textSoft;

      const ratingText = isNA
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

      const subStepSuffix =
        item.subSteps && item.subSteps.length > 0 && resp?.checkedSubSteps
          ? ` [${resp.checkedSubSteps.length}/${item.subSteps.length} steps observed]`
          : '';

      const rawNote = resp?.notes?.trim() ?? '';
      const safeNote = rawNote ? `\nFinding: ${truncateText(rawNote, 200)}` : '';
      const mainCellText = `${truncateText(item.title, 145)}${subStepSuffix}${safeNote}`;

      const height = estimateTableRowHeightIn(
        [item.code, mainCellText, ratingText],
        colW,
        itemFontSize,
        7,
        0.32
      );

      return {
        height,
        cells: [
          {
            text: item.code,
            options: { bold: true, color: COLORS.navy, fill: { color: rowBg } },
          },
          {
            text: mainCellText,
            options: {
              color: isFail ? '991B1B' : isPartial ? '92400E' : COLORS.textDark,
              fill: { color: rowBg },
            },
          },
          {
            text: ratingText,
            options: { bold: true, align: 'center', color: ratingColor, fill: { color: rowBg } },
          },
        ],
      };
    };

    const pages: Array<{ rows: BuiltRow[]; colW: number[]; withPhotos: boolean }> = [];
    const remainingItems = [...itemsToDisplay];

    const hiddenPassCount = section.items.length - itemsToDisplay.length;
    const summaryPassRow = (colW: number[]): BuiltRow | null => {
      if (detailMode !== 'findings' || hiddenPassCount <= 0) return null;
      const msg = `${hiddenPassCount} additional checkpoint${
        hiddenPassCount === 1 ? '' : 's'
      } in ${section.code} passed with Full Compliance (FC = 2/2 pts).`;
      return {
        height: estimateTableRowHeightIn(['PASS', msg, 'FC'], colW, itemFontSize, 7, 0.34),
        cells: [
          { text: 'PASS', options: { bold: true, color: COLORS.green, fill: { color: COLORS.greenBg } } },
          { text: msg, options: { italic: true, color: '166534', fill: { color: COLORS.greenBg } } },
          { text: `${hiddenPassCount} FC`, options: { bold: true, align: 'center', color: COLORS.green, fill: { color: COLORS.greenBg } } },
        ],
      };
    };

    let pageIdx = 0;
    while (remainingItems.length > 0 || (pageIdx === 0 && hasPhotos)) {
      const withPhotos = pageIdx === 0 && hasPhotos;
      const colW = withPhotos ? colWPage1 : colWFull;
      const pageRows: BuiltRow[] = [];
      let usedH = tblHeaderH;

      while (remainingItems.length > 0) {
        const nextItem = remainingItems[0];
        const built = buildRowForItem(nextItem, pageRows.length, colW);
        if (pageRows.length > 0 && usedH + built.height > maxTableH) {
          break;
        }
        pageRows.push(built);
        usedH += built.height;
        remainingItems.shift();
      }

      if (remainingItems.length === 0) {
        const passRow = summaryPassRow(colW);
        if (passRow) {
          if (usedH + passRow.height <= maxTableH) {
            pageRows.push(passRow);
          } else {
            pages.push({ rows: pageRows, colW, withPhotos });
            pages.push({ rows: [passRow], colW: colWFull, withPhotos: false });
            break;
          }
        }
      }

      pages.push({ rows: pageRows, colW, withPhotos });
      pageIdx += 1;
      if (remainingItems.length === 0) break;
    }

    const totalPagesForSection = pages.length;

    pages.forEach((page, pNum) => {
      slideCount += 1;
      const secSlide = pptx.addSlide();
      secSlide.background = { color: COLORS.slateCanvas };

      const pageSuffix =
        totalPagesForSection > 1 ? ` (${pNum + 1}/${totalPagesForSection})` : '';

      addSlideHeader(
        secSlide,
        `${section.title}${pageSuffix}`,
        `${weightCaption}  |  Score: ${secSum.earnedPoints}/${secSum.applicableMaxPoints} pts (${secPctText})  |  Weighted: ${secSum.weightedContribution.toFixed(1)}%`,
        branchLabel,
        slideCount
      );

      const tableW = page.colW.reduce((a, b) => a + b, 0);

      if (page.rows.length > 0) {
        const tblRows: PptxGenJS.TableRow[] = [
          [
            { text: 'Code', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
            { text: 'Checkpoint & Auditor Finding', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
            { text: 'Rating', options: { bold: true, align: 'center', color: COLORS.white, fill: { color: COLORS.navy } } },
          ],
          ...page.rows.map((r) => r.cells),
        ];

        const tblRowH: number[] = [tblHeaderH, ...page.rows.map((r) => r.height)];

        secSlide.addTable(tblRows, {
          x: CONTENT_X,
          y: CONTENT_TOP_Y,
          w: tableW,
          colW: page.colW,
          rowH: tblRowH,
          fontFace: 'Calibri',
          fontSize: itemFontSize,
          border: { type: 'solid', pt: 0.5, color: COLORS.border },
          margin: [2, 5, 2, 5],
          valign: 'middle',
        });
      }

      if (page.withPhotos) {
        const rightX = CONTENT_X + tableW + 0.25;
        const rightW = CONTENT_X + CONTENT_W - rightX; // ~4.43"
        const firstBatch = secPhotos.slice(0, 2);

        firstBatch.forEach((entry, photoIdx) => {
          const cardH = firstBatch.length === 1 ? 4.35 : 2.75;
          const py = CONTENT_TOP_Y + photoIdx * 2.91; // 1.08 + 2.91 + 2.75 = 6.74 <= 6.78
          const imgH = firstBatch.length === 1 ? 3.2 : 1.74;
          const pad = 0.14;

          secSlide.addShape('rect', {
            x: rightX,
            y: py,
            w: rightW,
            h: cardH,
            fill: { color: COLORS.white },
            line: { color: COLORS.border, width: 0.75 },
          });

          if (entry.dataUrl) {
            const rect = computeContainedImageRect(
              rightX + pad,
              py + pad,
              rightW - pad * 2,
              imgH,
              entry.dims ?? null
            );
            secSlide.addImage({
              data: entry.dataUrl,
              x: rect.x,
              y: rect.y,
              w: rect.w,
              h: rect.h,
            });
          } else {
            secSlide.addText('Photo stored locally', {
              x: rightX + pad,
              y: py + 0.5,
              w: rightW - pad * 2,
              h: 0.6,
              align: 'center',
              valign: 'middle',
              fontFace: 'Calibri',
              fontSize: 9.5,
              color: COLORS.textSoft,
            });
          }

          secSlide.addText(truncateText(entry.photo.caption.trim() || entry.itemLabel, 88), {
            x: rightX + pad,
            y: py + pad + imgH + 0.08,
            w: rightW - pad * 2,
            h: 0.44,
            fontFace: 'Calibri',
            fontSize: 8.5,
            bold: true,
            color: COLORS.textDark,
            valign: 'top',
            shrinkText: true,
            margin: 0,
          });

          if (entry.photo.oneDriveUrl) {
            secSlide.addText('Open Original in OneDrive', {
              x: rightX + pad,
              y: py + cardH - 0.28,
              w: rightW - pad * 2,
              h: 0.22,
              fontFace: 'Calibri',
              fontSize: 8.2,
              color: COLORS.blueLink,
              underline: { style: 'sng' },
              hyperlink: { url: entry.photo.oneDriveUrl },
              margin: 0,
            });
          } else {
            secSlide.addText(`Evidence: ${truncateText(entry.photo.fileName, 44)}`, {
              x: rightX + pad,
              y: py + cardH - 0.28,
              w: rightW - pad * 2,
              h: 0.22,
              fontFace: 'Calibri',
              fontSize: 8,
              color: COLORS.textSoft,
              margin: 0,
            });
          }
        });
      }
    });

    // Overflow photo gallery slides for 3+ photos in a section:
    // Automatically uses taller 2-up side-by-side cards for portrait phone photos,
    // and compact 2x2 grid cards (up to 4/slide) for landscape/square photos.
    const remainingPhotos = secPhotos.slice(2);
    let remIdx = 0;
    while (remIdx < remainingPhotos.length) {
      const nextTwo = remainingPhotos.slice(remIdx, remIdx + 2);
      const hasPortraitInNextTwo = nextTwo.some((entry) => entry.isPortrait);
      let photoChunk: typeof remainingPhotos;
      if (hasPortraitInNextTwo) {
        photoChunk = nextTwo;
      } else {
        photoChunk = [];
        for (let k = remIdx; k < Math.min(remainingPhotos.length, remIdx + 4); k += 1) {
          if (remainingPhotos[k].isPortrait) break;
          photoChunk.push(remainingPhotos[k]);
        }
      }
      const useTallSideBySide = hasPortraitInNextTwo || photoChunk.length <= 2;
      remIdx += photoChunk.length;

      slideCount += 1;
      const contSlide = pptx.addSlide();
      contSlide.background = { color: COLORS.slateCanvas };
      addSlideHeader(
        contSlide,
        `${section.title} — Visual Evidence`,
        'Additional photographic documentation attached during branch inspection',
        branchLabel,
        slideCount
      );

      if (useTallSideBySide) {
        // Taller 2-up side-by-side layout (each card spans full 5.70" height)
        const gw = 6.0;
        const gh = CONTENT_MAX_Y - CONTENT_TOP_Y; // 5.70" (1.08 -> 6.78)
        const pad = 0.16;
        const imgSlotH = 4.62;

        photoChunk.forEach((entry, idx) => {
          const gx = CONTENT_X + idx * 6.23; // 6.0 + 0.23 gap + 6.0 = 12.23 exact
          const gy = CONTENT_TOP_Y;

          contSlide.addShape('rect', {
            x: gx,
            y: gy,
            w: gw,
            h: gh,
            fill: { color: COLORS.white },
            line: { color: COLORS.border, width: 0.75 },
          });

          if (entry.dataUrl) {
            const rect = computeContainedImageRect(
              gx + pad,
              gy + pad,
              gw - pad * 2,
              imgSlotH,
              entry.dims ?? null
            );
            contSlide.addImage({
              data: entry.dataUrl,
              x: rect.x,
              y: rect.y,
              w: rect.w,
              h: rect.h,
            });
          } else {
            contSlide.addText('Photo stored locally', {
              x: gx + pad,
              y: gy + 1.9,
              w: gw - pad * 2,
              h: 0.6,
              align: 'center',
              valign: 'middle',
              fontFace: 'Calibri',
              fontSize: 10,
              color: COLORS.textSoft,
            });
          }

          contSlide.addText(truncateText(entry.photo.caption.trim() || entry.itemLabel, 115), {
            x: gx + pad,
            y: gy + pad + imgSlotH + 0.1,
            w: gw - pad * 2,
            h: 0.44,
            fontFace: 'Calibri',
            fontSize: 9,
            bold: true,
            color: COLORS.textDark,
            valign: 'top',
            shrinkText: true,
            margin: 0,
          });

          if (entry.photo.oneDriveUrl) {
            contSlide.addText('Open Original in OneDrive', {
              x: gx + pad,
              y: gy + gh - 0.3,
              w: gw - pad * 2,
              h: 0.22,
              fontFace: 'Calibri',
              fontSize: 8.2,
              color: COLORS.blueLink,
              underline: { style: 'sng' },
              hyperlink: { url: entry.photo.oneDriveUrl },
              margin: 0,
            });
          } else {
            contSlide.addText(`Evidence: ${truncateText(entry.photo.fileName, 54)}`, {
              x: gx + pad,
              y: gy + gh - 0.3,
              w: gw - pad * 2,
              h: 0.22,
              fontFace: 'Calibri',
              fontSize: 8,
              color: COLORS.textSoft,
              margin: 0,
            });
          }
        });
      } else {
        // Standard 2x2 grid for landscape / square photos (up to 4 per slide)
        const gw = 6.0;
        const gh = 2.75;
        const pad = 0.14;
        const imgSlotH = 1.74;

        photoChunk.forEach((entry, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          const gx = CONTENT_X + col * 6.23;
          const gy = CONTENT_TOP_Y + row * 2.91; // 1.08 + 2.91 + 2.75 = 6.74 <= 6.78

          contSlide.addShape('rect', {
            x: gx,
            y: gy,
            w: gw,
            h: gh,
            fill: { color: COLORS.white },
            line: { color: COLORS.border, width: 0.75 },
          });

          if (entry.dataUrl) {
            const rect = computeContainedImageRect(
              gx + pad,
              gy + pad,
              gw - pad * 2,
              imgSlotH,
              entry.dims ?? null
            );
            contSlide.addImage({
              data: entry.dataUrl,
              x: rect.x,
              y: rect.y,
              w: rect.w,
              h: rect.h,
            });
          } else {
            contSlide.addText('Photo stored locally', {
              x: gx + pad,
              y: gy + 0.6,
              w: gw - pad * 2,
              h: 0.6,
              align: 'center',
              valign: 'middle',
              fontFace: 'Calibri',
              fontSize: 9.5,
              color: COLORS.textSoft,
            });
          }

          contSlide.addText(truncateText(entry.photo.caption.trim() || entry.itemLabel, 100), {
            x: gx + pad,
            y: gy + pad + imgSlotH + 0.08,
            w: gw - pad * 2,
            h: 0.42,
            fontFace: 'Calibri',
            fontSize: 8.8,
            bold: true,
            color: COLORS.textDark,
            valign: 'top',
            shrinkText: true,
            margin: 0,
          });

          if (entry.photo.oneDriveUrl) {
            contSlide.addText('Open Original in OneDrive', {
              x: gx + pad,
              y: gy + gh - 0.28,
              w: gw - pad * 2,
              h: 0.22,
              fontFace: 'Calibri',
              fontSize: 8.2,
              color: COLORS.blueLink,
              underline: { style: 'sng' },
              hyperlink: { url: entry.photo.oneDriveUrl },
              margin: 0,
            });
          } else {
            contSlide.addText(`Evidence: ${truncateText(entry.photo.fileName, 54)}`, {
              x: gx + pad,
              y: gy + gh - 0.28,
              w: gw - pad * 2,
              h: 0.22,
              fontFace: 'Calibri',
              fontSize: 8,
              color: COLORS.textSoft,
              margin: 0,
            });
          }
        });
      }
    }
  }

  // Consolidated 100%-passing sections slide (Findings Only mode)
  if (cleanPassingSections.length > 0) {
    slideCount += 1;
    const passSlide = pptx.addSlide();
    passSlide.background = { color: COLORS.slateCanvas };
    addSlideHeader(
      passSlide,
      'Full Compliance (100% FC) Sections Summary',
      'Audited sections with zero No Compliance (NC) or Partial Compliance (PC) findings',
      branchLabel,
      slideCount
    );

    const passColW = [1.0, 5.83, 1.8, 2.2, 1.4]; // Sum = 12.23"
    const passHeaderH = 0.35;
    const passRows: PptxGenJS.TableRow[] = [
      [
        { text: 'Code', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
        { text: 'Compliant Section', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
        { text: 'Weight', options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } } },
        { text: 'Checkpoints Passed', options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } } },
        { text: 'Score', options: { bold: true, align: 'right', color: COLORS.white, fill: { color: COLORS.navy } } },
      ],
    ];
    const passRowH: number[] = [passHeaderH];

    cleanPassingSections.forEach((sec, idx) => {
      const bg = idx % 2 === 0 ? COLORS.white : COLORS.greenBg;
      passRows.push([
        { text: sec.code, options: { bold: true, color: COLORS.navy, fill: { color: bg } } },
        { text: sec.title, options: { color: COLORS.textDark, fill: { color: bg } } },
        { text: sec.weightText, options: { align: 'right', color: COLORS.textMuted, fill: { color: bg } } },
        { text: sec.scoreText, options: { align: 'right', color: '166534', fill: { color: bg } } },
        { text: sec.pctText, options: { bold: true, align: 'right', color: COLORS.green, fill: { color: bg } } },
      ]);
      passRowH.push(
        estimateTableRowHeightIn(
          [sec.code, sec.title, sec.weightText, sec.scoreText, sec.pctText],
          passColW,
          9.2,
          6,
          0.34
        )
      );
    });

    passSlide.addTable(passRows, {
      x: CONTENT_X,
      y: CONTENT_TOP_Y,
      w: CONTENT_W,
      colW: passColW,
      rowH: passRowH,
      fontFace: 'Calibri',
      fontSize: 9.2,
      border: { type: 'solid', pt: 0.5, color: COLORS.border },
      margin: [2, 5, 2, 5],
      valign: 'middle',
    });
  }

  // =========================================================================
  // FINAL SLIDE(S): CORRECTIVE ACTION PLAN (CAP) + PROTECTED SIGN-OFF BLOCK
  // =========================================================================
  const capColW = [1.28, 3.25, 4.2, 2.05, 1.45]; // Sum = 12.23"
  const capFontSize = 8.6;
  const capHeaderH = 0.35;
  const SIGN_BOX_Y = 5.6; // Sign-off box occupies y: 5.60 -> 6.78 (h: 1.18)
  const MAX_CAP_FULL_PAGE_H = CONTENT_MAX_Y - CONTENT_TOP_Y; // 5.70"
  const MAX_CAP_WITH_SIGNOFF_H = SIGN_BOX_Y - 0.16 - CONTENT_TOP_Y; // 4.36"

  const addSignOffBlock = (slide: PptxGenJS.Slide, yPos: number) => {
    slide.addShape('rect', {
      x: CONTENT_X,
      y: yPos,
      w: CONTENT_W,
      h: 1.18,
      fill: { color: COLORS.white },
      line: { color: COLORS.border, width: 0.75 },
    });

    slide.addText('ACKNOWLEDGEMENT & SIGN-OFF', {
      x: CONTENT_X + 0.2,
      y: yPos + 0.1,
      w: 5.0,
      h: 0.22,
      fontFace: 'Calibri',
      fontSize: 9.5,
      bold: true,
      color: COLORS.navy,
      margin: 0,
    });

    slide.addText(
      `Store Manager: ${truncateText(audit.storeManager || '______________________', 36)}`,
      {
        x: CONTENT_X + 0.2,
        y: yPos + 0.4,
        w: 5.4,
        h: 0.24,
        fontFace: 'Calibri',
        fontSize: 10,
        color: COLORS.textDark,
        margin: 0,
      }
    );
    slide.addShape('line', {
      x: CONTENT_X + 0.2,
      y: yPos + 0.9,
      w: 4.8,
      h: 0,
      line: { color: COLORS.textSoft, width: 0.75 },
    });
    slide.addText('Signature & Date', {
      x: CONTENT_X + 0.2,
      y: yPos + 0.93,
      w: 4.8,
      h: 0.2,
      fontFace: 'Calibri',
      fontSize: 8.5,
      color: COLORS.textSoft,
      margin: 0,
    });

    slide.addText(
      `Field Auditor: ${truncateText(audit.auditorName || '______________________', 36)}`,
      {
        x: 6.75,
        y: yPos + 0.4,
        w: 5.4,
        h: 0.24,
        fontFace: 'Calibri',
        fontSize: 10,
        color: COLORS.textDark,
        margin: 0,
      }
    );
    slide.addShape('line', {
      x: 6.75,
      y: yPos + 0.9,
      w: 4.8,
      h: 0,
      line: { color: COLORS.textSoft, width: 0.75 },
    });
    slide.addText(`Audit Date: ${audit.auditDate}`, {
      x: 6.75,
      y: yPos + 0.93,
      w: 4.8,
      h: 0.2,
      fontFace: 'Calibri',
      fontSize: 8.5,
      color: COLORS.textSoft,
      margin: 0,
    });
  };

  if (capRows.length === 0) {
    slideCount += 1;
    const capSlide = pptx.addSlide();
    capSlide.background = { color: COLORS.slateCanvas };
    addSlideHeader(
      capSlide,
      'Corrective Action Plan (CAP)',
      'Prioritized remediation tracker for all No Compliance (NC) and Partial Compliance (PC) checkpoints',
      branchLabel,
      slideCount
    );

    capSlide.addShape('rect', {
      x: CONTENT_X,
      y: 1.5,
      w: CONTENT_W,
      h: 2.2,
      fill: { color: COLORS.greenBg },
      line: { color: '86EFAC', width: 1 },
    });
    capSlide.addText('100% Compliance Achieved — Zero Corrective Actions Required', {
      x: 0.85,
      y: 2.1,
      w: 11.6,
      h: 0.5,
      align: 'center',
      fontFace: 'Calibri',
      fontSize: 18,
      bold: true,
      color: COLORS.green,
    });
    capSlide.addText(
      'All evaluated store checkpoints met Full Compliance (FC) standards on this visit.',
      {
        x: 0.85,
        y: 2.65,
        w: 11.6,
        h: 0.4,
        align: 'center',
        fontFace: 'Calibri',
        fontSize: 12,
        color: COLORS.textMuted,
      }
    );
    addSignOffBlock(capSlide, SIGN_BOX_Y);
  } else {
    const builtCapRows: BuiltRow[] = capRows.map((row, idx) => {
      const bg = idx % 2 === 0 ? COLORS.white : 'F1F5F9';
      const pColor =
        row.priority === 'High'
          ? COLORS.red
          : row.priority === 'Medium'
          ? COLORS.amber
          : COLORS.navyLight;

      const col1 = `${row.priority.toUpperCase()}\n${row.ratingLabel} (${row.earnedScore}/${row.maxPoints})`;
      const col2 = `${row.itemCode} · ${truncateText(row.itemTitle, 95)}`;
      const col3 = truncateText(row.findingNote, 165);
      const col4 = truncateText(row.owner, 38);
      const col5 = row.targetDate;

      const height = estimateTableRowHeightIn(
        [col1, col2, col3, col4, col5],
        capColW,
        capFontSize,
        7,
        0.4
      );

      return {
        height,
        cells: [
          {
            text: col1,
            options: { bold: true, align: 'center', color: pColor, fill: { color: bg } },
          },
          {
            text: col2,
            options: { bold: true, color: COLORS.textDark, fill: { color: bg } },
          },
          {
            text: col3,
            options: { color: COLORS.textMuted, fill: { color: bg } },
          },
          {
            text: col4,
            options: { color: COLORS.textDark, fill: { color: bg } },
          },
          {
            text: col5,
            options: { align: 'center', bold: true, color: COLORS.navy, fill: { color: bg } },
          },
        ],
      };
    });

    const capPages = paginateBuiltRows(builtCapRows, capHeaderH, MAX_CAP_FULL_PAGE_H);

    const lastPage = capPages[capPages.length - 1];
    const lastPageHeight =
      capHeaderH + lastPage.reduce((sum, r) => sum + r.height, 0);
    const needsDedicatedSignOffSlide = lastPageHeight > MAX_CAP_WITH_SIGNOFF_H;

    capPages.forEach((pageRows, pageIdx) => {
      slideCount += 1;
      const capSlide = pptx.addSlide();
      capSlide.background = { color: COLORS.slateCanvas };
      const isLastCapTablePage = pageIdx === capPages.length - 1;

      addSlideHeader(
        capSlide,
        capPages.length > 1
          ? `Corrective Action Plan (${pageIdx + 1}/${capPages.length})`
          : 'Corrective Action Plan (CAP)',
        'Prioritized remediation tracker for all No Compliance (NC) and Partial Compliance (PC) checkpoints',
        branchLabel,
        slideCount
      );

      const tblRows: PptxGenJS.TableRow[] = [
        [
          { text: 'Priority', options: { bold: true, align: 'center', color: COLORS.white, fill: { color: COLORS.navy } } },
          { text: 'Checkpoint', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
          { text: 'Finding & Required Action', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
          { text: 'Owner', options: { bold: true, color: COLORS.white, fill: { color: COLORS.navy } } },
          { text: 'Target Date', options: { bold: true, align: 'center', color: COLORS.white, fill: { color: COLORS.navy } } },
        ],
        ...pageRows.map((r) => r.cells),
      ];

      const tblRowH: number[] = [capHeaderH, ...pageRows.map((r) => r.height)];

      capSlide.addTable(tblRows, {
        x: CONTENT_X,
        y: CONTENT_TOP_Y,
        w: CONTENT_W,
        colW: capColW,
        rowH: tblRowH,
        fontFace: 'Calibri',
        fontSize: capFontSize,
        border: { type: 'solid', pt: 0.5, color: COLORS.border },
        margin: [2, 5, 2, 5],
        valign: 'middle',
      });

      if (isLastCapTablePage && !needsDedicatedSignOffSlide) {
        addSignOffBlock(capSlide, SIGN_BOX_Y);
      }
    });

    if (needsDedicatedSignOffSlide) {
      slideCount += 1;
      const signSlide = pptx.addSlide();
      signSlide.background = { color: COLORS.slateCanvas };
      addSlideHeader(
        signSlide,
        'Audit Acknowledgement & Sign-Off',
        'Formal branch manager and auditor verification of compliance results and CAP commitments',
        branchLabel,
        slideCount
      );

      signSlide.addShape('rect', {
        x: CONTENT_X,
        y: 1.4,
        w: CONTENT_W,
        h: 1.5,
        fill: { color: COLORS.white },
        line: { color: COLORS.border, width: 0.75 },
      });

      signSlide.addText('AUDIT COMPLETION SUMMARY', {
        x: CONTENT_X + 0.22,
        y: 1.55,
        w: CONTENT_W - 0.44,
        h: 0.24,
        fontFace: 'Calibri',
        fontSize: 9.5,
        bold: true,
        color: COLORS.navy,
        margin: 0,
      });

      signSlide.addText(
        `Branch: ${branchLabel}   |   Overall Score: ${summary.totalWeightedScore.toFixed(
          1
        )}% (${summary.status})\nTotal Open Corrective Actions: ${capRows.length} (${
          capRows.filter((r) => r.priority === 'High').length
        } High, ${capRows.filter((r) => r.priority === 'Medium').length} Medium, ${
          capRows.filter((r) => r.priority === 'Low').length
        } Low Priority)   |   Evidence Photos Attached: ${summary.totalPhotos}`,
        {
          x: CONTENT_X + 0.22,
          y: 1.9,
          w: CONTENT_W - 0.44,
          h: 0.85,
          fontFace: 'Calibri',
          fontSize: 10.5,
          color: COLORS.textDark,
          valign: 'top',
          margin: 0,
        }
      );

      addSignOffBlock(signSlide, 3.4);
    }
  }

  const safeCode = (audit.branchCode || audit.branchName || 'Store')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `SOCA_Audit_${safeCode}_${audit.auditDate || 'Report'}.pptx`;

  return { pptx, fileName, slideCount };
}

export async function generateExecutivePptx(
  audit: AuditRecord,
  settings: AppSettings,
  detailMode: PptxDetailMode = 'findings'
): Promise<string> {
  const { pptx, fileName } = await buildExecutivePptx(audit, settings, { detailMode });
  await pptx.writeFile({ fileName });
  return fileName;
}
