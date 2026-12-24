export type ColorMode = 'bw' | 'color' | 'mixed';
export type PrintTemplate = 'standard' | 'id_card_a4' | 'passport_8';
export type IdCardLayout = 'side_by_side' | 'stacked';
export type IdCardFilter = 'color_scan' | 'bw_scan' | 'original';
export type PrintSides = 'single' | 'double';
export type PaperSize = 'A4' | 'Letter' | 'A3';
export type PaperStock = 'standard_80' | 'heavy_120' | 'glossy_photo';
export type PrintOrientation = 'portrait' | 'landscape';
export type FinishingOption = 'none' | 'staple' | 'spiral' | 'laminate';
export type JobStatus = 'pending' | 'printing' | 'ready' | 'completed' | 'cancelled';
export type PaymentMethod = 'counter' | 'prepaid_ref';
export type PaymentChannel = 'cash' | 'upi' | 'other';
export type PaymentStatus = 'unpaid' | 'paid';
export type PriorityMode = 'standard' | 'express';
export type PickupWindow = 'asap' | '30min' | '1hour' | 'later_today';

export type AppView = 'queue' | 'qr' | 'upload' | 'track' | 'pricing';

export interface PromoCode {
  code: string;
  description: string;
  discountPct: number;
  minSheets: number;
  active: boolean;
}

export interface JobFile {
  id: string;
  originalFileName: string;
  storedFileName: string;
  mimeType: string;
  fileSize: number;
  pageCount: number;
  purgedAt?: string;
}

export interface PricingRules {
  currency: string;
  bwPerPage: number;
  colorPerPage: number;
  duplexDiscountPct: number;
  expressFee: number;
  idCardSheetFee: number;
  passportSheetFee: number;
  sizeMultipliers: Record<PaperSize, number>;
  stockSurcharges: Record<PaperStock, number>;
  finishingFees: Record<FinishingOption, number>;
  estimatedMinutesPerJob: number;
  promoCodes: PromoCode[];
}

export interface ShopSettings {
  shopName: string;
  tagline: string;
  address: string;
  phone: string;
  hours: string;
  wifiNote: string;
  upiId: string;
  pickupInstructions: string;
  tokenPrefix: string;
  nextTokenNumber: number;
  publicBaseUrlOverride: string;
  autoDeleteAfterPickup: boolean;
  pricing: PricingRules;
}

export interface PrintSpecs {
  template: PrintTemplate;
  idCardLayout?: IdCardLayout;
  idCardFilter?: IdCardFilter;
  colorMode: ColorMode;
  colorPageRange: string;
  sides: PrintSides;
  paperSize: PaperSize;
  paperStock: PaperStock;
  orientation: PrintOrientation;
  finishing: FinishingOption;
  copies: number;
  pageRange: string;
  totalSourcePages: number;
  effectivePagesPerCopy: number;
  priority: PriorityMode;
  pickupWindow: PickupWindow;
}

export interface PriceBreakdown {
  effectivePagesPerCopy: number;
  totalPrintedSides: number;
  sheetsNeeded: number;
  baseRatePerPage: number;
  adjustedRatePerPage: number;
  printingSubtotal: number;
  bwPagesPerCopy?: number;
  colorPagesPerCopy?: number;
  bwSubtotal?: number;
  colorSubtotal?: number;
  templateFee?: number;
  duplexSavings: number;
  stockSubtotal: number;
  finishingSubtotal: number;
  expressFee: number;
  promoCode: string;
  promoDiscount: number;
  totalAmount: number;
  currency: string;
}

export interface PrintJob {
  id: string;
  token: string;
  customerName: string;
  customerContact: string;
  notes: string;
  originalFileName: string;
  storedFileName: string;
  mimeType: string;
  fileSize: number;
  files?: JobFile[];
  filePurgedAt?: string | null;
  specs: PrintSpecs;
  pricing: PriceBreakdown;
  paymentMethod: PaymentMethod;
  paymentChannel?: PaymentChannel;
  paymentRef: string;
  paymentStatus: PaymentStatus;
  paidAt?: string | null;
  status: JobStatus;
  operatorNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicTrackedJob {
  token: string;
  customerName: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  fileCount?: number;
  filePurgedAt?: string | null;
  specs: PrintSpecs;
  pricing: PriceBreakdown;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: JobStatus;
  operatorNote: string;
  createdAt: string;
  updatedAt: string;
  queuePosition: number | null;
  estimatedMinutes: number | null;
}

export interface AppConfig {
  appUrl: string;
}

export const TEMPLATE_LABELS: Record<PrintTemplate, string> = {
  standard: 'Standard Document / Photo',
  id_card_a4: 'ID Card (Aadhaar / PAN) on A4',
  passport_8: 'Passport Photo Sheet (8 copies)',
};

export const ID_CARD_LAYOUT_LABELS: Record<IdCardLayout, string> = {
  side_by_side: 'Side-by-side (Top)',
  stacked: 'Stacked (Centered)',
};

export const ID_CARD_FILTER_LABELS: Record<IdCardFilter, string> = {
  color_scan: 'Crisp Color',
  bw_scan: 'B&W Xerox',
  original: 'Original',
};

export const PAYMENT_CHANNEL_LABELS: Record<PaymentChannel, string> = {
  cash: 'Cash',
  upi: 'UPI',
  other: 'Other',
};

export const PAPER_SIZE_LABELS: Record<PaperSize, string> = {
  A4: 'A4 (210 × 297 mm)',
  Letter: 'US Letter (8.5 × 11 in)',
  A3: 'A3 (297 × 420 mm)',
};

export const PAPER_STOCK_LABELS: Record<PaperStock, string> = {
  standard_80: 'Copier 75 gsm (Standard)',
  heavy_120: 'Bond 100 gsm (Resume / Legal)',
  glossy_photo: 'Glossy Photo 200 gsm',
};

export const FINISHING_LABELS: Record<FinishingOption, string> = {
  none: 'No finishing',
  staple: 'Corner staple',
  spiral: 'Spiral binding',
  laminate: 'Lamination',
};

export const STATUS_LABELS: Record<JobStatus, string> = {
  pending: 'Pending',
  printing: 'Printing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const PRIORITY_LABELS: Record<PriorityMode, string> = {
  standard: 'Standard',
  express: 'Express Rush',
};

export const PICKUP_WINDOW_LABELS: Record<PickupWindow, string> = {
  asap: 'As soon as ready',
  '30min': 'In 30 minutes',
  '1hour': 'In 1 hour',
  later_today: 'Later today',
};
