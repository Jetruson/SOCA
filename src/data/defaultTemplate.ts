import { AppSettings, AuditRecord, AuditTemplate, TemplateItem } from '../types/soca';

export const OFFICIAL_TEMPLATE_ID = 'tpl-soca-official-13sec-v2';

export const SAMPLE_IMAGE_PATHS = {
  storefront: '/src/assets/images/sample_storefront_facade_1795760839263.jpg',
  lighting: '/src/assets/images/sample_display_lighting_1795760837976.jpg',
  stockroom: '/src/assets/images/sample_stockroom_aisle_1795760841762.jpg',
  posSafety: '/src/assets/images/sample_pos_safety_1795760843776.jpg',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  auditorName: 'Elena Vance',
  organizationName: 'Store Operations Compliance',
  district: 'Metro Retail District',
  oneDriveClientId: '',
  oneDriveTenantId: 'common',
  oneDriveFolderTemplate: '/SOCA_Audits/{Branch_Name}_{Date}/',
};

function makeItems(
  sectionCode: string,
  entries: Array<string | { title: string; criteria?: string; subSteps?: string[] }>
): TemplateItem[] {
  const slug = sectionCode.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return entries.map((entry, idx) => {
    const num = idx + 1;
    const code = `${sectionCode}.${num}`;
    if (typeof entry === 'string') {
      return {
        id: `item-${slug}-${num}`,
        code,
        title: entry,
        criteria: '',
        maxPoints: 2,
      };
    }
    return {
      id: `item-${slug}-${num}`,
      code,
      title: entry.title,
      criteria: entry.criteria ?? '',
      maxPoints: 2,
      subSteps: entry.subSteps,
    };
  });
}

export const CUSTOMER_SERVICE_SUBSTEPS: string[] = [
  '1. Smile and greet the customer.',
  "2. Ask about the customer's needs (customer needs analysis).",
  '3. Do upselling (if possible) and suggest alternatives if items inquired are unavailable.',
  '4. Test the item in front of the customer.',
  '5. Finalize the customer order and lead the customer to the cashier area for the payment.',
  "6. The Cashier follows the ilaw atbp's invoicing requirements.",
  '7. Scan the item and state the billed amount.',
  '8. State the received payment and provide change.',
  '9. Match the invoice details against actual items purchased.',
  "10. Explain briefly ilaw atbp's return policy and warranty period to the Client.",
  '11. Asks the Client to sign on the receipt to acknowledge that the items received were complete and in good condition.',
  '12. Thank the customer for doing business with us and look forward to repeat business.',
];

export function createDefaultTemplate(): AuditTemplate {
  return {
    id: OFFICIAL_TEMPLATE_ID,
    name: 'SOCA Official 13-Section Branch Compliance Audit',
    updatedAt: new Date().toISOString(),
    sections: [
      {
        id: 'sec-i-a',
        code: 'I.A',
        pillar: 'I. Statutory Compliance',
        title: 'I.A STATUTORY COMPLIANCE SCORE',
        description: 'Primary business permits, BIR registrations, official receipts, and statutory journals.',
        weight: 20,
        items: makeItems('I.A', [
          'Original Mayors / Business Permit',
          'Original Mayors / Business Plates',
          'Original Sanitary / Health Permit',
          'Original of Bureau of Fire Certificate',
          'Original Signage Permit',
          'Original Barangay Sticker / Plate',
          'Cedula',
          'Photocopy of Barangay Permit / Certificate',
          'Comprehensive Liability Insurance (Photocopy)',
          'Ask for Receipt',
          'Original Certificate of Registration – BIR Form 2303',
          'POS Decal/Sticker (Blue)',
          'Permit to Use Sales Machine (PTU)',
          'Authority to Print (Photocopy)',
          'Sales/Service Invoice (Cash/Charge)',
          'Credit Memo',
          'Collection Receipt',
          'POS Book (Journal)',
          'Sales Invoice Book (Journal)',
        ]),
      },
      {
        id: 'sec-i-b',
        code: 'I.B',
        pillar: 'I. Statutory Compliance',
        title: 'I.B STATUTORY COMPLIANCE SCORE',
        description: 'Inspection certificates, lessor permits, environmental/zoning clearances, and passes.',
        weight: 10,
        items: makeItems('I.B', [
          'Certificate of Electrical Inspection',
          'Certificate of Annual Inspection',
          "Original Lessor's Occupancy Permit",
          "Lessor's Business Permit (Photocopy)",
          'Environmental Permit / Clearance to Operate',
          'Certificate of Zoning Compliance',
          'Health Certificate (ID) Permit',
          'Delivery Vehicle Pass',
        ]),
      },
      {
        id: 'sec-ii-a',
        code: 'II.A',
        pillar: 'II. Financial Integrity',
        title: 'II.A FINANCIAL INTEGRITY SCORE',
        description: 'Cash handling, change fund security, deposits, Z-reading controls, and void/return documentation.',
        weight: 15,
        items: makeItems('II.A', [
          'Change fund & cash sales are properly accounted for (complete, balance, and intact).',
          'The change fund and sales are secured in a cash drawer.',
          'Cash sales from the previous day are deposited separately from other cash collections.',
          'Cash count slip is verified and acknowledged by the Store Manager, Supervisor, or OIC.',
          'The coins and paper bills are organized in the provided tray compartment of the cash drawer.',
          "The manager's login is not being shared with the cashier.",
          'The time on the POS Z-reading matches the actual store closing time.',
          "All system-generated 'Void' and 'Return' transactions are physically attached to the end-of-day report and signed by the customer.",
        ]),
      },
      {
        id: 'sec-ii-b',
        code: 'II.B',
        pillar: 'II. Financial Integrity',
        title: 'II.B FINANCIAL INTEGRITY SCORE',
        description: 'Petty Cash Fund (PCF) custody, PCV filing, liquidation deadlines, replenishment, and spot audit.',
        weight: 5,
        items: makeItems('II.B', [
          'Petty Cash Fund (PCF) is secured in a cash box, separate from other funds.',
          'The Custodian is the only person allowed to access and control the PCF.',
          'Used and unused PCVs are secured and filed properly.',
          'All necessary fields in the used PCVs are completely filled-out.',
          'Petty Cash Monitoring File is updated.',
          'Petty Cash requests are liquidated within 24 hours.',
          'Petty Cash disbursements do not exceed Php 3,000.00.',
          'Replenishment is done every Friday or when it falls below 40%.',
          'Liquidations are adequately substantiated.',
          'Any disallowances are timely reported.',
          'There is proper turnover of PCF to the Temporary Custodian when the Permanent Custodian is absent or on rest day.',
          "There's no variance noted upon spot audit.",
        ]),
      },
      {
        id: 'sec-ii-c',
        code: 'II.C',
        pillar: 'II. Financial Integrity',
        title: 'II.C FINANCIAL INTEGRITY SCORE',
        description: 'BIR journals, daily settlement filing, DTRF GSheets accuracy, quota, and manual invoice encoding.',
        weight: 10,
        items: makeItems('II.C', [
          'BIR Sales Journal is daily updated.',
          'BIR POS Sales Book Journal is daily updated.',
          'Cash related documents are neatly filed and organized.',
          'End-of-day settlement documents are filed daily.',
          'The previous day cash sales were deposited and with complete documentation.',
          'Daily Transaction Report Form (DTRF) via GSheets is updated and accurate.',
          'Meeting quota on a monthly basis.',
          'All manual sales invoice receipts were encoded in the POS system, unless there is a report for POS downtime or power outage until closing.',
          'All Delivery Receipt (DR) transactions were reported in the DTRF.',
        ]),
      },
      {
        id: 'sec-iii-a',
        code: 'III.A',
        pillar: 'III. Safety, Security & Maintenance',
        title: 'III.A SAFETY, SECURITY, AND MAINTENANCE SCORE',
        description: 'Fire safety, emergency hotlines, CCTV uptime, electrical safety, DTI ICC compliance, and general cleanliness.',
        weight: 10,
        items: makeItems('III.A', [
          'Fire extinguishers are not expired and within the designated assigned area per floor plan.',
          'The emergency hotline list is visible and posted in the counter area.',
          'Fire Exit is properly identified with signage and free from any obstruction.',
          'There are no exposed wires on the floor.',
          'No smoking or vaping signs are visibly displayed.',
          'All CCTVs are working with clean lenses and unobstructed views; the recording system is active and capturing the required retention period.',
          'The main entrance and secondary door locks/hardware are in good working condition and secure.',
          'The branch is fresh-smelling with no foul odors; ventilation and cleanliness are maintained.',
          'All store premises and product units—across both display areas and stockrooms—are free of dust, cobwebs, and clutter.',
          'Ensure no "daisy-chaining" (the connection of two or more extension cords or power strip) is practiced.',
          'All "IA-7998 series" on the floor bear the ICC (Import Commodity Clearance) sticker, as required by the DTI.',
        ]),
      },
      {
        id: 'sec-iii-b',
        code: 'III.B',
        pillar: 'III. Safety, Security & Maintenance',
        title: 'III.B SAFETY, SECURITY, AND MAINTENANCE SCORE',
        description: 'Key/vault access control, roll-up doors, storefront upkeep, glass clarity, signage, and ACU maintenance.',
        weight: 5,
        items: makeItems('III.B', [
          'All store keys and spare keys are kept safe and secured by the Store Manager, Supervisor, or OIC.',
          'Access to the cash box and cash vault is restricted to authorized personnel only.',
          'The roll-up door is in good working condition.',
          'The selling area is free of empty boxes.',
          'All cleaning materials are stored in designated cabinets.',
          'Store frontage is clean and free from clutter.',
          'Glass panels are clear and free from watermarks.',
          '"Open/Close" signage is correctly positioned to reflect current store operation status.',
          'ACU is clean and in good working condition.',
        ]),
      },
      {
        id: 'sec-iii-c',
        code: 'III.C',
        pillar: 'III. Safety, Security & Maintenance',
        title: 'III.C SAFETY, SECURITY, AND MAINTENANCE SCORE',
        description: 'Stockroom stacking safety, sharp tool storage, ladder/equipment integrity, and restricted access.',
        weight: 5,
        items: makeItems('III.C', [
          'Stacks must be vertical and self-supporting, not exceeding shoulder level (approximately 5 feet).',
          'Sharp objects (cutters, scissors) are stored/hidden in one designated safe place when not in use.',
          'Ladders and other store equipment are in good working condition and safe for use.',
          'Access to the stockroom is restricted to authorized personnel only.',
        ]),
      },
      {
        id: 'sec-iv-a',
        code: 'IV.A',
        pillar: 'IV. Operations',
        title: 'IV.A OPERATIONS SCORE',
        description: 'Staff uniform, grooming standards, and product knowledge.',
        weight: 3,
        items: makeItems('IV.A', [
          'All personnel on duty are in proper grooming and complete uniform.',
          'Male Personnel: Clean-shaven (no beards, goatees, or mustaches).',
          'Female Personnel: Professional appearance with natural/moderate makeup.',
          'Sales personnel on duty are knowledgeable about product features, uses, and benefits.',
        ]),
      },
      {
        id: 'sec-iv-b',
        code: 'IV.B',
        pillar: 'IV. Operations',
        title: 'IV.B OPERATIONS SCORE',
        description: 'Brand signage lighting, display quality, pricing/barcodes, planograms, interactive units, and testing station.',
        weight: 3,
        items: makeItems('IV.B', [
          "Signage is within the brand's color standard, not faded and with no visible stains.",
          'Signage is well lighted and has no busted lights.',
          'All displays are with a price tag and barcodes.',
          'Displays are in good working condition at all times.',
          'Updated flyers are on display at all times in the counter area.',
          'Displayed price with marked down tags have appropriate marketing memo directives.',
          'Displays are with standard mandated planograms.',
          'Interactive is working & updated.',
          'The testing station (including tools and equipment) is functional and safe.',
        ]),
      },
      {
        id: 'sec-iv-c',
        code: 'IV.C',
        pillar: 'IV. Operations',
        title: 'IV.C OPERATIONS SCORE',
        description: 'Stockroom shelving clearance, stock cards, lighting, planogram, and segregated holding zones.',
        weight: 5,
        items: makeItems('IV.C', [
          'Inventory shelves and items are at least 1 inch off the wall.',
          'Inventory stock cards are updated.',
          'Empty boxes are knocked down and well organized.',
          'The storage area is well lighted and without busted light.',
          'Items must be organized based on an approved planogram.',
          'There is a designated area for damaged stocks within the stock room.',
          'There is a designated area for customer repair items.',
          'There is a designated area for newly received items, pending for checking before transfer to the stockroom.',
          'There is a designated area for sold items waiting for pickup or delivery.',
          'There is a designated area for items awaiting pull-out from the store.',
        ]),
      },
      {
        id: 'sec-iv-d',
        code: 'IV.D',
        pillar: 'IV. Operations',
        title: 'IV.D OPERATIONS SCORE',
        description: '12-step customer service procedure, return policy signage, payment terminals, QR standees, and bill guides.',
        weight: 5,
        items: makeItems('IV.D', [
          {
            title: 'Personnel adheres to standard customer service procedure',
            criteria: 'Observe all 12 steps below during customer interaction and assign an overall FC / PC / NC rating.',
            subSteps: CUSTOMER_SERVICE_SUBSTEPS,
          },
          'Return and exchange policy reminders should be displayed and visible to customers at all times.',
          'Card terminals are in good working condition.',
          'QR Payment Standees are displayed in the counter area.',
          'Acceptable old and new bills are displayed inside the counter area.',
        ]),
      },
      {
        id: 'sec-iv-e',
        code: 'IV.E',
        pillar: 'IV. Operations',
        title: 'IV.E OPERATIONS SCORE',
        description: 'Store administrative records, monitoring logs, booklets, and operational forms.',
        weight: 4,
        items: makeItems('IV.E', [
          'Checks on Hand Monitoring',
          'Accounts Receivable Monitoring',
          'Credit Memo',
          'STR & ST (Incoming & Outgoing)',
          'Deposit Transactions',
          'Sales Invoice Booklets',
          'Service Invoice Booklets',
          'Request for Payment Forms',
          'Budget Request Forms',
          'Inventory Adjustment Forms',
        ]),
      },
    ],
  };
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createBlankAudit(
  template: AuditTemplate,
  settings: AppSettings,
  overrides?: Partial<
    Pick<
      AuditRecord,
      'branchName' | 'branchCode' | 'storeManager' | 'auditDate' | 'auditorName' | 'selectedSectionIds'
    >
  >
): AuditRecord {
  const now = new Date().toISOString();
  const sectionsCopy = template.sections.map((section) => ({
    ...section,
    items: section.items.map((item) => ({
      ...item,
      subSteps: item.subSteps ? [...item.subSteps] : undefined,
    })),
  }));

  const defaultSelectedIds =
    overrides?.selectedSectionIds && overrides.selectedSectionIds.length > 0
      ? overrides.selectedSectionIds
      : sectionsCopy.map((s) => s.id);

  return {
    id: generateId('audit'),
    branchName: overrides?.branchName ?? '',
    branchCode: overrides?.branchCode ?? '',
    auditDate: overrides?.auditDate ?? getTodayIsoDate(),
    auditorName: overrides?.auditorName ?? settings.auditorName,
    storeManager: overrides?.storeManager ?? '',
    status: 'in_progress',
    createdAt: now,
    updatedAt: now,
    sections: sectionsCopy,
    selectedSectionIds: defaultSelectedIds,
    responses: {},
    capOverrides: {},
  };
}

export function buildSampleCompletedAudit(settings: AppSettings): {
  audit: AuditRecord;
  samplePhotos: Array<{ photoId: string; assetUrl: string }>;
} {
  const template = createDefaultTemplate();
  const auditDate = getTodayIsoDate();
  const now = new Date().toISOString();

  const photoStorefrontId = 'sample-photo-storefront-v2';
  const photoLightingId = 'sample-photo-lighting-v2';
  const photoStockroomId = 'sample-photo-stockroom-v2';
  const photoSafetyId = 'sample-photo-safety-v2';

  // Default all 118 checkpoints to Full Compliance (2 pts) first, then apply realistic findings & N/As
  const responses: AuditRecord['responses'] = {};
  for (const section of template.sections) {
    for (const item of section.items) {
      responses[item.id] = {
        score: item.maxPoints,
        isNA: false,
        notes: '',
        photos: [],
      };
    }
  }

  // Realistic findings, N/A exclusions, and photo evidence across the 13 sections:
  // I.A: 1 partial (I.A.5 Signage Permit renewal photocopy on display while waiting for original)
  responses['item-i-a-5'] = {
    score: 1,
    isNA: false,
    notes: 'Renewal official receipt and photocopy posted; original renewed Signage Permit pending municipal release.',
    photos: [],
  };

  // I.B: I.B.8 Delivery Vehicle Pass marked N/A (branch has no dedicated delivery van)
  responses['item-i-b-8'] = {
    score: null,
    isNA: true,
    notes: 'Mall-based showroom branch without an assigned branch delivery vehicle.',
    photos: [],
  };

  // II.A: II.A.8 partial (1 void slip missing customer signature)
  responses['item-ii-a-8'] = {
    score: 1,
    isNA: false,
    notes: '1 of 4 void transaction slips from yesterday attached to EOD report lacked customer signature.',
    photos: [],
  };

  // II.B: II.B.6 partial (1 PCV liquidated at 36 hours)
  responses['item-ii-b-6'] = {
    score: 1,
    isNA: false,
    notes: 'PCV #0418 for courier fee was liquidated after 36 hours instead of the 24-hour window.',
    photos: [],
  };

  // II.C: II.C.1 partial (yesterday entry posted morning of audit)
  responses['item-ii-c-1'] = {
    score: 1,
    isNA: false,
    notes: 'BIR Sales Journal updated up to two days prior; previous day entry still pending log entry at opening.',
    photos: [],
  };

  // III.A.1: NC (0 pts) — Fire extinguisher area partially obstructed by promo standee (with photo!)
  responses['item-iii-a-1'] = {
    score: 0,
    isNA: false,
    notes: 'CRITICAL: Promotional standee placed directly in front of the fire extinguisher beside Till 3, obstructing immediate access. Must be cleared immediately.',
    photos: [
      {
        id: photoSafetyId,
        fileName: 'STR-104_III-A-1_fire_extinguisher_obstruction.jpg',
        caption: 'Promotional sale standee encroaching on fire extinguisher clearance zone beside Till 3.',
        capturedAt: now,
        syncStatus: 'local',
        fallbackAssetUrl: SAMPLE_IMAGE_PATHS.posSafety,
      },
    ],
  };

  // III.B.6: FC (2 pts) — Clean storefront evidence photo
  responses['item-iii-b-6'] = {
    score: 2,
    isNA: false,
    notes: 'Storefront glass, entrance mat, and walkway spotless and completely free from clutter.',
    photos: [
      {
        id: photoStorefrontId,
        fileName: 'STR-104_III-B-6_storefront_frontage.jpg',
        caption: 'Clean glass panels, aligned entryway mat, and clutter-free storefront frontage.',
        capturedAt: now,
        syncStatus: 'local',
        fallbackAssetUrl: SAMPLE_IMAGE_PATHS.storefront,
      },
    ],
  };

  // III.C.1: PC (1 pt) — Stockroom cartons encroaching walkway (with photo!)
  responses['item-iii-c-1'] = {
    score: 1,
    isNA: false,
    notes: 'Main racks stacked cleanly below shoulder height, but two taped delivery cartons were left protruding across the yellow walkway safety boundary at Aisle 7.',
    photos: [
      {
        id: photoStockroomId,
        fileName: 'STR-104_III-C-1_stockroom_stacks.jpg',
        caption: 'Two delivery cartons staged over yellow safety walkway line near Aisle 7.',
        capturedAt: now,
        syncStatus: 'local',
        fallbackAssetUrl: SAMPLE_IMAGE_PATHS.stockroom,
      },
    ],
  };

  // IV.B.2: PC (1 pt) — Busted overhead display spotlights (with photo!)
  responses['item-iv-b-2'] = {
    score: 1,
    isNA: false,
    notes: 'Two overhead track spotlights on the right side of the main showroom table are busted, dimming featured display items.',
    photos: [
      {
        id: photoLightingId,
        fileName: 'STR-104_IV-B-2_display_lighting.jpg',
        caption: 'Two busted overhead track spotlights above the right side of the hero display table.',
        capturedAt: now,
        syncStatus: 'local',
        fallbackAssetUrl: SAMPLE_IMAGE_PATHS.lighting,
      },
    ],
  };

  // IV.B.8: N/A (Interactive unit not deployed in this store tier)
  responses['item-iv-b-8'] = {
    score: null,
    isNA: true,
    notes: 'Branch does not have an interactive digital kiosk installed.',
    photos: [],
  };

  // IV.D.1: PC (1 pt) with 10 of 12 Customer Service steps checked
  responses['item-iv-d-1'] = {
    score: 1,
    isNA: false,
    notes: 'Staff greeted warmly and tested items, but skipped upselling suggestions (Step 3) and brief warranty recap at checkout (Step 10).',
    photos: [],
    checkedSubSteps: [0, 1, 3, 4, 5, 6, 7, 8, 10, 11],
  };

  // IV.E.9: N/A (No active budget request forms this period)
  responses['item-iv-e-9'] = {
    score: null,
    isNA: true,
    notes: 'No branch budget requests filed in the current audit period.',
    photos: [],
  };

  const audit: AuditRecord = {
    id: 'audit-sample-flagship-104-v2',
    branchName: 'Downtown Flagship Showroom',
    branchCode: 'STR-104',
    auditDate,
    auditorName: settings.auditorName || 'Elena Vance',
    storeManager: 'Marcus Chen',
    status: 'completed',
    createdAt: now,
    updatedAt: now,
    isSample: true,
    sections: template.sections,
    selectedSectionIds: template.sections.map((s) => s.id),
    responses,
    capOverrides: {
      'item-iii-a-1': {
        priority: 'High',
        owner: 'Marcus Chen (Store Manager)',
      },
      'item-iv-b-2': {
        priority: 'Medium',
        owner: 'Facilities Maintenance',
      },
      'item-iii-c-1': {
        priority: 'Medium',
        owner: 'Stockroom Lead',
      },
      'item-iv-d-1': {
        priority: 'Medium',
        owner: 'Sales Supervisor',
      },
    },
  };

  return {
    audit,
    samplePhotos: [
      { photoId: photoStorefrontId, assetUrl: SAMPLE_IMAGE_PATHS.storefront },
      { photoId: photoLightingId, assetUrl: SAMPLE_IMAGE_PATHS.lighting },
      { photoId: photoStockroomId, assetUrl: SAMPLE_IMAGE_PATHS.stockroom },
      { photoId: photoSafetyId, assetUrl: SAMPLE_IMAGE_PATHS.posSafety },
    ],
  };
}
