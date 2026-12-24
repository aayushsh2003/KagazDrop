import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Crop,
  FileText,
  Minus,
  Plus,
  Receipt,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  ColorMode,
  FinishingOption,
  IdCardFilter,
  IdCardLayout,
  PaperSize,
  PaperStock,
  PaymentMethod,
  PickupWindow,
  PrintOrientation,
  PrintSides,
  PrintTemplate,
  PriorityMode,
  PublicTrackedJob,
  ShopSettings,
} from '../shared/types.ts';
import {
  FINISHING_LABELS,
  ID_CARD_FILTER_LABELS,
  ID_CARD_LAYOUT_LABELS,
  PAPER_SIZE_LABELS,
  PAPER_STOCK_LABELS,
  PICKUP_WINDOW_LABELS,
  STATUS_LABELS,
  TEMPLATE_LABELS,
} from '../shared/types.ts';
import {
  buildUpiPaymentUri,
  calculatePrintPrice,
  evaluatePromoCode,
  formatBytes,
  formatMoney,
  parsePageRange,
  parsePageRangeSet,
} from '../shared/pricing.ts';
import { createPrintJob } from '../lib/api.ts';
import { detectDocumentPageCount } from '../lib/pdfUtils.ts';
import { IdCardLayoutStudio, type IdCardStudioState } from './IdCardLayoutStudio.tsx';
import { QrCodeGraphic } from './QrCodeGraphic.tsx';
import { ReceiptPrintModal } from './ReceiptPrintModal.tsx';
import { ScanCropModal } from './ScanCropModal.tsx';
import { TemplateSheetPreview } from './TemplateSheetPreview.tsx';

interface AttachedFileItem {
  id: string;
  file: File;
  previewUrl: string | null;
  pageCount: number;
  detecting: boolean;
}

interface CustomerUploadViewProps {
  shop: ShopSettings;
  publicBaseUrl: string;
  latestTrackedJob: PublicTrackedJob | null;
  onJobCreated: (tracked: PublicTrackedJob) => void;
  onNavigateTrack: (code: string) => void;
  onNavigateQueue: () => void;
}

const ACCEPTED_EXTENSIONS = '.pdf,.png,.jpg,.jpeg,.webp,.svg,.txt';
const MAX_FILES = 10;

export function CustomerUploadView({
  shop,
  publicBaseUrl,
  latestTrackedJob,
  onJobCreated,
  onNavigateTrack,
  onNavigateQueue,
}: CustomerUploadViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceMode, setSourceMode] = useState<'file' | 'text'>('file');
  const [template, setTemplate] = useState<PrintTemplate>('standard');
  const [dragActive, setDragActive] = useState(false);
  const [items, setItems] = useState<AttachedFileItem[]>([]);
  const itemsRef = useRef<AttachedFileItem[]>([]);
  itemsRef.current = items;

  const [cropTarget, setCropTarget] = useState<{
    itemId: string | null;
    file: File;
  } | null>(null);

  const [idCardLayout, setIdCardLayout] = useState<IdCardLayout>('side_by_side');
  const [idCardFilter, setIdCardFilter] = useState<IdCardFilter>('color_scan');
  const [idStudioResetKey, setIdStudioResetKey] = useState(0);
  const [idStudioReady, setIdStudioReady] = useState<{
    frontReady: boolean;
    backReady: boolean;
    busy: boolean;
  }>({ frontReady: false, backReady: false, busy: false });
  const idStudioRef = useRef<IdCardStudioState | null>(null);

  const handleIdStudioStateChange = useCallback((state: IdCardStudioState) => {
    idStudioRef.current = state;
    setIdStudioReady({
      frontReady: state.frontReady,
      backReady: state.backReady,
      busy: state.busy,
    });
  }, []);

  const [quickTextTitle, setQuickTextTitle] = useState('');
  const [quickText, setQuickText] = useState('');

  const [manualTotalPages, setManualTotalPages] = useState<number | null>(null);
  const [pageRange, setPageRange] = useState('');
  const [colorMode, setColorMode] = useState<ColorMode>('bw');
  const [colorPageRange, setColorPageRange] = useState('');
  const [sides, setSides] = useState<PrintSides>('single');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [paperStock, setPaperStock] = useState<PaperStock>('standard_80');
  const [orientation, setOrientation] = useState<PrintOrientation>('portrait');
  const [finishing, setFinishing] = useState<FinishingOption>('none');
  const [priority, setPriority] = useState<PriorityMode>('standard');
  const [pickupWindow, setPickupWindow] = useState<PickupWindow>('asap');
  const [copies, setCopies] = useState(1);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState('');
  const [promoError, setPromoError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('counter');
  const [paymentRef, setPaymentRef] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedJob, setSubmittedJob] = useState<PublicTrackedJob | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const activePass = useMemo(() => {
    if (!submittedJob) return null;
    if (latestTrackedJob && latestTrackedJob.token === submittedJob.token) {
      return latestTrackedJob;
    }
    return submittedJob;
  }, [submittedJob, latestTrackedJob]);

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const summedFilePages = useMemo(() => {
    if (sourceMode === 'text') {
      const lines = quickText.trim() ? quickText.split(/\r?\n/).length : 1;
      return Math.max(1, Math.min(1000, Math.ceil(lines / 48)));
    }
    if (items.length === 0) return 1;
    return Math.max(1, items.reduce((sum, it) => sum + Math.max(1, it.pageCount), 0));
  }, [sourceMode, quickText, items]);

  const totalSourcePages = manualTotalPages ?? summedFilePages;

  const handleSelectTemplate = (next: PrintTemplate) => {
    setTemplate(next);
    setError(null);
    if (next === 'passport_8') {
      setPaperStock('glossy_photo');
      setPaperSize('A4');
      setSides('single');
      setColorMode('color');
      setSourceMode('file');
    } else if (next === 'id_card_a4') {
      setPaperSize('A4');
      setSides('single');
      setColorMode(idCardFilter === 'bw_scan' ? 'bw' : 'color');
      setSourceMode('file');
    }
  };

  const addFilesToQueue = async (fileList: File[]) => {
    setError(null);
    const remainingSlots = MAX_FILES - itemsRef.current.length;
    if (remainingSlots <= 0) {
      setError(`You can attach up to ${MAX_FILES} files per token order.`);
      return;
    }

    const accepted = fileList.slice(0, remainingSlots);
    if (fileList.length > remainingSlots) {
      setError(`Only the first ${remainingSlots} file(s) were added (max ${MAX_FILES} per order).`);
    }

    const validEntries: AttachedFileItem[] = [];
    for (const f of accepted) {
      if (f.size > 25 * 1024 * 1024) {
        setError(`"${f.name}" exceeds the 25 MB upload limit.`);
        continue;
      }
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = f.type.startsWith('image/') ? URL.createObjectURL(f) : null;
      validEntries.push({
        id,
        file: f,
        previewUrl,
        pageCount: 1,
        detecting: true,
      });
    }

    if (validEntries.length === 0) return;

    setManualTotalPages(null);
    setItems((prev) => [...prev, ...validEntries]);

    for (const entry of validEntries) {
      try {
        const detected = await detectDocumentPageCount(entry.file);
        setItems((prev) =>
          prev.map((it) =>
            it.id === entry.id ? { ...it, pageCount: Math.max(1, detected), detecting: false } : it
          )
        );
      } catch {
        setItems((prev) =>
          prev.map((it) => (it.id === entry.id ? { ...it, detecting: false } : it))
        );
      }
    }
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((it) => it.id !== id);
    });
    setManualTotalPages(null);
  };

  const clearAllFiles = () => {
    for (const it of items) {
      if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
    }
    setItems([]);
    setManualTotalPages(null);
    setPageRange('');
    setColorPageRange('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleApplyCrop = (croppedFile: File) => {
    if (!cropTarget) return;
    if (cropTarget.itemId) {
      const nextUrl = URL.createObjectURL(croppedFile);
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== cropTarget.itemId) return it;
          if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
          return {
            ...it,
            file: croppedFile,
            previewUrl: nextUrl,
            pageCount: 1,
            detecting: false,
          };
        })
      );
    } else {
      void addFilesToQueue([croppedFile]);
    }
    setCropTarget(null);
  };

  const parsedRange = useMemo(
    () =>
      template === 'standard'
        ? parsePageRange(pageRange, totalSourcePages)
        : { count: 1, normalized: 'All pages', error: null },
    [template, pageRange, totalSourcePages]
  );

  const parsedColorRange = useMemo(
    () =>
      template === 'standard' && colorMode === 'mixed'
        ? parsePageRangeSet(colorPageRange, totalSourcePages, true)
        : { pages: [], count: 0, normalized: '', error: null },
    [template, colorMode, colorPageRange, totalSourcePages]
  );

  const sheetsNeeded = useMemo(() => {
    if (template !== 'standard') return copies;
    const sheetsPerCopy =
      sides === 'double' ? Math.ceil(parsedRange.count / 2) : parsedRange.count;
    return sheetsPerCopy * copies;
  }, [template, sides, parsedRange.count, copies]);

  const promoStatus = useMemo(() => {
    if (!appliedPromo) return { promo: null, error: null };
    return evaluatePromoCode(appliedPromo, sheetsNeeded, shop.pricing.promoCodes);
  }, [appliedPromo, sheetsNeeded, shop.pricing.promoCodes]);

  const breakdown = useMemo(
    () =>
      calculatePrintPrice(
        {
          template,
          colorMode,
          colorPageRange,
          sides,
          paperSize,
          paperStock,
          finishing,
          copies,
          effectivePagesPerCopy: parsedRange.count,
          pageRange,
          totalSourcePages,
          priority,
        },
        shop.pricing,
        promoStatus.promo ? promoStatus.promo.code : undefined
      ),
    [
      template,
      colorMode,
      colorPageRange,
      sides,
      paperSize,
      paperStock,
      finishing,
      copies,
      parsedRange.count,
      pageRange,
      totalSourcePages,
      priority,
      shop.pricing,
      promoStatus.promo,
    ]
  );

  const handleApplyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setAppliedPromo('');
      setPromoError(null);
      return;
    }
    const check = evaluatePromoCode(code, sheetsNeeded, shop.pricing.promoCodes);
    if (check.error) {
      setAppliedPromo('');
      setPromoError(check.error);
    } else {
      setAppliedPromo(code);
      setPromoError(null);
    }
  };

  const isIdCardStudio = sourceMode === 'file' && template === 'id_card_a4';
  const hasContent = isIdCardStudio
    ? idStudioReady.frontReady || idStudioReady.backReady
    : sourceMode === 'file'
      ? items.length > 0
      : Boolean(quickText.trim());
  const imagePreviewUrls = useMemo(
    () => items.map((it) => it.previewUrl).filter((u): u is string => Boolean(u)),
    [items]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isIdCardStudio) {
      if (!idStudioReady.frontReady && !idStudioReady.backReady) {
        setError('Please upload at least the front side of your ID card.');
        return;
      }
    } else if (sourceMode === 'file' && items.length === 0) {
      setError('Please choose at least one document/image or scan with camera.');
      return;
    }
    if (sourceMode === 'text' && !quickText.trim()) {
      setError('Please enter text to print.');
      return;
    }
    if (parsedRange.error) {
      setError(parsedRange.error);
      return;
    }
    if (parsedColorRange.error) {
      setError(`Colour pages: ${parsedColorRange.error}`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const formData = new FormData();
      if (isIdCardStudio) {
        if (!idStudioRef.current) {
          throw new Error('ID card studio is still initializing.');
        }
        const sheetFile = await idStudioRef.current.getComposedFile();
        formData.append('files', sheetFile);
        formData.append('filePageCounts', JSON.stringify([1]));
        formData.append('totalSourcePages', '1');
        formData.append('idCardLayout', idCardLayout);
        formData.append('idCardFilter', idCardFilter);
        formData.append('colorMode', idCardFilter === 'bw_scan' ? 'bw' : 'color');
      } else if (sourceMode === 'file' && items.length > 0) {
        for (const it of items) {
          formData.append('files', it.file);
        }
        formData.append(
          'filePageCounts',
          JSON.stringify(items.map((it) => Math.max(1, it.pageCount)))
        );
        formData.append('colorMode', colorMode);
        formData.append('colorPageRange', colorMode === 'mixed' ? colorPageRange.trim() : '');
        formData.append('totalSourcePages', String(totalSourcePages));
      } else {
        formData.append('quickText', quickText.trim());
        formData.append('quickTextTitle', quickTextTitle.trim() || 'Quick-Note');
        formData.append('colorMode', colorMode);
        formData.append('colorPageRange', colorMode === 'mixed' ? colorPageRange.trim() : '');
        formData.append('totalSourcePages', String(totalSourcePages));
      }
      formData.append('template', template);
      formData.append('sides', isIdCardStudio ? 'single' : sides);
      formData.append('paperSize', isIdCardStudio ? 'A4' : paperSize);
      formData.append('paperStock', paperStock);
      formData.append('orientation', isIdCardStudio ? 'portrait' : orientation);
      formData.append('finishing', finishing);
      formData.append('priority', priority);
      formData.append('pickupWindow', pickupWindow);
      formData.append('copies', String(copies));
      formData.append('pageRange', isIdCardStudio ? '' : pageRange.trim());
      if (promoStatus.promo) {
        formData.append('promoCode', promoStatus.promo.code);
      }
      formData.append('customerName', customerName.trim());
      formData.append('customerContact', customerContact.trim());
      formData.append('notes', notes.trim());
      formData.append('paymentMethod', paymentMethod);
      formData.append('paymentRef', paymentMethod === 'prepaid_ref' ? paymentRef.trim() : '');

      const res = await createPrintJob(formData);
      setSubmittedJob(res.tracked);
      onJobCreated(res.tracked);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnother = () => {
    clearAllFiles();
    setQuickText('');
    setQuickTextTitle('');
    setTemplate('standard');
    setSubmittedJob(null);
    setReceiptOpen(false);
    setCopies(1);
    setColorMode('bw');
    setColorPageRange('');
    setPriority('standard');
    setPickupWindow('asap');
    setPromoInput('');
    setAppliedPromo('');
    setPromoError(null);
    setNotes('');
    setPaymentRef('');
    setIdCardLayout('side_by_side');
    setIdCardFilter('color_scan');
    setIdStudioResetKey((k) => k + 1);
    setError(null);
  };

  const activePromos = (shop.pricing.promoCodes ?? []).filter((p) => p.active);
  const cropAspect =
    template === 'id_card_a4' ? 'id_card' : template === 'passport_8' ? 'passport' : 'free';

  if (activePass) {
    const trackUrl = `${publicBaseUrl}/?view=track&code=${encodeURIComponent(activePass.token)}`;
    return (
      <div className="mx-auto max-w-xl py-4">
        {receiptOpen && (
          <ReceiptPrintModal
            shop={shop}
            publicBaseUrl={publicBaseUrl}
            receipt={{
              token: activePass.token,
              customerName: activePass.customerName,
              originalFileName: activePass.originalFileName,
              createdAt: activePass.createdAt,
              specs: activePass.specs,
              pricing: activePass.pricing,
              paymentStatus: activePass.paymentStatus,
            }}
            onClose={() => setReceiptOpen(false)}
          />
        )}

        <div className="no-print rounded-lg border border-line bg-surface p-6 sm:p-8 text-center">
          <CheckCircle2 className="mx-auto h-9 w-9 text-[#15803D]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-ink">
            Sent to Print Queue
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">{shop.pickupInstructions}</p>

          <div className="mt-6 rounded-lg border border-line bg-canvas px-6 py-5">
            <p className="text-xs font-medium text-ink-muted">Pickup token</p>
            <p className="mt-1 font-mono text-4xl font-semibold tracking-tight text-ink tabular-nums">
              {activePass.token}
            </p>
            <p className="mt-2 text-xs text-ink-secondary">
              Status:{' '}
              <span className="font-semibold text-ink">{STATUS_LABELS[activePass.status]}</span>
              {activePass.specs.priority === 'express' && (
                <>
                  <span aria-hidden="true" className="mx-1.5 text-ink-muted">·</span>
                  <span className="font-medium text-[#B45309]">Express Rush</span>
                </>
              )}
              {activePass.estimatedMinutes !== null && activePass.status !== 'completed' && (
                <>
                  <span aria-hidden="true" className="mx-1.5 text-ink-muted">·</span>
                  <span className="tabular-nums">
                    {activePass.estimatedMinutes === 0
                      ? 'Ready now'
                      : `Est. ~${activePass.estimatedMinutes} min`}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 items-start">
            <div className="flex flex-col items-center">
              <div className="rounded-lg border border-line bg-white p-3">
                <QrCodeGraphic
                  value={trackUrl}
                  size={128}
                  darkColor="#0D4B4B"
                  alt={`QR code to track print order ${activePass.token}`}
                />
              </div>
              <p className="mt-2 text-xs font-medium text-ink">Track Status QR</p>
              <p className="text-[11px] text-ink-muted">Live counter updates</p>
            </div>

            {shop.upiId && activePass.paymentStatus === 'unpaid' && (
              <div className="flex flex-col items-center">
                <div className="rounded-lg border border-line bg-white p-3">
                  <QrCodeGraphic
                    value={buildUpiPaymentUri(
                      shop.upiId,
                      shop.shopName,
                      activePass.pricing.totalAmount,
                      activePass.token
                    )}
                    size={128}
                    darkColor="#171512"
                    alt={`UPI payment QR for ${formatMoney(activePass.pricing.totalAmount, activePass.pricing.currency)}`}
                  />
                </div>
                <p className="mt-2 text-xs font-medium text-ink">
                  Pay {formatMoney(activePass.pricing.totalAmount, activePass.pricing.currency)} via UPI
                </p>
                <p className="font-mono text-[11px] text-ink-muted">{shop.upiId}</p>
              </div>
            )}
          </div>

          {shop.autoDeleteAfterPickup && (
            <p className="mt-5 inline-flex items-center justify-center gap-1.5 text-[11px] text-[#15803D]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Your uploaded files will be auto-deleted right after pickup.
            </p>
          )}

          <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-5 text-left text-xs">
            <div>
              <dt className="text-ink-muted">
                Document{activePass.fileCount && activePass.fileCount > 1 ? ` (${activePass.fileCount} files)` : ''}
              </dt>
              <dd className="mt-0.5 truncate font-medium text-ink">{activePass.originalFileName}</dd>
            </div>
            <div className="text-right">
              <dt className="text-ink-muted">Total due</dt>
              <dd className="mt-0.5 font-mono font-semibold text-ink tabular-nums">
                {formatMoney(activePass.pricing.totalAmount, activePass.pricing.currency)}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => onNavigateTrack(activePass.token)}
              className="rounded-md bg-cobalt px-5 py-2.5 text-sm font-medium text-white hover:bg-cobalt-hover cursor-pointer"
            >
              Track Live Status
            </button>
            <button
              type="button"
              onClick={() => setReceiptOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink hover:bg-surface-subtle cursor-pointer"
            >
              <Receipt className="h-4 w-4" aria-hidden="true" />
              Receipt
            </button>
            <button
              type="button"
              onClick={resetForAnother}
              className="rounded-md border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink hover:bg-surface-subtle cursor-pointer"
            >
              Print Another
            </button>
          </div>
          <button
            type="button"
            onClick={onNavigateQueue}
            className="mt-4 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
          >
            Back to shop queue
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {cropTarget && (
        <ScanCropModal
          file={cropTarget.file}
          defaultAspect={cropAspect}
          onApply={handleApplyCrop}
          onClose={() => setCropTarget(null)}
        />
      )}

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl text-balance">
          Upload &amp; Print
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Send multiple PDFs or WhatsApp photos, scan ID cards, or paste text straight to {shop.shopName}.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Step 1: Print Type + Multi-file / Camera Scan */}
          <section className="rounded-lg border border-line bg-surface p-5 sm:p-6 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-sm font-semibold text-ink">1. Choose print type &amp; files</h2>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1 w-full sm:w-52">
                <button
                  type="button"
                  onClick={() => setSourceMode('file')}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    sourceMode === 'file'
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  Files / Scan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTemplate('standard');
                    setSourceMode('text');
                  }}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    sourceMode === 'text'
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  Quick Text
                </button>
              </div>
            </div>

            {sourceMode === 'file' ? (
              <>
                {/* Indian Xerox Template Cards */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        value: 'standard' as PrintTemplate,
                        title: 'Document / Notes',
                        sub: 'Multi-PDF, B&W, Colour, Mixed',
                      },
                      {
                        value: 'id_card_a4' as PrintTemplate,
                        title: 'ID Card on A4',
                        sub: `Aadhaar / PAN · ${formatMoney(shop.pricing.idCardSheetFee ?? 20, shop.pricing.currency)}/sheet`,
                      },
                      {
                        value: 'passport_8' as PrintTemplate,
                        title: 'Passport Photos (8)',
                        sub: `35×45 mm glossy · ${formatMoney(shop.pricing.passportSheetFee ?? 60, shop.pricing.currency)}/sheet`,
                      },
                    ]
                  ).map((opt) => {
                    const active = template === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectTemplate(opt.value)}
                        className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-cobalt bg-cobalt-soft'
                            : 'border-line bg-canvas hover:border-line-strong'
                        }`}
                      >
                        <p className={`text-xs font-semibold ${active ? 'text-cobalt' : 'text-ink'}`}>
                          {opt.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">{opt.sub}</p>
                      </button>
                    );
                  })}
                </div>

                {template === 'id_card_a4' ? (
                  <IdCardLayoutStudio
                    layout={idCardLayout}
                    filter={idCardFilter}
                    onLayoutChange={setIdCardLayout}
                    onFilterChange={(nextFilter) => {
                      setIdCardFilter(nextFilter);
                      setColorMode(nextFilter === 'bw_scan' ? 'bw' : 'color');
                    }}
                    resetKey={idStudioResetKey}
                    onStateChange={handleIdStudioStateChange}
                    onError={setError}
                  />
                ) : (
                  <>
                    {/* Dropzone + Camera Scan CTA */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragActive(false);
                        const dropped = Array.from(e.dataTransfer.files ?? []);
                        if (dropped.length > 0) void addFilesToQueue(dropped);
                      }}
                      className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-5 py-8 text-center transition-colors ${
                        dragActive
                          ? 'border-cobalt bg-cobalt-soft'
                          : 'border-line-strong bg-canvas'
                      }`}
                    >
                      <UploadCloud className="h-6 w-6 text-cobalt" aria-hidden="true" />
                      <p className="mt-2.5 text-sm font-medium text-ink">
                        {template === 'passport_8'
                          ? 'Upload 1 portrait photo (auto-tiled to 8 copies)'
                          : 'Drop up to 10 files in one token order'}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        PDF, PNG, JPG, WebP, SVG, or TXT · Up to 25 MB each
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="rounded-md bg-cobalt px-3.5 py-2 text-xs font-medium text-white hover:bg-cobalt-hover cursor-pointer"
                        >
                          {items.length > 0 ? 'Add More Files' : 'Browse Files'}
                        </button>
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
                        >
                          <Camera className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                          Scan with Camera
                        </button>
                      </div>
                    </div>

                    {/* Attached files list */}
                    {items.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs text-ink-muted">
                          <span className="tabular-nums">
                            {items.length} of {MAX_FILES} files attached · Total {summedFilePages}{' '}
                            {summedFilePages === 1 ? 'page' : 'pages'}
                          </span>
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={clearAllFiles}
                              className="text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                            >
                              Clear all
                            </button>
                          )}
                        </div>
                        <ul className="divide-y divide-line rounded-lg border border-line bg-canvas">
                          {items.map((item) => {
                            const isImage = Boolean(item.previewUrl);
                            return (
                              <li key={item.id} className="flex items-center gap-3 p-3">
                                {item.previewUrl ? (
                                  <img
                                    src={item.previewUrl}
                                    alt={item.file.name}
                                    className="h-12 w-12 shrink-0 rounded border border-line bg-surface object-cover"
                                  />
                                ) : (
                                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-line bg-surface text-cobalt">
                                    <FileText className="h-5 w-5" aria-hidden="true" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-medium text-ink">
                                    {item.file.name}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                                    {formatBytes(item.file.size)}
                                    <span aria-hidden="true" className="mx-1.5">·</span>
                                    {item.detecting
                                      ? 'Counting pages…'
                                      : `${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'}`}
                                  </p>
                                </div>
                                {isImage && (
                                  <button
                                    type="button"
                                    onClick={() => setCropTarget({ itemId: item.id, file: item.file })}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-subtle cursor-pointer"
                                  >
                                    <Crop className="h-3 w-3 text-cobalt" aria-hidden="true" />
                                    Crop
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => removeItem(item.id)}
                                  aria-label={`Remove ${item.file.name}`}
                                  className="shrink-0 rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-[#B91C1C] cursor-pointer"
                                >
                                  <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {/* Live Passport sheet preview */}
                    {template === 'passport_8' && (
                      <div className="rounded-lg border border-line bg-canvas p-4">
                        <TemplateSheetPreview
                          template={template}
                          imageUrls={imagePreviewUrls}
                          compact
                        />
                      </div>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={ACCEPTED_EXTENSIONS}
                      className="hidden"
                      onChange={(e) => {
                        const chosen = Array.from(e.target.files ?? []);
                        if (chosen.length > 0) void addFilesToQueue(chosen);
                        e.target.value = '';
                      }}
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const captured = e.target.files?.[0];
                        if (captured) {
                          setCropTarget({ itemId: null, file: captured });
                        }
                        e.target.value = '';
                      }}
                    />
                  </>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="quick-title" className="block text-xs font-medium text-ink-secondary">
                    Document title
                  </label>
                  <input
                    id="quick-title"
                    type="text"
                    placeholder="e.g. Shipping Address Label"
                    value={quickTextTitle}
                    onChange={(e) => setQuickTextTitle(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                  />
                </div>
                <div>
                  <label htmlFor="quick-body" className="block text-xs font-medium text-ink-secondary">
                    Text to print
                  </label>
                  <textarea
                    id="quick-body"
                    rows={6}
                    placeholder="Paste notes, addresses, confirmation codes, or plain text drafts here…"
                    value={quickText}
                    onChange={(e) => setQuickText(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2.5 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                  />
                  <p className="mt-1 text-xs text-ink-muted tabular-nums">
                    Estimated {summedFilePages} {summedFilePages === 1 ? 'page' : 'pages'} ·{' '}
                    {quickText.length.toLocaleString()} characters
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Step 2: Print Settings */}
          <section className="rounded-lg border border-line bg-surface p-5 sm:p-6 space-y-5">
            <h2 className="text-sm font-semibold text-ink">2. Print settings</h2>

            {template === 'standard' ? (
              <>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-ink-secondary">Color mode</p>
                    <div className="mt-2 grid grid-cols-3 gap-1 rounded-md bg-surface-subtle p-1">
                      {(
                        [
                          { value: 'bw' as ColorMode, label: 'B&W' },
                          { value: 'color' as ColorMode, label: 'Colour' },
                          { value: 'mixed' as ColorMode, label: 'Mixed' },
                        ]
                      ).map((mode) => (
                        <button
                          key={mode.value}
                          type="button"
                          onClick={() => setColorMode(mode.value)}
                          className={`rounded px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                            colorMode === mode.value
                              ? 'bg-surface text-ink shadow-xs'
                              : 'text-ink-secondary hover:text-ink'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink-secondary">
                      Sides
                      {shop.pricing.duplexDiscountPct > 0 && (
                        <span className="ml-1.5 text-ink-muted">
                          ({shop.pricing.duplexDiscountPct}% off 2-sided)
                        </span>
                      )}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
                      <button
                        type="button"
                        onClick={() => setSides('single')}
                        className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          sides === 'single'
                            ? 'bg-surface text-ink shadow-xs'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        Single-sided
                      </button>
                      <button
                        type="button"
                        onClick={() => setSides('double')}
                        className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          sides === 'double'
                            ? 'bg-surface text-ink shadow-xs'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        Front &amp; back
                      </button>
                    </div>
                  </div>

                  {colorMode === 'mixed' && (
                    <div className="sm:col-span-2 rounded-md border border-cobalt/30 bg-cobalt-soft/50 p-3.5">
                      <label htmlFor="color-page-range" className="block text-xs font-medium text-ink">
                        Which pages should be printed in colour?
                      </label>
                      <input
                        id="color-page-range"
                        type="text"
                        placeholder={`e.g. 1, 4-5 (all other pages print B&W)`}
                        value={colorPageRange}
                        onChange={(e) => setColorPageRange(e.target.value)}
                        className="mt-1.5 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-cobalt"
                      />
                      {parsedColorRange.error ? (
                        <p className="mt-1 text-xs text-[#B91C1C]">{parsedColorRange.error}</p>
                      ) : (
                        <p className="mt-1 text-[11px] text-ink-secondary tabular-nums">
                          {breakdown.colorPagesPerCopy ?? 0} colour + {breakdown.bwPagesPerCopy ?? 0}{' '}
                          B&amp;W pages per copy
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <label htmlFor="paper-size" className="block text-xs font-medium text-ink-secondary">
                      Paper size
                    </label>
                    <select
                      id="paper-size"
                      value={paperSize}
                      onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                      className="mt-2 w-full rounded-md border border-line bg-canvas px-3 py-2.5 text-sm text-ink focus:border-cobalt focus:bg-surface"
                    >
                      {(Object.keys(PAPER_SIZE_LABELS) as PaperSize[]).map((size) => (
                        <option key={size} value={size}>
                          {PAPER_SIZE_LABELS[size]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="paper-stock" className="block text-xs font-medium text-ink-secondary">
                      Paper stock
                    </label>
                    <select
                      id="paper-stock"
                      value={paperStock}
                      onChange={(e) => setPaperStock(e.target.value as PaperStock)}
                      className="mt-2 w-full rounded-md border border-line bg-canvas px-3 py-2.5 text-sm text-ink focus:border-cobalt focus:bg-surface"
                    >
                      {(Object.keys(PAPER_STOCK_LABELS) as PaperStock[]).map((stock) => {
                        const fee = shop.pricing.stockSurcharges[stock];
                        return (
                          <option key={stock} value={stock}>
                            {PAPER_STOCK_LABELS[stock]}
                            {fee > 0 ? ` (+${formatMoney(fee, shop.pricing.currency)}/sheet)` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="finishing" className="block text-xs font-medium text-ink-secondary">
                      Binding &amp; finishing
                    </label>
                    <select
                      id="finishing"
                      value={finishing}
                      onChange={(e) => setFinishing(e.target.value as FinishingOption)}
                      className="mt-2 w-full rounded-md border border-line bg-canvas px-3 py-2.5 text-sm text-ink focus:border-cobalt focus:bg-surface"
                    >
                      {(Object.keys(FINISHING_LABELS) as FinishingOption[]).map((opt) => {
                        const fee = shop.pricing.finishingFees[opt];
                        const unit = opt === 'laminate' ? 'sheet' : 'copy';
                        return (
                          <option key={opt} value={opt}>
                            {FINISHING_LABELS[opt]}
                            {fee > 0 ? ` (+${formatMoney(fee, shop.pricing.currency)}/${unit})` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink-secondary">Orientation</p>
                    <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
                      <button
                        type="button"
                        onClick={() => setOrientation('portrait')}
                        className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          orientation === 'portrait'
                            ? 'bg-surface text-ink shadow-xs'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        Portrait
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrientation('landscape')}
                        className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          orientation === 'landscape'
                            ? 'bg-surface text-ink shadow-xs'
                            : 'text-ink-secondary hover:text-ink'
                        }`}
                      >
                        Landscape
                      </button>
                    </div>
                  </div>
                </div>

                <div className="border-t border-line pt-5 grid grid-cols-1 gap-5 sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-medium text-ink-secondary">Copies</p>
                    <div className="mt-2 flex items-center rounded-md border border-line bg-canvas">
                      <button
                        type="button"
                        aria-label="Decrease copies"
                        onClick={() => setCopies((c) => Math.max(1, c - 1))}
                        className="flex h-10 w-10 items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={copies}
                        onChange={(e) =>
                          setCopies(Math.max(1, Math.min(200, Math.floor(Number(e.target.value) || 1))))
                        }
                        className="w-full min-w-0 bg-transparent text-center font-mono text-sm font-medium text-ink tabular-nums"
                      />
                      <button
                        type="button"
                        aria-label="Increase copies"
                        onClick={() => setCopies((c) => Math.min(200, c + 1))}
                        className="flex h-10 w-10 items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="total-pages" className="block text-xs font-medium text-ink-secondary">
                      Total pages
                    </label>
                    <input
                      id="total-pages"
                      type="number"
                      min={1}
                      max={1000}
                      value={totalSourcePages}
                      onChange={(e) =>
                        setManualTotalPages(
                          Math.max(1, Math.min(1000, Math.floor(Number(e.target.value) || 1)))
                        )
                      }
                      className="mt-2 h-10 w-full rounded-md border border-line bg-canvas px-3 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                    />
                  </div>

                  <div>
                    <label htmlFor="page-range" className="block text-xs font-medium text-ink-secondary">
                      Page range (optional)
                    </label>
                    <input
                      id="page-range"
                      type="text"
                      placeholder={`All (1-${totalSourcePages})`}
                      value={pageRange}
                      onChange={(e) => setPageRange(e.target.value)}
                      className="mt-2 h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                    />
                    {parsedRange.error && (
                      <p className="mt-1 text-xs text-[#B91C1C]">{parsedRange.error}</p>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-medium text-ink-secondary">
                    {template === 'passport_8' ? 'Sheets (8 photos each)' : 'A4 sheets'}
                  </p>
                  <div className="mt-2 flex items-center rounded-md border border-line bg-canvas">
                    <button
                      type="button"
                      aria-label="Decrease sheets"
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                      className="flex h-10 w-10 items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={copies}
                      onChange={(e) =>
                        setCopies(Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))))
                      }
                      className="w-full min-w-0 bg-transparent text-center font-mono text-sm font-medium text-ink tabular-nums"
                    />
                    <button
                      type="button"
                      aria-label="Increase sheets"
                      onClick={() => setCopies((c) => Math.min(100, c + 1))}
                      className="flex h-10 w-10 items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {template === 'id_card_a4' && (
                  <div>
                    <label htmlFor="id-stock" className="block text-xs font-medium text-ink-secondary">
                      Paper stock
                    </label>
                    <select
                      id="id-stock"
                      value={paperStock}
                      onChange={(e) => setPaperStock(e.target.value as PaperStock)}
                      className="mt-2 h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm text-ink focus:border-cobalt focus:bg-surface"
                    >
                      {(Object.keys(PAPER_STOCK_LABELS) as PaperStock[]).map((stock) => (
                        <option key={stock} value={stock}>
                          {PAPER_STOCK_LABELS[stock]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="tpl-finishing" className="block text-xs font-medium text-ink-secondary">
                    Lamination / finishing
                  </label>
                  <select
                    id="tpl-finishing"
                    value={finishing}
                    onChange={(e) => setFinishing(e.target.value as FinishingOption)}
                    className="mt-2 h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm text-ink focus:border-cobalt focus:bg-surface"
                  >
                    {(Object.keys(FINISHING_LABELS) as FinishingOption[]).map((opt) => (
                      <option key={opt} value={opt}>
                        {FINISHING_LABELS[opt]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </section>

          {/* Step 3: Priority, Pickup & Payment */}
          <section className="rounded-lg border border-line bg-surface p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-ink">3. Priority, pickup &amp; payment</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-ink-secondary">Queue priority</p>
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
                  <button
                    type="button"
                    onClick={() => setPriority('standard')}
                    className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      priority === 'standard'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    Standard
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriority('express')}
                    className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      priority === 'express'
                        ? 'bg-surface text-[#B45309] shadow-xs'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    Express (+{formatMoney(shop.pricing.expressFee ?? 0, shop.pricing.currency)})
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="pickup-window" className="block text-xs font-medium text-ink-secondary">
                  Preferred pickup
                </label>
                <select
                  id="pickup-window"
                  value={pickupWindow}
                  onChange={(e) => setPickupWindow(e.target.value as PickupWindow)}
                  className="mt-2 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                >
                  {(Object.keys(PICKUP_WINDOW_LABELS) as PickupWindow[]).map((w) => (
                    <option key={w} value={w}>
                      {PICKUP_WINDOW_LABELS[w]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="customer-name" className="block text-xs font-medium text-ink-secondary">
                  Your name (optional)
                </label>
                <input
                  id="customer-name"
                  type="text"
                  placeholder="Walk-in customer"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="customer-contact" className="block text-xs font-medium text-ink-secondary">
                  WhatsApp mobile number (optional)
                </label>
                <input
                  id="customer-contact"
                  type="text"
                  placeholder="e.g. 98204 51234 (for ready alert)"
                  value={customerContact}
                  onChange={(e) => setCustomerContact(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="customer-notes" className="block text-xs font-medium text-ink-secondary">
                  Special instructions (optional)
                </label>
                <textarea
                  id="customer-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Print page 1 separately, blue spiral cover"
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface resize-none"
                />
              </div>
              <div>
                <p className="text-xs font-medium text-ink-secondary">Payment method</p>
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('counter')}
                    className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      paymentMethod === 'counter'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    UPI / Cash at counter
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('prepaid_ref')}
                    className={`rounded px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      paymentMethod === 'prepaid_ref'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    Paid via UPI
                  </button>
                </div>
              </div>
              {paymentMethod === 'prepaid_ref' && (
                <div>
                  <label htmlFor="payment-ref" className="block text-xs font-medium text-ink-secondary">
                    UPI UTR / Reference number
                  </label>
                  <input
                    id="payment-ref"
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="e.g. UPI/634918204112"
                    className="mt-2 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                  />
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right: Sticky order summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20">
          <div className="rounded-lg border border-line bg-surface p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-ink">Order summary</h2>
              <p className="mt-0.5 truncate text-xs text-ink-muted">
                {isIdCardStudio
                  ? `${
                      idStudioReady.frontReady && idStudioReady.backReady
                        ? 'Front & Back aligned on 1 A4 sheet'
                        : idStudioReady.frontReady
                          ? 'Front side only (Back optional)'
                          : idStudioReady.backReady
                            ? 'Back side only (Front optional)'
                            : 'Upload ID card front & back photos'
                    }`
                  : sourceMode === 'file'
                    ? items.length > 1
                      ? `${items[0].file.name} (+${items.length - 1} more)`
                      : items[0]?.file.name ?? 'No file selected yet'
                    : quickTextTitle.trim() || 'Quick text note'}
              </p>
              {template !== 'standard' && (
                <p className="mt-1 text-[11px] font-medium text-cobalt">
                  {template === 'id_card_a4'
                    ? `${TEMPLATE_LABELS[template]} · ${ID_CARD_LAYOUT_LABELS[idCardLayout]} · ${ID_CARD_FILTER_LABELS[idCardFilter]}`
                    : TEMPLATE_LABELS[template]}
                </p>
              )}
            </div>

            {/* Promo code */}
            <div className="space-y-1.5">
              <label htmlFor="promo-code" className="block text-xs font-medium text-ink-secondary">
                Promo code
              </label>
              <div className="flex gap-2">
                <input
                  id="promo-code"
                  type="text"
                  placeholder="e.g. STUDENT10"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                />
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  className="whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
                >
                  Apply
                </button>
              </div>
              {(promoError || promoStatus.error) && (
                <p className="text-[11px] text-[#B91C1C]">{promoError || promoStatus.error}</p>
              )}
              {promoStatus.promo && (
                <div className="flex items-center justify-between text-[11px] text-[#15803D]">
                  <span>
                    {promoStatus.promo.code} applied ({promoStatus.promo.discountPct}% off)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPromoInput('');
                      setAppliedPromo('');
                      setPromoError(null);
                    }}
                    className="text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}
              {!promoStatus.promo && activePromos.length > 0 && (
                <p className="text-[11px] text-ink-muted">
                  Available: {activePromos.map((p) => p.code).join(' · ')}
                </p>
              )}
            </div>

            <dl className="divide-y divide-line text-xs border-t border-line">
              {breakdown.templateFee && breakdown.templateFee > 0 ? (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-ink-secondary">
                    {template === 'passport_8' ? 'Passport 8-up' : 'ID Card A4'} ({copies}{' '}
                    {copies === 1 ? 'sheet' : 'sheets'})
                  </dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">
                    {formatMoney(breakdown.templateFee, breakdown.currency)}
                  </dd>
                </div>
              ) : colorMode === 'mixed' ? (
                <>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">
                      B&amp;W pages ({(breakdown.bwPagesPerCopy ?? 0) * copies})
                    </dt>
                    <dd className="font-mono font-medium text-ink tabular-nums">
                      {formatMoney(breakdown.bwSubtotal ?? 0, breakdown.currency)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-ink-secondary">
                      Colour pages ({(breakdown.colorPagesPerCopy ?? 0) * copies})
                    </dt>
                    <dd className="font-mono font-medium text-ink tabular-nums">
                      {formatMoney(breakdown.colorSubtotal ?? 0, breakdown.currency)}
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-ink-secondary">
                    Printing ({breakdown.totalPrintedSides} printed sides)
                  </dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">
                    {formatMoney(breakdown.printingSubtotal, breakdown.currency)}
                  </dd>
                </div>
              )}
              {breakdown.duplexSavings > 0 && (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#15803D]">Double-sided discount saved</dt>
                  <dd className="font-mono font-medium text-[#15803D] tabular-nums">
                    {formatMoney(breakdown.duplexSavings, breakdown.currency)}
                  </dd>
                </div>
              )}
              {breakdown.stockSubtotal > 0 && (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-ink-secondary">
                    Paper stock ({breakdown.sheetsNeeded} sheets)
                  </dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">
                    {formatMoney(breakdown.stockSubtotal, breakdown.currency)}
                  </dd>
                </div>
              )}
              {breakdown.finishingSubtotal > 0 && (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-ink-secondary">{FINISHING_LABELS[finishing]}</dt>
                  <dd className="font-mono font-medium text-ink tabular-nums">
                    {formatMoney(breakdown.finishingSubtotal, breakdown.currency)}
                  </dd>
                </div>
              )}
              {breakdown.expressFee > 0 && (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#B45309]">Express rush priority</dt>
                  <dd className="font-mono font-medium text-[#B45309] tabular-nums">
                    +{formatMoney(breakdown.expressFee, breakdown.currency)}
                  </dd>
                </div>
              )}
              {breakdown.promoDiscount > 0 && (
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#15803D]">Promo ({breakdown.promoCode})</dt>
                  <dd className="font-mono font-medium text-[#15803D] tabular-nums">
                    −{formatMoney(breakdown.promoDiscount, breakdown.currency)}
                  </dd>
                </div>
              )}
              <div className="flex items-baseline justify-between pt-4 pb-1">
                <dt className="text-sm font-semibold text-ink">Estimated total</dt>
                <dd className="font-mono text-2xl font-semibold text-ink tabular-nums">
                  {formatMoney(breakdown.totalAmount, breakdown.currency)}
                </dd>
              </div>
            </dl>

            <button
              type="submit"
              disabled={
                submitting ||
                idStudioReady.busy ||
                !hasContent ||
                Boolean(parsedRange.error) ||
                Boolean(parsedColorRange.error)
              }
              className="w-full rounded-md bg-cobalt px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-cobalt-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting
                ? isIdCardStudio
                  ? 'Preparing A4 sheet…'
                  : 'Sending to queue…'
                : 'Send to Print Queue'}
            </button>

            {shop.autoDeleteAfterPickup && (
              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[#15803D]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Files auto-delete after pickup for your privacy.
              </p>
            )}
          </div>
        </aside>
      </div>
    </form>
  );
}
