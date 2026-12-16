export type NavView = 'audit' | 'dashboard' | 'templates' | 'settings';

export type PptxDetailMode = 'findings' | 'full';

export type ComplianceStatus =
  | 'Exemplary'
  | 'Compliant'
  | 'Action Required'
  | 'Not Started';

export type PhotoSyncStatus = 'local' | 'uploading' | 'synced' | 'error';

export type CapPriority = 'High' | 'Medium' | 'Low';

export interface TemplateItem {
  id: string;
  code: string; // e.g. I.A.1, IV.D.1
  title: string;
  criteria: string;
  maxPoints: number; // Default 2 (FC=2, PC=1, NC=0)
  subSteps?: string[]; // Optional checkable observation guide (e.g. 12 steps for IV.D.1)
}

export interface TemplateSection {
  id: string;
  code: string; // e.g. I.A, II.B, IV.E
  pillar: string; // e.g. I. Statutory Compliance
  title: string;
  description: string;
  weight: number; // Base template percentage 0..100
  items: TemplateItem[];
}

export interface AuditTemplate {
  id: string;
  name: string;
  updatedAt: string;
  sections: TemplateSection[];
}

export interface PhotoEvidenceMeta {
  id: string;
  fileName: string;
  caption: string;
  capturedAt: string;
  syncStatus: PhotoSyncStatus;
  oneDriveUrl?: string;
  oneDrivePath?: string;
  syncError?: string;
  /** Optional bundled asset URL fallback for sample audits */
  fallbackAssetUrl?: string;
}

export interface ItemResponse {
  score: number | null; // null = unchecked, 2=FC, 1=PC, 0=NC (or 0..maxPoints)
  isNA: boolean;
  notes: string;
  photos: PhotoEvidenceMeta[];
  checkedSubSteps?: number[]; // Indices of observed sub-steps (e.g. IV.D.1)
}

export interface CapOverride {
  priority?: CapPriority;
  targetDate?: string;
  owner?: string;
}

export interface AuditRecord {
  id: string;
  branchName: string;
  branchCode: string;
  auditDate: string; // YYYY-MM-DD
  auditorName: string;
  storeManager: string;
  status: 'in_progress' | 'completed';
  createdAt: string;
  updatedAt: string;
  sections: TemplateSection[]; // Snapshot of template at audit creation
  selectedSectionIds: string[]; // Sections included in this visit (subset or all)
  responses: Record<string, ItemResponse>; // keyed by itemId
  capOverrides: Record<string, CapOverride>; // keyed by itemId
  customCommendations?: string[]; // Undefined = auto-populated from audit results
  customFindings?: string[]; // Undefined = auto-populated from NC/PC findings
  submittedAt?: string; // ISO timestamp when submitted from phone to laptop
  submittedCode?: string; // 8-char QR drop code used for the latest submission
  authorUid?: string; // Firebase Auth UID of the auditor who saved this record to Firestore
  authorName?: string; // Display name of the auditor for shared team visibility
  cloudSavedAt?: string; // ISO timestamp of latest successful Firestore save
  isSample?: boolean;
}

export interface SectionScoreSummary {
  sectionId: string;
  code: string;
  pillar: string;
  title: string;
  isIncluded: boolean;
  baseWeight: number;
  effectiveWeight: number; // Re-weighted proportionally to 100% across included sections
  earnedPoints: number;
  applicableMaxPoints: number;
  totalMaxPoints: number;
  sectionPercent: number | null; // null if all items in section are N/A
  weightedContribution: number;
  checkedCount: number;
  totalItems: number;
  naCount: number;
  failedCount: number; // NC (0 pts)
  partialCount: number; // PC (1 pt / partial)
  passedCount: number; // FC (maxPoints)
  photoCount: number;
}

export interface AuditScoreSummary {
  totalWeightedScore: number; // 0..100
  totalWeightConfigured: number; // Sum of all template sections (normally 100)
  selectedBaseWeight: number; // Sum of base weights of included sections
  selectedSectionCount: number;
  totalSectionCount: number;
  isPartialScope: boolean; // True when auditing a subset of sections
  activeEffectiveWeight: number;
  status: ComplianceStatus;
  checkedItems: number;
  totalItems: number;
  naItems: number;
  passedItems: number; // FC
  partialItems: number; // PC
  failedItems: number; // NC
  totalPhotos: number;
  syncedPhotos: number;
  localPhotos: number;
  completionPercent: number;
  sectionSummaries: SectionScoreSummary[]; // Only included sections
  allSectionSummaries: SectionScoreSummary[]; // All sections (included + excluded)
}

export interface CapRow {
  itemId: string;
  itemCode: string;
  sectionId: string;
  sectionCode: string;
  sectionTitle: string;
  itemTitle: string;
  earnedScore: number;
  maxPoints: number;
  ratingLabel: 'NC' | 'PC';
  severity: 'fail' | 'partial';
  findingNote: string;
  priority: CapPriority;
  targetDate: string;
  owner: string;
  photoCount: number;
}

export interface ExecutiveSummaryReport {
  headline: string;
  overview: string;
  strengths: string[];
  criticalGaps: string[];
  recommendations: string[];
}

export interface AppSettings {
  auditorName: string;
  organizationName: string;
  district: string;
  oneDriveClientId: string;
  oneDriveTenantId: string;
  oneDriveFolderTemplate: string;
}

export interface OneDriveSession {
  accessToken: string;
  expiresAt: number; // epoch ms
  userDisplayName: string;
  userEmail: string;
}
