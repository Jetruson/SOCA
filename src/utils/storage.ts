import {
  createDefaultTemplate,
  DEFAULT_SETTINGS,
  OFFICIAL_TEMPLATE_ID,
} from '../data/defaultTemplate';
import { AppSettings, AuditRecord, AuditTemplate } from '../types/soca';

const KEYS = {
  template: 'soca_template_v1',
  audits: 'soca_audits_v1',
  activeAuditId: 'soca_active_audit_id_v1',
  settings: 'soca_settings_v1',
} as const;

function normalizeTemplate(raw: AuditTemplate): AuditTemplate {
  return {
    ...raw,
    sections: raw.sections.map((sec, sIdx) => ({
      ...sec,
      code: sec.code || `S${sIdx + 1}`,
      pillar: sec.pillar || 'General Compliance',
      items: sec.items.map((item, iIdx) => ({
        ...item,
        code: item.code || `${sec.code || `S${sIdx + 1}`}.${iIdx + 1}`,
      })),
    })),
  };
}

function normalizeAudit(raw: AuditRecord): AuditRecord {
  const sections = raw.sections.map((sec, sIdx) => ({
    ...sec,
    code: sec.code || `S${sIdx + 1}`,
    pillar: sec.pillar || 'General Compliance',
    items: sec.items.map((item, iIdx) => ({
      ...item,
      code: item.code || `${sec.code || `S${sIdx + 1}`}.${iIdx + 1}`,
    })),
  }));

  const validIds = new Set(sections.map((s) => s.id));
  const selected =
    Array.isArray(raw.selectedSectionIds) && raw.selectedSectionIds.length > 0
      ? raw.selectedSectionIds.filter((id) => validIds.has(id))
      : sections.map((s) => s.id);

  return {
    ...raw,
    sections,
    selectedSectionIds: selected.length > 0 ? selected : sections.map((s) => s.id),
  };
}

export function loadTemplate(): AuditTemplate {
  try {
    const raw = localStorage.getItem(KEYS.template);
    if (!raw) return createDefaultTemplate();
    const parsed = JSON.parse(raw) as AuditTemplate;
    if (!parsed || !Array.isArray(parsed.sections) || parsed.sections.length === 0) {
      return createDefaultTemplate();
    }
    // Automatically upgrade the old generic 4-section placeholder template to the official 13-section checklist
    if (parsed.id === 'tpl-retail-showroom-v1') {
      const upgraded = createDefaultTemplate();
      saveTemplate(upgraded);
      return upgraded;
    }
    return normalizeTemplate(parsed);
  } catch {
    return createDefaultTemplate();
  }
}

export function saveTemplate(template: AuditTemplate): void {
  try {
    localStorage.setItem(KEYS.template, JSON.stringify(template));
  } catch (err) {
    console.error('Failed to persist template to localStorage:', err);
  }
}

export function loadAudits(): AuditRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.audits);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AuditRecord[];
    if (!Array.isArray(parsed)) return [];
    // Drop untouched blank audits from the old 4-section placeholder so fresh users land right on the 13-section checklist
    const migrated = parsed
      .filter((a) => {
        const isLegacy4Sec =
          a.sections?.length === 4 &&
          a.sections[0]?.id === 'sec-storefront' &&
          Object.keys(a.responses || {}).length === 0;
        return !isLegacy4Sec;
      })
      .map(normalizeAudit);

    return migrated;
  } catch {
    return [];
  }
}

export function saveAudits(audits: AuditRecord[]): void {
  try {
    localStorage.setItem(KEYS.audits, JSON.stringify(audits));
  } catch (err) {
    console.error('Failed to persist audits to localStorage:', err);
  }
}

export function loadActiveAuditId(): string | null {
  try {
    return localStorage.getItem(KEYS.activeAuditId);
  } catch {
    return null;
  }
}

export function saveActiveAuditId(id: string): void {
  try {
    localStorage.setItem(KEYS.activeAuditId, id);
  } catch {
    // ignore storage quota edge
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  } catch (err) {
    console.error('Failed to persist settings to localStorage:', err);
  }
}

export { OFFICIAL_TEMPLATE_ID };
