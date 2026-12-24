import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { fileURLToPath } from 'node:url';
import type {
  ColorMode,
  FinishingOption,
  IdCardFilter,
  IdCardLayout,
  JobFile,
  JobStatus,
  PaperSize,
  PaperStock,
  PaymentChannel,
  PaymentMethod,
  PaymentStatus,
  PickupWindow,
  PrintJob,
  PrintOrientation,
  PrintSides,
  PrintTemplate,
  PriorityMode,
  PromoCode,
  PublicTrackedJob,
  ShopSettings,
} from './src/shared/types.ts';
import {
  calculatePrintPrice,
  evaluatePromoCode,
  parsePageRange,
  parsePageRangeSet,
} from './src/shared/pricing.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

interface StoreData {
  shop: ShopSettings;
  jobs: PrintJob[];
}

const DEFAULT_SHOP: ShopSettings = {
  shopName: 'KagazDrop Print Centre',
  tagline: 'Scan the QR, send PDFs or WhatsApp files, and collect at the counter — no USB or cable needed.',
  address: 'Shop 12, FC Road, Near Fergusson Gate, Pune',
  phone: '+91 98204 51234',
  hours: 'Mon–Sun · 8:30 AM – 9:30 PM',
  wifiNote: 'Shop Wi-Fi: KagazDrop-Guest',
  upiId: 'kagazdrop@okaxis',
  pickupInstructions: 'Show your token number at the Xerox counter once status reads Ready.',
  tokenPrefix: 'K',
  nextTokenNumber: 106,
  publicBaseUrlOverride: '',
  autoDeleteAfterPickup: true,
  pricing: {
    currency: '₹',
    bwPerPage: 2,
    colorPerPage: 10,
    duplexDiscountPct: 15,
    expressFee: 20,
    idCardSheetFee: 20,
    passportSheetFee: 60,
    sizeMultipliers: {
      A4: 1,
      Letter: 1,
      A3: 2,
    },
    stockSurcharges: {
      standard_80: 0,
      heavy_120: 3,
      glossy_photo: 25,
    },
    finishingFees: {
      none: 0,
      staple: 2,
      spiral: 35,
      laminate: 20,
    },
    estimatedMinutesPerJob: 3,
    promoCodes: [
      {
        code: 'STUDENT10',
        description: '10% off college assignments',
        discountPct: 10,
        minSheets: 1,
        active: true,
      },
      {
        code: 'BULK15',
        description: '15% off 10+ sheets & thesis',
        discountPct: 15,
        minSheets: 10,
        active: true,
      },
    ],
  },
};

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildSamplePdfBuffer(title: string, pages: string[][]): Buffer {
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const pageIds: number[] = [];

  pages.forEach((lines, index) => {
    const contentLines: string[] = [
      '0.11 0.30 0.85 RG',
      '1 w',
      '50 742 m 545 742 l S',
      'BT',
      `/F1 18 Tf`,
      '50 755 Td',
      `(${escapePdfText(title)}) Tj`,
      'ET',
      'BT',
      '/F2 10 Tf',
      '0.38 0.45 0.55 rg',
      '475 757 Td',
      `(Page ${index + 1} of ${pages.length}) Tj`,
      'ET',
      '0.06 0.09 0.16 rg',
    ];

    let y = 708;
    for (const line of lines) {
      contentLines.push('BT');
      contentLines.push(`/F2 11 Tf`);
      contentLines.push(`50 ${y} Td`);
      contentLines.push(`(${escapePdfText(line)}) Tj`);
      contentLines.push('ET');
      y -= 20;
    }

    contentLines.push('0.89 0.86 0.82 RG');
    contentLines.push('0.75 w');
    contentLines.push('50 64 m 545 64 l S');
    contentLines.push('BT /F2 9 Tf 0.44 0.41 0.36 rg 50 48 Td (KagazDrop Print Preview Document) Tj ET');

    const stream = contentLines.join('\n');
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`
    );

    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontBoldId} 0 R /F2 ${fontRegularId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

function buildSamplePosterSvg(): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1188" viewBox="0 0 840 1188">
  <rect width="840" height="1188" fill="#F8F6F1"/>
  <rect x="48" y="48" width="744" height="1092" fill="#FFFFFF" stroke="#CBC2B3" stroke-width="2"/>
  <rect x="48" y="48" width="744" height="290" fill="#0D4B4B"/>
  <text x="92" y="146" fill="#FDE68A" font-family="Helvetica, Arial, sans-serif" font-size="22" letter-spacing="3">ANNUAL CULTURAL FEST 2027</text>
  <text x="92" y="224" fill="#FFFFFF" font-family="Helvetica, Arial, sans-serif" font-size="60" font-weight="700">Rangtarang</text>
  <text x="92" y="286" fill="#E6F4F4" font-family="Helvetica, Arial, sans-serif" font-size="44" font-weight="600">Design &amp; Print Showcase</text>
  <text x="92" y="428" fill="#171512" font-family="Helvetica, Arial, sans-serif" font-size="28" font-weight="600">Saturday, February 14 · 5:30 PM</text>
  <text x="92" y="472" fill="#524C44" font-family="Helvetica, Arial, sans-serif" font-size="22">Main Auditorium, FC Road Campus, Pune</text>
  <line x1="92" y1="530" x2="748" y2="530" stroke="#E2DBD0" stroke-width="2"/>
  <text x="92" y="592" fill="#171512" font-family="Helvetica, Arial, sans-serif" font-size="22" font-weight="600">Featured Sessions</text>
  <text x="92" y="638" fill="#4E4840" font-family="Helvetica, Arial, sans-serif" font-size="21">Ananya Deshmukh — Woodblock Typography</text>
  <text x="92" y="676" fill="#4E4840" font-family="Helvetica, Arial, sans-serif" font-size="21">Raghav Kulkarni — Devanagari Poster Grids</text>
  <text x="92" y="714" fill="#4E4840" font-family="Helvetica, Arial, sans-serif" font-size="21">Meera Iyer — Risograph Zine Publishing</text>
  <rect x="92" y="790" width="656" height="230" fill="#E9F4F4"/>
  <text x="128" y="856" fill="#0D4B4B" font-family="Helvetica, Arial, sans-serif" font-size="24" font-weight="700">Print Proof Specifications</text>
  <text x="128" y="902" fill="#0F6E6E" font-family="Helvetica, Arial, sans-serif" font-size="20">Format: A3 Portrait · 297 x 420 mm</text>
  <text x="128" y="938" fill="#0F6E6E" font-family="Helvetica, Arial, sans-serif" font-size="20">Stock: Bond 100 gsm · Full Color</text>
  <text x="128" y="974" fill="#0F6E6E" font-family="Helvetica, Arial, sans-serif" font-size="20">Counter: KagazDrop Print Centre, Pune</text>
</svg>`;
  return Buffer.from(svg, 'utf8');
}

function createInitialStore(): StoreData {
  const now = Date.now();
  const seedDocs = [
    {
      fileName: 'seed-rent-agreement.pdf',
      mimeType: 'application/pdf',
      buffer: buildSamplePdfBuffer('Leave & License Draft', [
        [
          'Reference: MH-PUN-2026-8841',
          'Premises: Flat 402, Prabhat Road, Deccan Gymkhana, Pune',
          'Term: 11 Months (Jan 2027 - Nov 2027)',
          '',
          '1. Monthly License Fee & Deposit',
          'Monthly rent is Rs. 18,500 payable on or before the 5th day.',
          'Refundable security deposit: Rs. 45,000 paid via NEFT/UPI.',
          '',
          '2. Maintenance & Utilities',
          'Society maintenance is borne by the licensor. Electricity and',
          'broadband bills are settled directly by the licensee.',
        ],
        [
          '3. Notice Period',
          'Either party may terminate with one calendar month written notice.',
          '',
          '4. Signatures',
          'Licensor Signature: _________________________   Date: ____________',
          '',
          'Licensee Signature: _________________________   Date: ____________',
          '',
          'Print 2 single-sided copies on A4 copier paper.',
        ],
      ]),
    },
    {
      fileName: 'seed-bcom-notes.pdf',
      mimeType: 'application/pdf',
      buffer: buildSamplePdfBuffer('TY BCom — GST Input Tax Credit Notes', [
        [
          'Subject: Goods & Services Tax · Revision Packet',
          'Unit 03: Input Tax Credit (Section 16 - CGST Act)',
          '',
          'Core Conditions for Claiming ITC',
          '1. Registered taxable person holds a valid tax invoice.',
          '2. Goods or services have actually been received.',
          '3. Tax charged has been deposited to the Government.',
          '4. Monthly return under Section 39 has been furnished.',
        ],
        [
          'Blocked Credits (Section 17(5))',
          '- Motor vehicles for passenger transport (seating <= 13).',
          '- Food, beverages, club membership, and health insurance.',
          '- Goods lost, stolen, destroyed, or given as free samples.',
          '',
          'Time Limit to Avail ITC',
          '30th November following the end of the financial year or date',
          'of furnishing annual return, whichever is earlier.',
        ],
        [
          'Quick Practice Problems',
          '1. Compute eligible ITC for a trader with Rs. 4,50,000 taxable sales.',
          '2. Distinguish between exempt supply and zero-rated export supply.',
          '3. List documents accepted for claiming reverse charge credit.',
        ],
        [
          'Exam Revision Checklist',
          '- Memorize CGST, SGST, and IGST set-off hierarchy.',
          '- Review Rule 36(4) GSTR-2B matching requirement.',
          '- Practice 2 full-length numerical reconciliation questions.',
        ],
      ]),
    },
    {
      fileName: 'seed-fest-poster.svg',
      mimeType: 'image/svg+xml',
      buffer: buildSamplePosterSvg(),
    },
    {
      fileName: 'seed-resume-bond.pdf',
      mimeType: 'application/pdf',
      buffer: buildSamplePdfBuffer('Aarav Kulkarni — Software Engineer Resume', [
        [
          'Aarav Kulkarni · Pune, Maharashtra',
          'Phone: +91 98220 44192 · aarav.k@example.in',
          '',
          'Education',
          'B.E. Computer Engineering — Savitribai Phule Pune University (2026)',
          'CGPA: 8.94 / 10.0',
          '',
          'Experience',
          'Frontend Intern —Sahyadri Cloud Systems (May 2025 - Aug 2025)',
          '- Built responsive invoice and GST billing dashboards in React.',
          '- Reduced initial bundle size by 34% across mobile connections.',
        ],
        [
          'Projects',
          'Campus Bus Tracker: Live route ETA web app used by 900+ students.',
          'Marathi OCR Notes Tool: Converts handwritten lecture snapshots to PDF.',
          '',
          'Skills',
          'TypeScript, React, Node.js, PostgreSQL, Tailwind CSS, Git',
          '',
          'Print 3 copies on 100 gsm Bond paper for placement drive.',
        ],
      ]),
    },
    {
      fileName: 'seed-irctc-ticket.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        [
          'IRCTC ELECTRONIC RESERVATION SLIP',
          '---------------------------------',
          'PNR Number: 842-6193045',
          'Train: 12124 Deccan Queen Express',
          'Route: PUNE JN (PUNE) -> MUMBAI CSMT (CSMT)',
          'Date: Dec 26, 2026 · Dep 07:15 AM · Arr 10:25 AM',
          'Class: CC (AC Chair Car) · Coach C3 · Seat 42 (Window)',
          'Passenger: Karthik Nair (Confirmed)',
          'Fare Paid: Rs. 585.00 via UPI',
          '',
          'Carry one original photo ID (Aadhaar / PAN / DL) during travel.',
        ].join('\n'),
        'utf8'
      ),
    },
  ];

  for (const doc of seedDocs) {
    fs.writeFileSync(path.join(UPLOADS_DIR, doc.fileName), doc.buffer);
  }

  const makeJob = (
    overrides: Omit<PrintJob, 'pricing' | 'storedFileName' | 'fileSize' | 'mimeType'> & {
      seedIndex: number;
    }
  ): PrintJob => {
    const file = seedDocs[overrides.seedIndex];
    const pricing = calculatePrintPrice(overrides.specs, DEFAULT_SHOP.pricing);
    const { seedIndex: _unused, ...rest } = overrides;
    return {
      ...rest,
      storedFileName: file.fileName,
      mimeType: file.mimeType,
      fileSize: file.buffer.length,
      files: [
        {
          id: `file-${overrides.id}`,
          originalFileName: overrides.originalFileName,
          storedFileName: file.fileName,
          mimeType: file.mimeType,
          fileSize: file.buffer.length,
          pageCount: overrides.specs.totalSourcePages,
        },
      ],
      filePurgedAt: null,
      pricing,
    };
  };

  return {
    shop: DEFAULT_SHOP,
    jobs: [
      makeJob({
        seedIndex: 0,
        id: 'job-seed-101',
        token: 'K-101',
        customerName: 'Sneha Deshmukh',
        customerContact: '+91 98231 55410',
        notes: 'Please staple top-left corner for both copies.',
        originalFileName: 'Rent-Agreement-Draft.pdf',
        specs: {
          template: 'standard',
          colorMode: 'bw',
          colorPageRange: '',
          sides: 'single',
          paperSize: 'A4',
          paperStock: 'standard_80',
          orientation: 'portrait',
          finishing: 'staple',
          copies: 2,
          pageRange: 'All pages',
          totalSourcePages: 2,
          effectivePagesPerCopy: 2,
          priority: 'standard',
          pickupWindow: 'asap',
        },
        paymentMethod: 'counter',
        paymentChannel: 'cash',
        paymentRef: '',
        paymentStatus: 'paid',
        paidAt: new Date(now - 10 * 60000).toISOString(),
        status: 'ready',
        operatorNote: 'Kept in Ready Tray 1.',
        createdAt: new Date(now - 26 * 60000).toISOString(),
        updatedAt: new Date(now - 8 * 60000).toISOString(),
      }),
      makeJob({
        seedIndex: 1,
        id: 'job-seed-102',
        token: 'K-102',
        customerName: 'Rohan Iyer',
        customerContact: '+91 97640 88219',
        notes: 'Front & back with spiral binding and blue cover sheet.',
        originalFileName: 'TY-BCom-GST-Notes.pdf',
        specs: {
          template: 'standard',
          colorMode: 'mixed',
          colorPageRange: '1',
          sides: 'double',
          paperSize: 'A4',
          paperStock: 'standard_80',
          orientation: 'portrait',
          finishing: 'spiral',
          copies: 1,
          pageRange: 'All pages',
          totalSourcePages: 4,
          effectivePagesPerCopy: 4,
          priority: 'standard',
          pickupWindow: '30min',
        },
        paymentMethod: 'prepaid_ref',
        paymentChannel: 'upi',
        paymentRef: 'UPI/634918204112',
        paymentStatus: 'paid',
        paidAt: new Date(now - 12 * 60000).toISOString(),
        status: 'printing',
        operatorNote: 'Page 1 in colour, rest B&W duplex.',
        createdAt: new Date(now - 14 * 60000).toISOString(),
        updatedAt: new Date(now - 3 * 60000).toISOString(),
      }),
      makeJob({
        seedIndex: 2,
        id: 'job-seed-103',
        token: 'K-103',
        customerName: 'Ananya Joshi',
        customerContact: '+91 98812 73104',
        notes: 'Urgent sample posters for college fest stall.',
        originalFileName: 'Rangtarang-Poster-A3.svg',
        specs: {
          template: 'standard',
          colorMode: 'color',
          colorPageRange: '',
          sides: 'single',
          paperSize: 'A3',
          paperStock: 'heavy_120',
          orientation: 'portrait',
          finishing: 'none',
          copies: 3,
          pageRange: 'All pages',
          totalSourcePages: 1,
          effectivePagesPerCopy: 1,
          priority: 'express',
          pickupWindow: 'asap',
        },
        paymentMethod: 'counter',
        paymentRef: '',
        paymentStatus: 'unpaid',
        paidAt: null,
        status: 'pending',
        operatorNote: '',
        createdAt: new Date(now - 6 * 60000).toISOString(),
        updatedAt: new Date(now - 6 * 60000).toISOString(),
      }),
      makeJob({
        seedIndex: 3,
        id: 'job-seed-104',
        token: 'K-104',
        customerName: 'Aarav Kulkarni',
        customerContact: '+91 98220 44192',
        notes: 'Print on crisp 100 gsm bond paper for campus interview.',
        originalFileName: 'Aarav-Kulkarni-Resume.pdf',
        specs: {
          template: 'standard',
          colorMode: 'bw',
          colorPageRange: '',
          sides: 'single',
          paperSize: 'A4',
          paperStock: 'heavy_120',
          orientation: 'portrait',
          finishing: 'none',
          copies: 3,
          pageRange: 'All pages',
          totalSourcePages: 2,
          effectivePagesPerCopy: 2,
          priority: 'standard',
          pickupWindow: '1hour',
        },
        paymentMethod: 'counter',
        paymentRef: '',
        paymentStatus: 'unpaid',
        paidAt: null,
        status: 'pending',
        operatorNote: '',
        createdAt: new Date(now - 3 * 60000).toISOString(),
        updatedAt: new Date(now - 3 * 60000).toISOString(),
      }),
      makeJob({
        seedIndex: 4,
        id: 'job-seed-105',
        token: 'K-105',
        customerName: 'Karthik Nair',
        customerContact: '',
        notes: '',
        originalFileName: 'IRCTC-Deccan-Queen-Ticket.txt',
        specs: {
          template: 'standard',
          colorMode: 'bw',
          colorPageRange: '',
          sides: 'single',
          paperSize: 'A4',
          paperStock: 'standard_80',
          orientation: 'portrait',
          finishing: 'none',
          copies: 1,
          pageRange: 'All pages',
          totalSourcePages: 1,
          effectivePagesPerCopy: 1,
          priority: 'standard',
          pickupWindow: 'asap',
        },
        paymentMethod: 'counter',
        paymentChannel: 'upi',
        paymentRef: 'UPI/634918109921',
        paymentStatus: 'paid',
        paidAt: new Date(now - 42 * 60000).toISOString(),
        status: 'completed',
        operatorNote: 'Collected by customer.',
        createdAt: new Date(now - 58 * 60000).toISOString(),
        updatedAt: new Date(now - 39 * 60000).toISOString(),
      }),
    ],
  };
}

function migrateStore(data: StoreData): StoreData {
  // Automatically re-seed if upgrading unmodified legacy CopyDesk USD starter store
  if (data.shop?.shopName === 'CopyDesk Print Shop' && data.shop?.pricing?.currency === '$') {
    return createInitialStore();
  }

  const shop: ShopSettings = {
    ...DEFAULT_SHOP,
    ...data.shop,
    upiId: typeof data.shop?.upiId === 'string' ? data.shop.upiId : DEFAULT_SHOP.upiId,
    autoDeleteAfterPickup:
      typeof data.shop?.autoDeleteAfterPickup === 'boolean'
        ? data.shop.autoDeleteAfterPickup
        : DEFAULT_SHOP.autoDeleteAfterPickup,
    pricing: {
      ...DEFAULT_SHOP.pricing,
      ...data.shop?.pricing,
      expressFee: Number.isFinite(data.shop?.pricing?.expressFee)
        ? data.shop.pricing.expressFee
        : DEFAULT_SHOP.pricing.expressFee,
      idCardSheetFee: Number.isFinite(data.shop?.pricing?.idCardSheetFee)
        ? data.shop.pricing.idCardSheetFee
        : DEFAULT_SHOP.pricing.idCardSheetFee,
      passportSheetFee: Number.isFinite(data.shop?.pricing?.passportSheetFee)
        ? data.shop.pricing.passportSheetFee
        : DEFAULT_SHOP.pricing.passportSheetFee,
      promoCodes: Array.isArray(data.shop?.pricing?.promoCodes)
        ? data.shop.pricing.promoCodes
        : DEFAULT_SHOP.pricing.promoCodes,
    },
  };

  const jobs = (data.jobs ?? []).map((job) => {
    const fallbackFiles: JobFile[] = [
      {
        id: `file-${job.id}`,
        originalFileName: job.originalFileName,
        storedFileName: job.storedFileName,
        mimeType: job.mimeType,
        fileSize: job.fileSize,
        pageCount: job.specs?.totalSourcePages ?? 1,
        ...(job.filePurgedAt ? { purgedAt: job.filePurgedAt } : {}),
      },
    ];
    return {
      ...job,
      files: Array.isArray(job.files) && job.files.length > 0 ? job.files : fallbackFiles,
      filePurgedAt: job.filePurgedAt ?? null,
      paymentChannel:
        job.paymentChannel ??
        (job.paymentStatus === 'paid'
          ? job.paymentMethod === 'prepaid_ref'
            ? 'upi'
            : 'cash'
          : undefined),
      paidAt: job.paidAt ?? (job.paymentStatus === 'paid' ? job.updatedAt : null),
      specs: {
        ...job.specs,
        template: (['standard', 'id_card_a4', 'passport_8'].includes(job.specs?.template)
          ? job.specs.template
          : 'standard') as PrintTemplate,
        colorPageRange:
          typeof job.specs?.colorPageRange === 'string' ? job.specs.colorPageRange : '',
        priority: (job.specs?.priority === 'express' ? 'express' : 'standard') as PriorityMode,
        pickupWindow: (['asap', '30min', '1hour', 'later_today'].includes(job.specs?.pickupWindow)
          ? job.specs.pickupWindow
          : 'asap') as PickupWindow,
      },
      pricing: {
        ...job.pricing,
        expressFee: Number.isFinite(job.pricing?.expressFee) ? job.pricing.expressFee : 0,
        promoCode: typeof job.pricing?.promoCode === 'string' ? job.pricing.promoCode : '',
        promoDiscount: Number.isFinite(job.pricing?.promoDiscount) ? job.pricing.promoDiscount : 0,
      },
    };
  });

  return { shop, jobs };
}

function loadStore(): StoreData {
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    saveStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    if (!parsed.shop || !Array.isArray(parsed.jobs)) {
      throw new Error('Invalid store format');
    }
    return migrateStore(parsed);
  } catch {
    const initial = createInitialStore();
    saveStore(initial);
    return initial;
  }
}

function saveStore(data: StoreData): void {
  const tempPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, STORE_PATH);
}

let store: StoreData = loadStore();

// Server-Sent Events subscribers for real-time cross-device sync
const sseClients = new Set<Response>();

function broadcastEvent(eventName: string, payload: unknown): void {
  const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(message);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Keep SSE connections healthy
setInterval(() => {
  for (const res of sseClients) {
    try {
      res.write(': keepalive\n\n');
    } catch {
      sseClients.delete(res);
    }
  }
}, 25000).unref();

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.txt']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
  'text/plain',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Upload PDF, PNG, JPG, WebP, SVG, or TXT.'));
      return;
    }
    cb(null, true);
  },
});

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function toPublicTrackedJob(job: PrintJob): PublicTrackedJob {
  const activeQueue = store.jobs
    .filter((j) => j.status === 'pending' || j.status === 'printing')
    .sort((a, b) => {
      const aExp = a.specs.priority === 'express' ? 1 : 0;
      const bExp = b.specs.priority === 'express' ? 1 : 0;
      if (aExp !== bExp) return bExp - aExp;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

  const idx = activeQueue.findIndex((j) => j.id === job.id);
  const queuePosition = idx >= 0 ? idx + 1 : null;
  const estimatedMinutes =
    queuePosition !== null
      ? Math.max(
          1,
          job.specs.priority === 'express'
            ? Math.min(2, queuePosition) * Math.max(1, store.shop.pricing.estimatedMinutesPerJob - 1)
            : queuePosition * store.shop.pricing.estimatedMinutesPerJob
        )
      : job.status === 'ready'
        ? 0
        : null;

  return {
    token: job.token,
    customerName: job.customerName,
    originalFileName: job.originalFileName,
    mimeType: job.mimeType,
    fileSize: job.fileSize,
    fileCount: job.files?.length ?? 1,
    filePurgedAt: job.filePurgedAt ?? null,
    specs: job.specs,
    pricing: job.pricing,
    paymentMethod: job.paymentMethod,
    paymentStatus: job.paymentStatus,
    status: job.status,
    operatorNote: job.operatorNote,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    queuePosition,
    estimatedMinutes,
  };
}

function resolveUploadedFilePath(storedFileName: string): string | null {
  const baseName = path.basename(storedFileName);
  if (!baseName || baseName !== storedFileName) return null;
  const resolved = path.resolve(UPLOADS_DIR, baseName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

function safeUnlinkStoredFile(storedFileName: string): void {
  const filePath = resolveUploadedFilePath(storedFileName);
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup error
    }
  }
}

function purgeJobFiles(job: PrintJob): boolean {
  if (job.filePurgedAt) return false;
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  if (job.storedFileName) {
    safeUnlinkStoredFile(job.storedFileName);
    seen.add(job.storedFileName);
  }
  if (Array.isArray(job.files)) {
    for (const f of job.files) {
      if (f.storedFileName && !seen.has(f.storedFileName)) {
        safeUnlinkStoredFile(f.storedFileName);
        seen.add(f.storedFileName);
      }
      f.purgedAt = nowIso;
    }
  }
  job.filePurgedAt = nowIso;
  return true;
}

const VALID_COLOR_MODES = new Set<ColorMode>(['bw', 'color', 'mixed']);
const VALID_TEMPLATES = new Set<PrintTemplate>(['standard', 'id_card_a4', 'passport_8']);
const VALID_ID_LAYOUTS = new Set<IdCardLayout>(['side_by_side', 'stacked']);
const VALID_ID_FILTERS = new Set<IdCardFilter>(['color_scan', 'bw_scan', 'original']);
const VALID_SIDES = new Set<PrintSides>(['single', 'double']);
const VALID_SIZES = new Set<PaperSize>(['A4', 'Letter', 'A3']);
const VALID_STOCKS = new Set<PaperStock>(['standard_80', 'heavy_120', 'glossy_photo']);
const VALID_ORIENTATIONS = new Set<PrintOrientation>(['portrait', 'landscape']);
const VALID_FINISHING = new Set<FinishingOption>(['none', 'staple', 'spiral', 'laminate']);
const VALID_PRIORITIES = new Set<PriorityMode>(['standard', 'express']);
const VALID_PICKUP_WINDOWS = new Set<PickupWindow>(['asap', '30min', '1hour', 'later_today']);
const VALID_STATUSES = new Set<JobStatus>([
  'pending',
  'printing',
  'ready',
  'completed',
  'cancelled',
]);
const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['counter', 'prepaid_ref']);
const VALID_PAYMENT_CHANNELS = new Set<PaymentChannel>(['cash', 'upi', 'other']);
const VALID_PAYMENT_STATUSES = new Set<PaymentStatus>(['unpaid', 'paid']);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/config', (_req, res) => {
    const appUrl =
      store.shop.publicBaseUrlOverride.trim() ||
      (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' ? process.env.APP_URL : '');
    res.json({ appUrl });
  });

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  app.get('/api/shop', (_req, res) => {
    res.json(store.shop);
  });

  app.put('/api/shop', (req, res) => {
    const body = req.body as Partial<ShopSettings>;
    const current = store.shop;
    const p = body.pricing ?? current.pricing;

    let publicBaseUrlOverride = sanitizeText(
      body.publicBaseUrlOverride ?? current.publicBaseUrlOverride,
      300
    );
    if (publicBaseUrlOverride && !/^https?:\/\//i.test(publicBaseUrlOverride)) {
      res.status(400).json({ error: 'Public URL override must start with http:// or https://.' });
      return;
    }

    const sanitizedPromos: PromoCode[] = Array.isArray(p.promoCodes)
      ? p.promoCodes
          .slice(0, 20)
          .map((item) => ({
            code: sanitizeText(item.code, 20)
              .toUpperCase()
              .replace(/[^A-Z0-9_-]/g, ''),
            description: sanitizeText(item.description, 80),
            discountPct: clampNumber(item.discountPct, 10, 1, 80),
            minSheets: Math.floor(clampNumber(item.minSheets, 1, 1, 1000)),
            active: Boolean(item.active),
          }))
          .filter((item) => item.code.length >= 2)
      : current.pricing.promoCodes;

    const updated: ShopSettings = {
      shopName: sanitizeText(body.shopName ?? current.shopName, 80) || current.shopName,
      tagline: sanitizeText(body.tagline ?? current.tagline, 180),
      address: sanitizeText(body.address ?? current.address, 140),
      phone: sanitizeText(body.phone ?? current.phone, 40),
      hours: sanitizeText(body.hours ?? current.hours, 100),
      wifiNote: sanitizeText(body.wifiNote ?? current.wifiNote, 120),
      upiId: sanitizeText(body.upiId ?? current.upiId, 80),
      pickupInstructions: sanitizeText(body.pickupInstructions ?? current.pickupInstructions, 220),
      tokenPrefix:
        (sanitizeText(body.tokenPrefix ?? current.tokenPrefix, 4).replace(/[^A-Za-z0-9]/g, '') ||
          current.tokenPrefix
        ).toUpperCase(),
      nextTokenNumber: Math.floor(
        clampNumber(body.nextTokenNumber ?? current.nextTokenNumber, current.nextTokenNumber, 1, 999999)
      ),
      publicBaseUrlOverride,
      autoDeleteAfterPickup:
        typeof body.autoDeleteAfterPickup === 'boolean'
          ? body.autoDeleteAfterPickup
          : current.autoDeleteAfterPickup,
      pricing: {
        currency: sanitizeText(p.currency ?? current.pricing.currency, 4) || '₹',
        bwPerPage: clampNumber(p.bwPerPage, current.pricing.bwPerPage, 0.01, 50),
        colorPerPage: clampNumber(p.colorPerPage, current.pricing.colorPerPage, 0.01, 100),
        duplexDiscountPct: clampNumber(
          p.duplexDiscountPct,
          current.pricing.duplexDiscountPct,
          0,
          60
        ),
        expressFee: clampNumber(p.expressFee, current.pricing.expressFee, 0, 200),
        idCardSheetFee: clampNumber(
          p.idCardSheetFee,
          current.pricing.idCardSheetFee,
          0,
          500
        ),
        passportSheetFee: clampNumber(
          p.passportSheetFee,
          current.pricing.passportSheetFee,
          0,
          500
        ),
        sizeMultipliers: {
          A4: clampNumber(p.sizeMultipliers?.A4, current.pricing.sizeMultipliers.A4, 0.5, 10),
          Letter: clampNumber(
            p.sizeMultipliers?.Letter,
            current.pricing.sizeMultipliers.Letter,
            0.5,
            10
          ),
          A3: clampNumber(p.sizeMultipliers?.A3, current.pricing.sizeMultipliers.A3, 0.5, 10),
        },
        stockSurcharges: {
          standard_80: clampNumber(
            p.stockSurcharges?.standard_80,
            current.pricing.stockSurcharges.standard_80,
            0,
            25
          ),
          heavy_120: clampNumber(
            p.stockSurcharges?.heavy_120,
            current.pricing.stockSurcharges.heavy_120,
            0,
            25
          ),
          glossy_photo: clampNumber(
            p.stockSurcharges?.glossy_photo,
            current.pricing.stockSurcharges.glossy_photo,
            0,
            25
          ),
        },
        finishingFees: {
          none: 0,
          staple: clampNumber(p.finishingFees?.staple, current.pricing.finishingFees.staple, 0, 50),
          spiral: clampNumber(p.finishingFees?.spiral, current.pricing.finishingFees.spiral, 0, 100),
          laminate: clampNumber(
            p.finishingFees?.laminate,
            current.pricing.finishingFees.laminate,
            0,
            50
          ),
        },
        estimatedMinutesPerJob: Math.floor(
          clampNumber(
            p.estimatedMinutesPerJob,
            current.pricing.estimatedMinutesPerJob,
            1,
            60
          )
        ),
        promoCodes: sanitizedPromos,
      },
    };

    store.shop = updated;
    saveStore(store);
    broadcastEvent('shop:updated', updated);
    res.json(updated);
  });

  app.get('/api/jobs', (req, res) => {
    const statusFilter = sanitizeText(req.query.status, 20);
    const search = sanitizeText(req.query.q, 80).toLowerCase();

    let jobs = [...store.jobs].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    if (statusFilter && statusFilter !== 'all' && VALID_STATUSES.has(statusFilter as JobStatus)) {
      jobs = jobs.filter((job) => job.status === statusFilter);
    }

    if (search) {
      jobs = jobs.filter(
        (job) =>
          job.token.toLowerCase().includes(search) ||
          job.originalFileName.toLowerCase().includes(search) ||
          job.customerName.toLowerCase().includes(search) ||
          job.customerContact.toLowerCase().includes(search)
      );
    }

    res.json(jobs);
  });

  app.get('/api/jobs/track/:code', (req, res) => {
    const code = sanitizeText(req.params.code, 20).toUpperCase();
    const job = store.jobs.find((j) => j.token.toUpperCase() === code);
    if (!job) {
      res.status(404).json({ error: `No print order found for pickup token "${code}".` });
      return;
    }
    res.json(toPublicTrackedJob(job));
  });

  app.post('/api/jobs', (req, res) => {
    upload.fields([
      { name: 'files', maxCount: 10 },
      { name: 'file', maxCount: 1 },
    ])(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'File upload failed.';
        res.status(400).json({ error: message });
        return;
      }

      const uploadedMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      const rawUploadedFiles = [
        ...(uploadedMap.files ?? []),
        ...(uploadedMap.file ?? []),
      ];

      let parsedFilePageCounts: number[] = [];
      if (typeof req.body.filePageCounts === 'string' && req.body.filePageCounts.trim()) {
        try {
          const arr = JSON.parse(req.body.filePageCounts) as unknown;
          if (Array.isArray(arr)) {
            parsedFilePageCounts = arr.map((n) => Math.floor(clampNumber(n, 1, 1, 1000)));
          }
        } catch {
          // ignore malformed page counts array
        }
      }

      const quickText = typeof req.body.quickText === 'string' ? req.body.quickText.trim() : '';
      const jobFiles: JobFile[] = [];

      if (rawUploadedFiles.length > 0) {
        rawUploadedFiles.forEach((f, idx) => {
          jobFiles.push({
            id: `file-${crypto.randomUUID().slice(0, 8)}`,
            originalFileName: path.basename(f.originalname).slice(0, 140),
            storedFileName: f.filename,
            mimeType: f.mimetype || 'application/octet-stream',
            fileSize: f.size,
            pageCount: parsedFilePageCounts[idx] ?? 1,
          });
        });
      } else if (quickText) {
        if (quickText.length > 50000) {
          res.status(400).json({ error: 'Quick text note must be 50,000 characters or fewer.' });
          return;
        }
        const rawTitle = sanitizeText(req.body.quickTextTitle, 60) || 'Quick-Note';
        const safeBase = rawTitle.replace(/[^A-Za-z0-9._ -]/g, '').trim() || 'Quick-Note';
        const originalFileName = safeBase.toLowerCase().endsWith('.txt') ? safeBase : `${safeBase}.txt`;
        const storedFileName = `${crypto.randomUUID()}.txt`;
        const buffer = Buffer.from(quickText, 'utf8');
        fs.writeFileSync(path.join(UPLOADS_DIR, storedFileName), buffer);
        const autoTextPages = Math.max(1, Math.min(1000, Math.ceil(quickText.split(/\r?\n/).length / 48)));
        jobFiles.push({
          id: `file-${crypto.randomUUID().slice(0, 8)}`,
          originalFileName,
          storedFileName,
          mimeType: 'text/plain',
          fileSize: buffer.length,
          pageCount: autoTextPages,
        });
      } else {
        res.status(400).json({ error: 'Please attach a document/image or enter text to print.' });
        return;
      }

      const cleanupFiles = () => {
        for (const f of jobFiles) safeUnlinkStoredFile(f.storedFileName);
      };

      const template = VALID_TEMPLATES.has(req.body.template as PrintTemplate)
        ? (req.body.template as PrintTemplate)
        : 'standard';
      const colorMode = VALID_COLOR_MODES.has(req.body.colorMode as ColorMode)
        ? (req.body.colorMode as ColorMode)
        : 'bw';
      const sides = VALID_SIDES.has(req.body.sides as PrintSides)
        ? (req.body.sides as PrintSides)
        : 'single';
      const paperSize = VALID_SIZES.has(req.body.paperSize as PaperSize)
        ? (req.body.paperSize as PaperSize)
        : 'A4';
      const paperStock = VALID_STOCKS.has(req.body.paperStock as PaperStock)
        ? (req.body.paperStock as PaperStock)
        : template === 'passport_8'
          ? 'glossy_photo'
          : 'standard_80';
      const orientation = VALID_ORIENTATIONS.has(req.body.orientation as PrintOrientation)
        ? (req.body.orientation as PrintOrientation)
        : 'portrait';
      const finishing = VALID_FINISHING.has(req.body.finishing as FinishingOption)
        ? (req.body.finishing as FinishingOption)
        : 'none';
      const priority = VALID_PRIORITIES.has(req.body.priority as PriorityMode)
        ? (req.body.priority as PriorityMode)
        : 'standard';
      const pickupWindow = VALID_PICKUP_WINDOWS.has(req.body.pickupWindow as PickupWindow)
        ? (req.body.pickupWindow as PickupWindow)
        : 'asap';
      const paymentMethod = VALID_PAYMENT_METHODS.has(req.body.paymentMethod as PaymentMethod)
        ? (req.body.paymentMethod as PaymentMethod)
        : 'counter';

      const copies = Math.floor(clampNumber(req.body.copies, 1, 1, 200));
      const summedFilePages = jobFiles.reduce((acc, f) => acc + Math.max(1, f.pageCount), 0);
      const totalSourcePages =
        template === 'standard'
          ? Math.floor(clampNumber(req.body.totalSourcePages, summedFilePages, 1, 1000))
          : 1;
      const rawPageRange = template === 'standard' ? sanitizeText(req.body.pageRange, 60) : '';
      const parsedRange = parsePageRange(rawPageRange, totalSourcePages);

      if (parsedRange.error) {
        cleanupFiles();
        res.status(400).json({ error: parsedRange.error });
        return;
      }

      const rawColorPageRange =
        template === 'standard' && colorMode === 'mixed'
          ? sanitizeText(req.body.colorPageRange, 80)
          : '';
      if (template === 'standard' && colorMode === 'mixed' && rawColorPageRange) {
        const parsedColorRange = parsePageRangeSet(rawColorPageRange, totalSourcePages, true);
        if (parsedColorRange.error) {
          cleanupFiles();
          res.status(400).json({ error: `Colour pages: ${parsedColorRange.error}` });
          return;
        }
      }

      const rawPromo = sanitizeText(req.body.promoCode, 20);
      const sheetsPerCopy =
        template === 'standard'
          ? sides === 'double'
            ? Math.ceil(parsedRange.count / 2)
            : parsedRange.count
          : 1;
      const sheetsNeeded = sheetsPerCopy * copies;
      if (rawPromo) {
        const promoCheck = evaluatePromoCode(rawPromo, sheetsNeeded, store.shop.pricing.promoCodes);
        if (promoCheck.error) {
          cleanupFiles();
          res.status(400).json({ error: promoCheck.error });
          return;
        }
      }

      const idCardLayout =
        template === 'id_card_a4' && VALID_ID_LAYOUTS.has(req.body.idCardLayout as IdCardLayout)
          ? (req.body.idCardLayout as IdCardLayout)
          : template === 'id_card_a4'
            ? 'side_by_side'
            : undefined;
      const idCardFilter =
        template === 'id_card_a4' && VALID_ID_FILTERS.has(req.body.idCardFilter as IdCardFilter)
          ? (req.body.idCardFilter as IdCardFilter)
          : template === 'id_card_a4'
            ? 'color_scan'
            : undefined;

      const specs = {
        template,
        ...(idCardLayout ? { idCardLayout } : {}),
        ...(idCardFilter ? { idCardFilter } : {}),
        colorMode:
          template === 'id_card_a4' && idCardFilter === 'bw_scan'
            ? ('bw' as ColorMode)
            : template === 'standard'
              ? colorMode
              : ('color' as ColorMode),
        colorPageRange: rawColorPageRange,
        sides: template === 'standard' ? sides : 'single',
        paperSize: template === 'standard' ? paperSize : 'A4',
        paperStock,
        orientation,
        finishing,
        copies,
        pageRange: template === 'standard' ? parsedRange.normalized : 'All pages',
        totalSourcePages,
        effectivePagesPerCopy: template === 'standard' ? parsedRange.count : 1,
        priority,
        pickupWindow,
      };

      const pricing = calculatePrintPrice(specs, store.shop.pricing, rawPromo);
      const tokenNumber = store.shop.nextTokenNumber;
      const token = `${store.shop.tokenPrefix}-${tokenNumber}`;
      store.shop.nextTokenNumber = tokenNumber + 1;

      const paymentRef = sanitizeText(req.body.paymentRef, 60);
      const nowIso = new Date().toISOString();
      const primary = jobFiles[0];
      const totalSize = jobFiles.reduce((acc, f) => acc + f.fileSize, 0);

      const job: PrintJob = {
        id: `job-${crypto.randomUUID().slice(0, 8)}`,
        token,
        customerName: sanitizeText(req.body.customerName, 80) || 'Walk-in customer',
        customerContact: sanitizeText(req.body.customerContact, 80),
        notes: sanitizeText(req.body.notes, 300),
        originalFileName:
          jobFiles.length > 1
            ? `${primary.originalFileName} (+${jobFiles.length - 1} more)`
            : primary.originalFileName,
        storedFileName: primary.storedFileName,
        mimeType: primary.mimeType,
        fileSize: totalSize,
        files: jobFiles,
        filePurgedAt: null,
        specs,
        pricing,
        paymentMethod,
        paymentChannel: paymentMethod === 'prepaid_ref' ? 'upi' : undefined,
        paymentRef,
        paymentStatus: 'unpaid',
        paidAt: null,
        status: 'pending',
        operatorNote: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      store.jobs.unshift(job);
      saveStore(store);
      broadcastEvent('job:created', job);
      broadcastEvent('shop:updated', store.shop);
      res.status(201).json({
        job,
        tracked: toPublicTrackedJob(job),
      });
    });
  });

  app.post('/api/jobs/batch', (req, res) => {
    const body = req.body as {
      ids?: unknown;
      status?: JobStatus;
      paymentStatus?: PaymentStatus;
      paymentChannel?: PaymentChannel;
    };

    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      res.status(400).json({ error: 'Select at least one print job.' });
      return;
    }

    const idSet = new Set(
      body.ids.slice(0, 100).filter((id): id is string => typeof id === 'string')
    );
    if (body.status !== undefined && !VALID_STATUSES.has(body.status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }
    if (body.paymentStatus !== undefined && !VALID_PAYMENT_STATUSES.has(body.paymentStatus)) {
      res.status(400).json({ error: 'Invalid payment status value.' });
      return;
    }
    if (body.paymentChannel !== undefined && !VALID_PAYMENT_CHANNELS.has(body.paymentChannel)) {
      res.status(400).json({ error: 'Invalid payment channel value.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedJobs: PrintJob[] = [];

    for (const job of store.jobs) {
      if (!idSet.has(job.id)) continue;
      if (body.status !== undefined) {
        job.status = body.status;
        if (body.status === 'completed' && store.shop.autoDeleteAfterPickup) {
          purgeJobFiles(job);
        }
      }
      if (body.paymentChannel !== undefined) {
        job.paymentChannel = body.paymentChannel;
      }
      if (body.paymentStatus !== undefined) {
        job.paymentStatus = body.paymentStatus;
        if (body.paymentStatus === 'paid') {
          job.paidAt = job.paidAt ?? nowIso;
          if (!job.paymentChannel) {
            job.paymentChannel = job.paymentMethod === 'prepaid_ref' ? 'upi' : 'cash';
          }
        } else {
          job.paidAt = null;
        }
      }
      job.updatedAt = nowIso;
      updatedJobs.push(job);
    }

    if (updatedJobs.length > 0) {
      saveStore(store);
      for (const job of updatedJobs) {
        broadcastEvent('job:updated', job);
        broadcastEvent('job:tracked', toPublicTrackedJob(job));
      }
    }

    res.json({ updated: updatedJobs });
  });

  app.post('/api/jobs/:id/purge-files', (req, res) => {
    const job = store.jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Print job not found.' });
      return;
    }
    purgeJobFiles(job);
    job.updatedAt = new Date().toISOString();
    saveStore(store);
    broadcastEvent('job:updated', job);
    broadcastEvent('job:tracked', toPublicTrackedJob(job));
    res.json(job);
  });

  app.post('/api/jobs/:id/reprint', (req, res) => {
    const source = store.jobs.find((j) => j.id === req.params.id);
    if (!source) {
      res.status(404).json({ error: 'Original print job not found.' });
      return;
    }
    if (source.filePurgedAt) {
      res.status(410).json({ error: 'Files were deleted for customer privacy after pickup.' });
      return;
    }

    const sourceFiles: JobFile[] =
      Array.isArray(source.files) && source.files.length > 0
        ? source.files
        : [
            {
              id: `file-${source.id}`,
              originalFileName: source.originalFileName,
              storedFileName: source.storedFileName,
              mimeType: source.mimeType,
              fileSize: source.fileSize,
              pageCount: source.specs.totalSourcePages,
            },
          ];

    const copiedFiles: JobFile[] = [];
    for (const f of sourceFiles) {
      const sourcePath = resolveUploadedFilePath(f.storedFileName);
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        for (const c of copiedFiles) safeUnlinkStoredFile(c.storedFileName);
        res.status(404).json({ error: 'One or more original files are no longer on disk.' });
        return;
      }
      const ext = path.extname(f.storedFileName).toLowerCase();
      const newStoredFileName = `${crypto.randomUUID()}${ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin'}`;
      fs.copyFileSync(sourcePath, path.join(UPLOADS_DIR, newStoredFileName));
      copiedFiles.push({
        id: `file-${crypto.randomUUID().slice(0, 8)}`,
        originalFileName: f.originalFileName,
        storedFileName: newStoredFileName,
        mimeType: f.mimeType,
        fileSize: f.fileSize,
        pageCount: f.pageCount,
      });
    }

    const tokenNumber = store.shop.nextTokenNumber;
    const token = `${store.shop.tokenPrefix}-${tokenNumber}`;
    store.shop.nextTokenNumber = tokenNumber + 1;
    const nowIso = new Date().toISOString();

    const reprinted: PrintJob = {
      ...source,
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      token,
      storedFileName: copiedFiles[0].storedFileName,
      files: copiedFiles,
      filePurgedAt: null,
      pricing: calculatePrintPrice(source.specs, store.shop.pricing, source.pricing.promoCode),
      paymentStatus: 'unpaid',
      paymentChannel: undefined,
      paymentRef: '',
      paidAt: null,
      status: 'pending',
      operatorNote: `Reprint of ${source.token}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.jobs.unshift(reprinted);
    saveStore(store);
    broadcastEvent('job:created', reprinted);
    broadcastEvent('shop:updated', store.shop);
    res.status(201).json(reprinted);
  });

  app.patch('/api/jobs/:id', (req, res) => {
    const job = store.jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Print job not found.' });
      return;
    }

    const body = req.body as {
      status?: JobStatus;
      paymentStatus?: PaymentStatus;
      paymentChannel?: PaymentChannel;
      operatorNote?: string;
    };
    const nowIso = new Date().toISOString();

    if (body.status !== undefined) {
      if (!VALID_STATUSES.has(body.status)) {
        res.status(400).json({ error: 'Invalid status value.' });
        return;
      }
      job.status = body.status;
      if (body.status === 'completed' && store.shop.autoDeleteAfterPickup) {
        purgeJobFiles(job);
      }
    }

    if (body.paymentChannel !== undefined) {
      if (!VALID_PAYMENT_CHANNELS.has(body.paymentChannel)) {
        res.status(400).json({ error: 'Invalid payment channel value.' });
        return;
      }
      job.paymentChannel = body.paymentChannel;
    }

    if (body.paymentStatus !== undefined) {
      if (!VALID_PAYMENT_STATUSES.has(body.paymentStatus)) {
        res.status(400).json({ error: 'Invalid payment status value.' });
        return;
      }
      job.paymentStatus = body.paymentStatus;
      if (body.paymentStatus === 'paid') {
        job.paidAt = job.paidAt ?? nowIso;
        if (!job.paymentChannel) {
          job.paymentChannel = job.paymentMethod === 'prepaid_ref' ? 'upi' : 'cash';
        }
      } else {
        job.paidAt = null;
      }
    }

    if (body.operatorNote !== undefined) {
      job.operatorNote = sanitizeText(body.operatorNote, 240);
    }

    job.updatedAt = nowIso;
    saveStore(store);
    broadcastEvent('job:updated', job);
    broadcastEvent('job:tracked', toPublicTrackedJob(job));
    res.json(job);
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const index = store.jobs.findIndex((j) => j.id === req.params.id);
    if (index === -1) {
      res.status(404).json({ error: 'Print job not found.' });
      return;
    }

    const [removed] = store.jobs.splice(index, 1);
    safeUnlinkStoredFile(removed.storedFileName);
    if (Array.isArray(removed.files)) {
      for (const f of removed.files) {
        safeUnlinkStoredFile(f.storedFileName);
      }
    }

    saveStore(store);
    broadcastEvent('job:deleted', { id: removed.id, token: removed.token });
    res.json({ deleted: true, id: removed.id });
  });

  app.get('/api/files/:id', (req, res) => {
    const job = store.jobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (job.filePurgedAt) {
      res.status(410).json({ error: 'File was deleted for customer privacy after pickup.' });
      return;
    }

    const requestedFileId = sanitizeText(req.query.fileId, 80);
    const matchedFile =
      requestedFileId && Array.isArray(job.files)
        ? job.files.find((f) => f.id === requestedFileId)
        : Array.isArray(job.files) && job.files.length > 0
          ? job.files[0]
          : null;

    const targetStored = matchedFile?.storedFileName ?? job.storedFileName;
    const targetOriginal = matchedFile?.originalFileName ?? job.originalFileName;
    const targetMime = matchedFile?.mimeType ?? job.mimeType;

    const filePath = resolveUploadedFilePath(targetStored);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Stored file is unavailable on disk.' });
      return;
    }

    const isDownload = req.query.download === '1';
    const isSvg = targetMime === 'image/svg+xml' || targetStored.endsWith('.svg');
    const safeDisplayName = targetOriginal.replace(/[^A-Za-z0-9._ -]/g, '_');

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', targetMime || 'application/octet-stream');

    if (isSvg) {
      // Prevent active SVG script execution when opened directly
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${safeDisplayName}"`
      );
    } else if (isDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="${safeDisplayName}"`);
    } else {
      res.setHeader('Content-Disposition', `inline; filename="${safeDisplayName}"`);
    }

    res.sendFile(filePath);
  });

  const resolveBaseUrl = (req: Request): string => {
    const envUrl = (process.env.APP_URL ?? '').trim().replace(/\/$/, '');
    if (envUrl) return envUrl;
    const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'http';
    const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host');
    return host ? `${proto}://${host}` : `http://localhost:${PORT}`;
  };

  const escapeXml = (str: string): string =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const escapeHtmlAttr = (str: string): string =>
    str.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolveBaseUrl(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        `Sitemap: ${baseUrl}/sitemap.xml`,
        '',
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolveBaseUrl(req);
    const today = new Date().toISOString().slice(0, 10);
    const urls = [
      { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
      { loc: `${baseUrl}/?view=upload`, changefreq: 'weekly', priority: '0.9' },
      { loc: `${baseUrl}/?view=track`, changefreq: 'weekly', priority: '0.8' },
      { loc: `${baseUrl}/?view=qr`, changefreq: 'monthly', priority: '0.7' },
      { loc: `${baseUrl}/?view=pricing`, changefreq: 'monthly', priority: '0.6' },
    ];
    const body = urls
      .map(
        (u) =>
          `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
      )
      .join('\n');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
    );
  });

  // Error handler for unexpected Express errors
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    const rawHtml = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
    app.use(express.static(distDir, { index: false }));
    app.get(/^(?!\/api\/).*/, (req, res) => {
      if (!rawHtml) {
        res.sendFile(indexPath);
        return;
      }
      const baseUrl = resolveBaseUrl(req);
      const rawView = typeof req.query.view === 'string' ? req.query.view : '';
      const validView = ['upload', 'qr', 'track', 'pricing'].includes(rawView) ? rawView : '';
      const canonical = escapeHtmlAttr(validView ? `${baseUrl}/?view=${validView}` : `${baseUrl}/`);
      const ogImage = escapeHtmlAttr(`${baseUrl}/src/assets/images/kagazdrop_og_card_1798109118037.jpg`);
      const hasTrackCode = rawView === 'track' && typeof req.query.code === 'string' && req.query.code.trim().length > 0;

      let html = rawHtml
        .replace('</head>', `    <link rel="canonical" href="${canonical}" />\n  </head>`)
        .replace('<meta property="og:url" content="" />', `<meta property="og:url" content="${canonical}" />`)
        .replace(
          '<meta property="og:image" content="/src/assets/images/kagazdrop_og_card_1798109118037.jpg" />',
          `<meta property="og:image" content="${ogImage}" />`
        )
        .replace(
          '<meta name="twitter:image" content="/src/assets/images/kagazdrop_og_card_1798109118037.jpg" />',
          `<meta name="twitter:image" content="${ogImage}" />`
        );

      if (hasTrackCode) {
        html = html.replace(
          '<meta name="robots" content="index, follow, max-image-preview:large" />',
          '<meta name="robots" content="noindex, nofollow" />'
        );
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KagazDrop server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KagazDrop server:', err);
  process.exit(1);
});
