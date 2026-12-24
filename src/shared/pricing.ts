import type {
  FinishingOption,
  PaperSize,
  PaperStock,
  PriceBreakdown,
  PricingRules,
  PrintJob,
  PrintSpecs,
  PrintTemplate,
  PriorityMode,
  PromoCode,
  ShopSettings,
} from './types.ts';

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Parses a human page range string such as "1-3, 5, 8-10" into a sorted page list.
 * Empty or "all" selects every page unless allowEmptyAsNone is true.
 */
export function parsePageRangeSet(
  rawRange: string,
  totalPages: number,
  allowEmptyAsNone = false
): { pages: number[]; count: number; normalized: string; error: string | null } {
  const safeTotal = Math.max(1, Math.min(1000, Math.floor(totalPages || 1)));
  const trimmed = rawRange.trim().toLowerCase();

  if (!trimmed) {
    if (allowEmptyAsNone) {
      return { pages: [], count: 0, normalized: '', error: null };
    }
    const allPages = Array.from({ length: safeTotal }, (_, i) => i + 1);
    return { pages: allPages, count: safeTotal, normalized: 'All pages', error: null };
  }

  if (trimmed === 'all') {
    const allPages = Array.from({ length: safeTotal }, (_, i) => i + 1);
    return { pages: allPages, count: safeTotal, normalized: 'All pages', error: null };
  }

  const selected = new Set<number>();
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);

  if (parts.length === 0) {
    if (allowEmptyAsNone) {
      return { pages: [], count: 0, normalized: '', error: null };
    }
    const allPages = Array.from({ length: safeTotal }, (_, i) => i + 1);
    return { pages: allPages, count: safeTotal, normalized: 'All pages', error: null };
  }

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < 1 || start > end || end > safeTotal) {
        return {
          pages: [],
          count: allowEmptyAsNone ? 0 : safeTotal,
          normalized: rawRange.trim(),
          error: `Range "${part}" must be between 1 and ${safeTotal}.`,
        };
      }
      for (let i = start; i <= end; i += 1) {
        selected.add(i);
      }
      continue;
    }

    const singleMatch = part.match(/^(\d+)$/);
    if (singleMatch) {
      const page = Number(singleMatch[1]);
      if (page < 1 || page > safeTotal) {
        return {
          pages: [],
          count: allowEmptyAsNone ? 0 : safeTotal,
          normalized: rawRange.trim(),
          error: `Page ${page} is outside 1–${safeTotal}.`,
        };
      }
      selected.add(page);
      continue;
    }

    return {
      pages: [],
      count: allowEmptyAsNone ? 0 : safeTotal,
      normalized: rawRange.trim(),
      error: `Invalid format "${part}". Use e.g. 1-3, 5.`,
    };
  }

  if (selected.size === 0) {
    return {
      pages: [],
      count: allowEmptyAsNone ? 0 : safeTotal,
      normalized: allowEmptyAsNone ? '' : 'All pages',
      error: allowEmptyAsNone ? null : 'No valid pages selected.',
    };
  }

  const pages = Array.from(selected).sort((a, b) => a - b);
  return {
    pages,
    count: pages.length,
    normalized: rawRange.trim(),
    error: null,
  };
}

/**
 * Parses a human page range string such as "1-3, 5, 8-10" against totalPages.
 * Empty or "all" selects every page. Returns a validated count and normalized label.
 */
export function parsePageRange(
  rawRange: string,
  totalPages: number
): { count: number; normalized: string; error: string | null } {
  const res = parsePageRangeSet(rawRange, totalPages, false);
  return { count: res.count, normalized: res.normalized, error: res.error };
}

export function evaluatePromoCode(
  rawCode: string | undefined,
  sheetsNeeded: number,
  promoCodes: PromoCode[] | undefined
): { promo: PromoCode | null; error: string | null } {
  const cleaned = (rawCode ?? '').trim().toUpperCase();
  if (!cleaned) return { promo: null, error: null };

  const match = (promoCodes ?? []).find(
    (p) => p.code.toUpperCase() === cleaned && p.active
  );
  if (!match) {
    return { promo: null, error: `Promo code "${cleaned}" is invalid or inactive.` };
  }
  if (sheetsNeeded < match.minSheets) {
    return {
      promo: null,
      error: `Code "${match.code}" requires at least ${match.minSheets} sheets.`,
    };
  }
  return { promo: match, error: null };
}

export function calculatePrintPrice(
  specs: Pick<
    PrintSpecs,
    | 'colorMode'
    | 'sides'
    | 'paperSize'
    | 'paperStock'
    | 'finishing'
    | 'copies'
    | 'effectivePagesPerCopy'
  > & {
    priority?: PriorityMode;
    template?: PrintTemplate;
    pageRange?: string;
    totalSourcePages?: number;
    colorPageRange?: string;
  },
  pricing: PricingRules,
  rawPromoCode?: string
): PriceBreakdown {
  const template: PrintTemplate = specs.template ?? 'standard';
  const copies = Math.max(1, Math.min(200, Math.floor(specs.copies || 1)));

  // Template modes (ID card front/back on A4, Passport photo 8-up sheet)
  if (template === 'id_card_a4' || template === 'passport_8') {
    const sheetsNeeded = copies;
    const perSheetFee =
      template === 'id_card_a4'
        ? Math.max(0, Number.isFinite(pricing.idCardSheetFee) ? pricing.idCardSheetFee : 20)
        : Math.max(0, Number.isFinite(pricing.passportSheetFee) ? pricing.passportSheetFee : 60);
    const templateFee = roundMoney(perSheetFee * copies);

    // Passport sheet price already includes glossy photo paper
    const stockPerSheet =
      template === 'passport_8'
        ? 0
        : (pricing.stockSurcharges[specs.paperStock as PaperStock] ?? 0);
    const stockSubtotal = roundMoney(sheetsNeeded * stockPerSheet);

    const finishingFee = pricing.finishingFees[specs.finishing as FinishingOption] ?? 0;
    const finishingSubtotal =
      specs.finishing === 'laminate'
        ? roundMoney(finishingFee * sheetsNeeded)
        : roundMoney(finishingFee * copies);

    const expressFee =
      specs.priority === 'express' ? roundMoney(Math.max(0, pricing.expressFee || 0)) : 0;

    const preDiscountTotal = roundMoney(
      templateFee + stockSubtotal + finishingSubtotal + expressFee
    );
    const { promo } = evaluatePromoCode(rawPromoCode, sheetsNeeded, pricing.promoCodes);
    const promoDiscount = promo
      ? roundMoney(preDiscountTotal * (Math.max(0, Math.min(80, promo.discountPct)) / 100))
      : 0;
    const totalAmount = roundMoney(Math.max(0, preDiscountTotal - promoDiscount));

    return {
      effectivePagesPerCopy: 1,
      totalPrintedSides: copies,
      sheetsNeeded,
      baseRatePerPage: roundMoney(perSheetFee),
      adjustedRatePerPage: roundMoney(perSheetFee),
      printingSubtotal: 0,
      templateFee,
      duplexSavings: 0,
      stockSubtotal,
      finishingSubtotal,
      expressFee,
      promoCode: promo ? promo.code : '',
      promoDiscount,
      totalAmount,
      currency: pricing.currency,
    };
  }

  const pagesPerCopy = Math.max(1, Math.min(1000, Math.floor(specs.effectivePagesPerCopy || 1)));
  const totalPrintedSides = pagesPerCopy * copies;
  const sheetsPerCopy = specs.sides === 'double' ? Math.ceil(pagesPerCopy / 2) : pagesPerCopy;
  const sheetsNeeded = sheetsPerCopy * copies;

  const sizeMultiplier = pricing.sizeMultipliers[specs.paperSize as PaperSize] ?? 1;
  const duplexDiscountFactor =
    specs.sides === 'double' ? Math.max(0, Math.min(0.6, pricing.duplexDiscountPct / 100)) : 0;

  let bwPagesPerCopy = 0;
  let colorPagesPerCopy = 0;
  let bwSubtotal = 0;
  let colorSubtotal = 0;
  let baseRatePerPage = pricing.bwPerPage;
  let undiscountedPrinting = 0;

  if (specs.colorMode === 'mixed') {
    const totalSource = Math.max(pagesPerCopy, specs.totalSourcePages ?? pagesPerCopy);
    const selectedSet = parsePageRangeSet(specs.pageRange ?? '', totalSource, false);
    const colorSet = parsePageRangeSet(specs.colorPageRange ?? '', totalSource, true);
    const selectedPages = selectedSet.error
      ? Array.from({ length: pagesPerCopy }, (_, i) => i + 1)
      : selectedSet.pages;
    const colorLookup = new Set(colorSet.error ? [] : colorSet.pages);

    for (const pg of selectedPages) {
      if (colorLookup.has(pg)) colorPagesPerCopy += 1;
      else bwPagesPerCopy += 1;
    }

    const rawBw = bwPagesPerCopy * copies * pricing.bwPerPage * sizeMultiplier;
    const rawColor = colorPagesPerCopy * copies * pricing.colorPerPage * sizeMultiplier;
    undiscountedPrinting = rawBw + rawColor;
    bwSubtotal = roundMoney(rawBw * (1 - duplexDiscountFactor));
    colorSubtotal = roundMoney(rawColor * (1 - duplexDiscountFactor));
    baseRatePerPage = totalPrintedSides > 0 ? undiscountedPrinting / totalPrintedSides : pricing.bwPerPage;
  } else if (specs.colorMode === 'color') {
    colorPagesPerCopy = pagesPerCopy;
    baseRatePerPage = pricing.colorPerPage;
    undiscountedPrinting = totalPrintedSides * pricing.colorPerPage * sizeMultiplier;
    colorSubtotal = roundMoney(undiscountedPrinting * (1 - duplexDiscountFactor));
  } else {
    bwPagesPerCopy = pagesPerCopy;
    baseRatePerPage = pricing.bwPerPage;
    undiscountedPrinting = totalPrintedSides * pricing.bwPerPage * sizeMultiplier;
    bwSubtotal = roundMoney(undiscountedPrinting * (1 - duplexDiscountFactor));
  }

  const duplexSavings = roundMoney(undiscountedPrinting * duplexDiscountFactor);
  const printingSubtotal = roundMoney(undiscountedPrinting - duplexSavings);
  const adjustedRatePerPage =
    totalPrintedSides > 0 ? roundMoney(printingSubtotal / totalPrintedSides) : 0;

  const stockPerSheet = pricing.stockSurcharges[specs.paperStock as PaperStock] ?? 0;
  const stockSubtotal = roundMoney(sheetsNeeded * stockPerSheet);

  const finishingFee = pricing.finishingFees[specs.finishing as FinishingOption] ?? 0;
  const finishingSubtotal =
    specs.finishing === 'laminate'
      ? roundMoney(finishingFee * sheetsNeeded)
      : roundMoney(finishingFee * copies);

  const expressFee =
    specs.priority === 'express' ? roundMoney(Math.max(0, pricing.expressFee || 0)) : 0;

  const preDiscountTotal = roundMoney(
    printingSubtotal + stockSubtotal + finishingSubtotal + expressFee
  );

  const { promo } = evaluatePromoCode(rawPromoCode, sheetsNeeded, pricing.promoCodes);
  const promoDiscount = promo
    ? roundMoney(preDiscountTotal * (Math.max(0, Math.min(80, promo.discountPct)) / 100))
    : 0;

  const totalAmount = roundMoney(Math.max(0, preDiscountTotal - promoDiscount));

  return {
    effectivePagesPerCopy: pagesPerCopy,
    totalPrintedSides,
    sheetsNeeded,
    baseRatePerPage: roundMoney(baseRatePerPage),
    adjustedRatePerPage,
    printingSubtotal,
    bwPagesPerCopy,
    colorPagesPerCopy,
    bwSubtotal,
    colorSubtotal,
    duplexSavings,
    stockSubtotal,
    finishingSubtotal,
    expressFee,
    promoCode: promo ? promo.code : '',
    promoDiscount,
    totalAmount,
    currency: pricing.currency,
  };
}

export function formatMoney(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${currency}${safe.toFixed(2)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatSpecSummary(specs: PrintSpecs): string {
  if (specs.template === 'id_card_a4') {
    const layout = specs.idCardLayout === 'stacked' ? 'Stacked' : 'Side-by-side';
    return `ID Card A4 · ${layout} · ${specs.copies}×`;
  }
  if (specs.template === 'passport_8') {
    return `Passport 8-up · ${specs.copies} sheet${specs.copies === 1 ? '' : 's'}`;
  }
  const mode =
    specs.colorMode === 'mixed'
      ? 'Mixed B&W/Color'
      : specs.colorMode === 'color'
        ? 'Color'
        : 'B&W';
  const side = specs.sides === 'double' ? '2-sided' : '1-sided';
  return `${specs.paperSize} · ${mode} · ${side} · ${specs.copies}×`;
}

/**
 * Formats an Indian or international phone string into digits for wa.me deep links.
 */
export function normalizeWhatsAppDigits(contact: string): string | null {
  const digits = contact.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export function buildWhatsAppReadyMessage(
  job: PrintJob,
  shop: ShopSettings,
  publicBaseUrl: string
): string {
  const amount = formatMoney(job.pricing.totalAmount, job.pricing.currency);
  const trackUrl = `${publicBaseUrl.replace(/\/$/, '')}/?view=track&code=${encodeURIComponent(job.token)}`;
  const paymentLine =
    job.paymentStatus === 'paid'
      ? `Payment: Received (${amount})`
      : `Amount due: ${amount} (UPI / Cash at counter)`;
  const nameGreeting =
    job.customerName && job.customerName !== 'Walk-in customer'
      ? `Hi ${job.customerName},`
      : 'Hello,';
  return [
    `${nameGreeting} your print order *${job.token}* is READY for pickup at *${shop.shopName}*.`,
    paymentLine,
    job.operatorNote ? `Counter note: ${job.operatorNote}` : '',
    `Track: ${trackUrl}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildWhatsAppReadyUrl(
  job: PrintJob,
  shop: ShopSettings,
  publicBaseUrl: string
): string | null {
  const digits = normalizeWhatsAppDigits(job.customerContact);
  if (!digits) return null;
  const text = buildWhatsAppReadyMessage(job, shop, publicBaseUrl);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  // Neutralize spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportJobsToCsv(jobs: PrintJob[]): void {
  const header = [
    'Token',
    'Created',
    'Customer',
    'Contact',
    'File',
    'File Count',
    'Template',
    'Priority',
    'Color',
    'Color Pages',
    'Sides',
    'Size',
    'Stock',
    'Finishing',
    'Pages',
    'Copies',
    'Sheets',
    'Promo Code',
    'Discount',
    'Express Fee',
    'Total',
    'Currency',
    'Payment Method',
    'Payment Channel',
    'Payment Status',
    'Status',
    'File Purged',
    'Counter Note',
  ];

  const rows = jobs.map((j) => [
    j.token,
    j.createdAt,
    j.customerName,
    j.customerContact,
    j.originalFileName,
    j.files?.length ?? 1,
    j.specs.template ?? 'standard',
    j.specs.priority ?? 'standard',
    j.specs.colorMode,
    j.specs.colorPageRange ?? '',
    j.specs.sides,
    j.specs.paperSize,
    j.specs.paperStock,
    j.specs.finishing,
    j.specs.effectivePagesPerCopy,
    j.specs.copies,
    j.pricing.sheetsNeeded,
    j.pricing.promoCode ?? '',
    (j.pricing.promoDiscount ?? 0).toFixed(2),
    (j.pricing.expressFee ?? 0).toFixed(2),
    j.pricing.totalAmount.toFixed(2),
    j.pricing.currency,
    j.paymentMethod,
    j.paymentChannel ?? '',
    j.paymentStatus,
    j.status,
    j.filePurgedAt ? 'Yes' : 'No',
    j.operatorNote,
  ]);

  const csv = [header, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateStamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `kagazdrop-orders-${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generates a standard NPCI UPI deep-link URI for GPay, PhonePe, Paytm, and BHIM QR codes.
 */
export function buildUpiPaymentUri(
  upiId: string,
  payeeName: string,
  amount: number,
  token: string
): string {
  const pa = upiId.trim();
  const pn = payeeName.trim().slice(0, 40) || 'KagazDrop Print';
  const am = Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : '';
  const tn = `Print Token ${token}`;
  const params = new URLSearchParams({ pa, pn, cu: 'INR', tn });
  if (am) params.set('am', am);
  return `upi://pay?${params.toString()}`;
}
