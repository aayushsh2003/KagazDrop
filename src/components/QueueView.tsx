import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  MessageCircle,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  JobFile,
  JobStatus,
  PaymentChannel,
  PaymentStatus,
  PrintJob,
  ShopSettings,
} from '../shared/types.ts';
import {
  FINISHING_LABELS,
  ID_CARD_FILTER_LABELS,
  ID_CARD_LAYOUT_LABELS,
  PAPER_SIZE_LABELS,
  PAPER_STOCK_LABELS,
  PAYMENT_CHANNEL_LABELS,
  PICKUP_WINDOW_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TEMPLATE_LABELS,
} from '../shared/types.ts';
import {
  buildWhatsAppReadyMessage,
  buildWhatsAppReadyUrl,
  exportJobsToCsv,
  formatBytes,
  formatMoney,
  formatRelativeTime,
  formatSpecSummary,
} from '../shared/pricing.ts';
import { getFileDownloadUrl, getFilePreviewUrl } from '../lib/api.ts';
import { DailySummaryPanel } from './DailySummaryPanel.tsx';
import { ReceiptPrintModal } from './ReceiptPrintModal.tsx';
import { TemplateSheetPreview } from './TemplateSheetPreview.tsx';

type SortOption = 'priority_newest' | 'newest' | 'oldest' | 'highest' | 'token';

interface QueueViewProps {
  jobs: PrintJob[];
  loading: boolean;
  shop: ShopSettings;
  publicBaseUrl: string;
  onUpdateJob: (
    id: string,
    patch: {
      status?: JobStatus;
      paymentStatus?: PaymentStatus;
      paymentChannel?: PaymentChannel;
      operatorNote?: string;
    }
  ) => Promise<void>;
  onBatchUpdateJobs: (
    ids: string[],
    patch: {
      status?: JobStatus;
      paymentStatus?: PaymentStatus;
      paymentChannel?: PaymentChannel;
    }
  ) => Promise<void>;
  onPurgeJobFiles: (id: string) => Promise<void>;
  onReprintJob: (id: string) => Promise<PrintJob>;
  onDeleteJob: (id: string) => Promise<void>;
  onNavigateUpload: () => void;
  onNavigateTrack: (code: string) => void;
  onNavigateQr: () => void;
}

const FILTER_OPTIONS: { value: 'all' | JobStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'printing', label: 'Printing' },
  { value: 'ready', label: 'Ready' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const STATUS_TEXT_COLOR: Record<JobStatus, string> = {
  pending: 'text-[#0F6E6E]',
  printing: 'text-[#B45309]',
  ready: 'text-[#15803D]',
  completed: 'text-[#524C44]',
  cancelled: 'text-[#B91C1C]',
};

export function QueueView({
  jobs,
  loading,
  shop,
  publicBaseUrl,
  onUpdateJob,
  onBatchUpdateJobs,
  onPurgeJobFiles,
  onReprintJob,
  onDeleteJob,
  onNavigateUpload,
  onNavigateTrack,
  onNavigateQr,
}: QueueViewProps) {
  const [filter, setFilter] = useState<'all' | JobStatus>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('priority_newest');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [waCopied, setWaCopied] = useState(false);

  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [reprintBusy, setReprintBusy] = useState(false);
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  const [receiptJob, setReceiptJob] = useState<PrintJob | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (filter !== 'all' && job.status !== filter) return false;
      if (!q) return true;
      return (
        job.token.toLowerCase().includes(q) ||
        job.originalFileName.toLowerCase().includes(q) ||
        job.customerName.toLowerCase().includes(q) ||
        job.customerContact.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'priority_newest') {
        const aActive = a.status === 'pending' || a.status === 'printing';
        const bActive = b.status === 'pending' || b.status === 'printing';
        const aExp = aActive && a.specs.priority === 'express' ? 1 : 0;
        const bExp = bActive && b.specs.priority === 'express' ? 1 : 0;
        if (aExp !== bExp) return bExp - aExp;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortBy === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortBy === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === 'highest') {
        return b.pricing.totalAmount - a.pricing.totalAmount;
      }
      return a.token.localeCompare(b.token, undefined, { numeric: true });
    });
  }, [jobs, filter, search, sortBy]);

  const selectedJob = useMemo(() => {
    if (!selectedId) return filteredJobs[0] ?? null;
    return jobs.find((j) => j.id === selectedId) ?? filteredJobs[0] ?? null;
  }, [jobs, filteredJobs, selectedId]);

  const jobFiles: JobFile[] = useMemo(() => {
    if (!selectedJob) return [];
    if (Array.isArray(selectedJob.files) && selectedJob.files.length > 0) {
      return selectedJob.files;
    }
    return [
      {
        id: `file-${selectedJob.id}`,
        originalFileName: selectedJob.originalFileName,
        storedFileName: selectedJob.storedFileName,
        mimeType: selectedJob.mimeType,
        fileSize: selectedJob.fileSize,
        pageCount: selectedJob.specs.totalSourcePages,
      },
    ];
  }, [selectedJob]);

  const activeFile = useMemo(() => {
    if (jobFiles.length === 0) return null;
    if (!activeFileId) return jobFiles[0];
    return jobFiles.find((f) => f.id === activeFileId) ?? jobFiles[0];
  }, [jobFiles, activeFileId]);

  useEffect(() => {
    if (selectedJob) {
      setNoteDraft(selectedJob.operatorNote);
      setNoteSaved(false);
      setConfirmDeleteId(null);
      setPrintMessage(null);
      setActiveFileId(null);
      setWaCopied(false);
    }
  }, [selectedJob?.id, selectedJob?.operatorNote]);

  // Keep selection set pruned to existing visible jobs
  useEffect(() => {
    const existing = new Set(jobs.map((j) => j.id));
    setCheckedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (existing.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [jobs]);

  // Load text content preview when a .txt file is selected
  useEffect(() => {
    if (!selectedJob || !activeFile || selectedJob.filePurgedAt) {
      setTextPreview(null);
      return;
    }
    const isTxt =
      activeFile.mimeType === 'text/plain' ||
      activeFile.originalFileName.toLowerCase().endsWith('.txt');
    if (!isTxt) {
      setTextPreview(null);
      return;
    }
    let active = true;
    setTextLoading(true);
    fetch(getFilePreviewUrl(selectedJob.id, activeFile.id))
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('Preview unavailable'))))
      .then((content) => {
        if (active) setTextPreview(content);
      })
      .catch(() => {
        if (active) setTextPreview(null);
      })
      .finally(() => {
        if (active) setTextLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedJob?.id, selectedJob?.filePurgedAt, activeFile?.id, activeFile?.mimeType, activeFile?.originalFileName]);

  const stats = useMemo(() => {
    const pending = jobs.filter((j) => j.status === 'pending').length;
    const printing = jobs.filter((j) => j.status === 'printing').length;
    const ready = jobs.filter((j) => j.status === 'ready').length;
    const expressActive = jobs.filter(
      (j) =>
        (j.status === 'pending' || j.status === 'printing') &&
        j.specs.priority === 'express'
    ).length;
    const revenue = jobs
      .filter((j) => j.paymentStatus === 'paid' && j.status !== 'cancelled')
      .reduce((sum, j) => sum + j.pricing.totalAmount, 0);
    const unpaid = jobs
      .filter((j) => j.paymentStatus === 'unpaid' && j.status !== 'cancelled')
      .reduce((sum, j) => sum + j.pricing.totalAmount, 0);
    return { pending, printing, ready, expressActive, revenue, unpaid };
  }, [jobs]);

  const allVisibleChecked =
    filteredJobs.length > 0 && filteredJobs.every((j) => checkedIds.has(j.id));

  const toggleAllVisible = () => {
    if (allVisibleChecked) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(filteredJobs.map((j) => j.id)));
    }
  };

  const toggleRowCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatch = async (patch: {
    status?: JobStatus;
    paymentStatus?: PaymentStatus;
    paymentChannel?: PaymentChannel;
  }) => {
    if (checkedIds.size === 0) return;
    setBatchBusy(true);
    try {
      await onBatchUpdateJobs(Array.from(checkedIds), patch);
      setCheckedIds(new Set());
    } finally {
      setBatchBusy(false);
    }
  };

  const handleStatusChange = async (job: PrintJob, nextStatus: JobStatus) => {
    setBusyJobId(job.id);
    try {
      await onUpdateJob(job.id, { status: nextStatus });
    } finally {
      setBusyJobId(null);
    }
  };

  const handleMarkPaidChannel = async (job: PrintJob, channel: PaymentChannel) => {
    setBusyJobId(job.id);
    try {
      await onUpdateJob(job.id, { paymentStatus: 'paid', paymentChannel: channel });
    } finally {
      setBusyJobId(null);
    }
  };

  const handlePaymentToggle = async (job: PrintJob) => {
    const next: PaymentStatus = job.paymentStatus === 'paid' ? 'unpaid' : 'paid';
    setBusyJobId(job.id);
    try {
      await onUpdateJob(job.id, { paymentStatus: next });
    } finally {
      setBusyJobId(null);
    }
  };

  const handlePurgeFiles = async (job: PrintJob) => {
    setPurgeBusy(true);
    try {
      await onPurgeJobFiles(job.id);
      setPrintMessage('Uploaded files permanently deleted for privacy.');
    } finally {
      setPurgeBusy(false);
    }
  };

  const handleReprint = async (job: PrintJob) => {
    setReprintBusy(true);
    try {
      const created = await onReprintJob(job.id);
      setSelectedId(created.id);
      setPrintMessage(`Queued reprint as ${created.token}.`);
    } catch (err) {
      setPrintMessage(err instanceof Error ? err.message : 'Unable to reprint job.');
    } finally {
      setReprintBusy(false);
    }
  };

  const handleCopyWhatsAppMessage = async (job: PrintJob) => {
    const text = buildWhatsAppReadyMessage(job, shop, publicBaseUrl);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setWaCopied(true);
    window.setTimeout(() => setWaCopied(false), 1800);
  };

  const handleSaveNote = async () => {
    if (!selectedJob) return;
    if (noteDraft.trim() === selectedJob.operatorNote) return;
    setNoteSaving(true);
    try {
      await onUpdateJob(selectedJob.id, { operatorNote: noteDraft.trim() });
      setNoteSaved(true);
      window.setTimeout(() => setNoteSaved(false), 1800);
    } finally {
      setNoteSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyJobId(id);
    try {
      await onDeleteJob(id);
      if (selectedId === id) setSelectedId(null);
      setConfirmDeleteId(null);
    } finally {
      setBusyJobId(null);
    }
  };

  const handlePrintFile = (job: PrintJob, fileId?: string) => {
    const frame = printFrameRef.current;
    if (!frame) return;
    frame.src = getFilePreviewUrl(job.id, fileId);
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        setPrintMessage('Print dialog sent.');
      } catch {
        setPrintMessage('Download the file to print from your system viewer.');
      }
    };
  };

  const isImageMime = (mime: string, name: string) =>
    mime.startsWith('image/') || /\.(png|jpe?g|webp|svg)$/i.test(name);

  const isPdfMime = (mime: string, name: string) =>
    mime === 'application/pdf' || /\.pdf$/i.test(name);

  const isTextMime = (mime: string, name: string) =>
    mime === 'text/plain' || /\.txt$/i.test(name);

  return (
    <div className="space-y-6">
      <iframe
        ref={printFrameRef}
        title="Print frame"
        className="hidden"
        aria-hidden="true"
      />

      {receiptJob && (
        <ReceiptPrintModal
          shop={shop}
          publicBaseUrl={publicBaseUrl}
          receipt={{
            token: receiptJob.token,
            customerName: receiptJob.customerName,
            originalFileName: receiptJob.originalFileName,
            createdAt: receiptJob.createdAt,
            specs: receiptJob.specs,
            pricing: receiptJob.pricing,
            paymentStatus: receiptJob.paymentStatus,
          }}
          onClose={() => setReceiptJob(null)}
        />
      )}

      {/* Page heading */}
      <div className="no-print flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl text-balance">
            Print Queue
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {shop.shopName}
            <span aria-hidden="true" className="mx-2 text-ink-muted">·</span>
            {shop.hours}
            {stats.unpaid > 0 && (
              <>
                <span aria-hidden="true" className="mx-2 text-ink-muted">·</span>
                <span className="tabular-nums">
                  {formatMoney(stats.unpaid, shop.pricing.currency)} unpaid
                </span>
              </>
            )}
            {stats.expressActive > 0 && (
              <>
                <span aria-hidden="true" className="mx-2 text-ink-muted">·</span>
                <span className="font-medium text-[#B45309] tabular-nums">
                  {stats.expressActive} express rush
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowSummary((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              showSummary
                ? 'border-cobalt bg-cobalt-soft text-cobalt'
                : 'border-line bg-surface text-ink hover:bg-surface-subtle'
            }`}
          >
            <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
            Daily Summary
          </button>
          <button
            type="button"
            disabled={filteredJobs.length === 0}
            onClick={() => exportJobsToCsv(filteredJobs)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle disabled:opacity-40 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onNavigateQr}
            className="whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle cursor-pointer"
          >
            Display Counter QR
          </button>
          <button
            type="button"
            onClick={onNavigateUpload}
            className="whitespace-nowrap shrink-0 rounded-md bg-cobalt px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-cobalt-hover cursor-pointer"
          >
            Upload Document
          </button>
        </div>
      </div>

      {showSummary && (
        <DailySummaryPanel
          jobs={jobs}
          shop={shop}
          onClose={() => setShowSummary(false)}
        />
      )}

      {/* Flat hairline summary strip */}
      <div className="no-print grid grid-cols-2 divide-x divide-y divide-line border border-line bg-surface rounded-lg lg:grid-cols-4 lg:divide-y-0">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-ink-muted">Pending</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink tabular-nums">
            {stats.pending}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-ink-muted">Printing</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink tabular-nums">
            {stats.printing}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-ink-muted">Ready for pickup</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink tabular-nums">
            {stats.ready}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-ink-muted">Paid total</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink tabular-nums">
            {formatMoney(stats.revenue, shop.pricing.currency)}
          </p>
        </div>
      </div>

      {/* Main split workbench */}
      <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Queue table column */}
        <section className="lg:col-span-7 xl:col-span-8 border border-line bg-surface rounded-lg overflow-hidden">
          {/* Controls toolbar */}
          <div className="flex flex-col gap-3 border-b border-line p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                {FILTER_OPTIONS.map((opt) => {
                  const active = filter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFilter(opt.value)}
                      className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-ink text-white'
                          : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="relative w-full sm:w-44">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search token or file"
                    className="w-full rounded-md border border-line bg-canvas py-1.5 pl-8 pr-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                  />
                </div>
                <select
                  aria-label="Sort queue"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="rounded-md border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-cobalt focus:bg-surface"
                >
                  <option value="priority_newest">Rush + Newest</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="highest">Highest total</option>
                  <option value="token">Token number</option>
                </select>
              </div>
            </div>

            {checkedIds.size > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-canvas px-3 py-2 text-xs">
                <span className="font-medium text-ink tabular-nums">
                  {checkedIds.size} selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatch({ status: 'printing' })}
                    className="rounded px-2.5 py-1 font-medium text-[#B45309] hover:bg-surface cursor-pointer"
                  >
                    Start Printing
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatch({ status: 'ready' })}
                    className="rounded px-2.5 py-1 font-medium text-[#15803D] hover:bg-surface cursor-pointer"
                  >
                    Mark Ready
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatch({ status: 'completed' })}
                    className="rounded px-2.5 py-1 font-medium text-ink hover:bg-surface cursor-pointer"
                  >
                    Complete
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() =>
                      void handleBatch({ paymentStatus: 'paid', paymentChannel: 'upi' })
                    }
                    className="rounded px-2.5 py-1 font-medium text-cobalt hover:bg-surface cursor-pointer"
                  >
                    Paid (UPI)
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() =>
                      void handleBatch({ paymentStatus: 'paid', paymentChannel: 'cash' })
                    }
                    className="rounded px-2.5 py-1 font-medium text-[#B45309] hover:bg-surface cursor-pointer"
                  >
                    Paid (Cash)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckedIds(new Set())}
                    className="text-ink-muted hover:text-ink cursor-pointer pl-1"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>

          {loading ? (
            <div className="divide-y divide-line">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <div className="h-4 w-14 rounded bg-surface-subtle animate-pulse" />
                  <div className="h-4 flex-1 max-w-[220px] rounded bg-surface-subtle animate-pulse" />
                  <div className="h-4 w-24 rounded bg-surface-subtle animate-pulse" />
                  <div className="h-4 w-16 rounded bg-surface-subtle animate-pulse" />
                </div>
              ))}
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-ink">No matching print jobs</p>
              <p className="mt-1 text-xs text-ink-muted">
                {jobs.length === 0
                  ? 'Share the counter QR code so customers can upload their first document.'
                  : 'Try clearing the search query or selecting a different status filter.'}
              </p>
              <button
                type="button"
                onClick={
                  jobs.length === 0
                    ? onNavigateUpload
                    : () => {
                        setFilter('all');
                        setSearch('');
                      }
                }
                className="mt-4 rounded-md bg-cobalt px-4 py-2 text-xs font-medium text-white hover:bg-cobalt-hover cursor-pointer"
              >
                {jobs.length === 0 ? 'Create First Print Job' : 'Reset Filters'}
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface-subtle/60 text-xs font-medium text-ink-muted">
                    <th className="py-2.5 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible print jobs"
                        checked={allVisibleChecked}
                        onChange={toggleAllVisible}
                        className="h-3.5 w-3.5 accent-cobalt cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-2 font-medium">Token</th>
                    <th className="py-2.5 px-3 font-medium">Document</th>
                    <th className="hidden py-2.5 px-3 font-medium md:table-cell">Specification</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total</th>
                    <th className="py-2.5 pl-3 pr-4 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredJobs.map((job) => {
                    const isSelected = selectedJob?.id === job.id;
                    const isChecked = checkedIds.has(job.id);
                    const isExpress = job.specs.priority === 'express';
                    return (
                      <tr
                        key={job.id}
                        onClick={() => setSelectedId(job.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-cobalt-soft/70' : 'hover:bg-surface-subtle/60'
                        }`}
                      >
                        <td
                          className="py-3 pl-4 pr-2 align-middle"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select order ${job.token}`}
                            checked={isChecked}
                            onChange={() => toggleRowCheck(job.id)}
                            className="h-3.5 w-3.5 accent-cobalt cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-2 align-middle whitespace-nowrap">
                          <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                            {job.token}
                          </span>
                          {isExpress && (
                            <p className="text-[11px] font-medium text-[#B45309]">Express</p>
                          )}
                        </td>
                        <td className="py-3 px-3 align-middle max-w-[220px]">
                          <p className="truncate font-medium text-ink text-xs sm:text-sm">
                            {job.originalFileName}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-ink-muted">
                            {job.customerName}
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            {formatRelativeTime(job.createdAt)}
                          </p>
                        </td>
                        <td className="hidden py-3 px-3 align-middle text-xs text-ink-secondary whitespace-nowrap md:table-cell">
                          {formatSpecSummary(job.specs)}
                          <span aria-hidden="true" className="mx-1.5 text-ink-muted">·</span>
                          <span className="tabular-nums">{job.specs.effectivePagesPerCopy}p</span>
                        </td>
                        <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                          <p className="font-mono text-xs font-medium text-ink tabular-nums">
                            {formatMoney(job.pricing.totalAmount, job.pricing.currency)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-muted">
                            {job.paymentStatus === 'paid'
                              ? `Paid · ${PAYMENT_CHANNEL_LABELS[job.paymentChannel ?? 'cash']}`
                              : 'Unpaid'}
                          </p>
                        </td>
                        <td className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap">
                          <span className={`text-xs font-medium ${STATUS_TEXT_COLOR[job.status]}`}>
                            {STATUS_LABELS[job.status]}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Inspector panel */}
        <aside className="lg:col-span-5 xl:col-span-4 border border-line bg-surface rounded-lg overflow-hidden">
          {!selectedJob ? (
            <div className="p-8 text-center">
              <FileText className="mx-auto h-6 w-6 text-ink-muted" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-ink">Select a print job</p>
              <p className="mt-1 text-xs text-ink-muted">
                Inspect files, print settings, and update pickup status here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {/* Header */}
              <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2.5">
                      <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
                        {selectedJob.token}
                      </p>
                      {selectedJob.specs.priority === 'express' && (
                        <span className="text-xs font-medium text-[#B45309]">
                          Express Rush
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm font-medium text-ink break-words">
                      {selectedJob.originalFileName}
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      {selectedJob.customerName}
                      {selectedJob.customerContact && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          {selectedJob.customerContact}
                        </>
                      )}
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      {formatBytes(selectedJob.fileSize)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTrack(selectedJob.token)}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-medium text-cobalt hover:underline cursor-pointer"
                  >
                    Tracker
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>

                {/* Primary status transition controls */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {selectedJob.status === 'pending' && (
                    <button
                      type="button"
                      disabled={busyJobId === selectedJob.id}
                      onClick={() => handleStatusChange(selectedJob, 'printing')}
                      className="rounded-md bg-cobalt px-3.5 py-2 text-xs font-medium text-white hover:bg-cobalt-hover disabled:opacity-50 cursor-pointer"
                    >
                      Start Printing
                    </button>
                  )}
                  {selectedJob.status === 'printing' && (
                    <button
                      type="button"
                      disabled={busyJobId === selectedJob.id}
                      onClick={() => handleStatusChange(selectedJob, 'ready')}
                      className="rounded-md bg-[#15803D] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                    >
                      Mark Ready for Pickup
                    </button>
                  )}
                  {selectedJob.status === 'ready' && (
                    <button
                      type="button"
                      disabled={busyJobId === selectedJob.id}
                      onClick={() => handleStatusChange(selectedJob, 'completed')}
                      className="rounded-md bg-ink px-3.5 py-2 text-xs font-medium text-white hover:bg-ink/90 disabled:opacity-50 cursor-pointer"
                    >
                      Complete Pickup
                    </button>
                  )}
                  {(selectedJob.status === 'completed' || selectedJob.status === 'cancelled') && (
                    <button
                      type="button"
                      disabled={busyJobId === selectedJob.id}
                      onClick={() => handleStatusChange(selectedJob, 'pending')}
                      className="rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
                    >
                      Reopen Job
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busyJobId === selectedJob.id}
                    onClick={() => handlePaymentToggle(selectedJob)}
                    className="rounded-md border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
                  >
                    {selectedJob.paymentStatus === 'paid' ? 'Mark Unpaid' : 'Mark Paid'}
                  </button>

                  {selectedJob.status !== 'cancelled' && selectedJob.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={busyJobId === selectedJob.id}
                      onClick={() => handleStatusChange(selectedJob, 'cancelled')}
                      className="rounded-md px-2.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                {/* Cash vs UPI channel selector */}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-ink-muted">Payment:</span>
                  <button
                    type="button"
                    disabled={busyJobId === selectedJob.id}
                    onClick={() => void handleMarkPaidChannel(selectedJob, 'upi')}
                    className={`rounded border px-2.5 py-1 font-medium cursor-pointer ${
                      selectedJob.paymentStatus === 'paid' && selectedJob.paymentChannel === 'upi'
                        ? 'border-cobalt bg-cobalt-soft text-cobalt'
                        : 'border-line bg-surface text-ink-secondary hover:bg-surface-subtle'
                    }`}
                  >
                    Paid via UPI
                  </button>
                  <button
                    type="button"
                    disabled={busyJobId === selectedJob.id}
                    onClick={() => void handleMarkPaidChannel(selectedJob, 'cash')}
                    className={`rounded border px-2.5 py-1 font-medium cursor-pointer ${
                      selectedJob.paymentStatus === 'paid' && selectedJob.paymentChannel === 'cash'
                        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                        : 'border-line bg-surface text-ink-secondary hover:bg-surface-subtle'
                    }`}
                  >
                    Paid Cash
                  </button>
                </div>

                {/* One-tap WhatsApp Ready Alert */}
                {(() => {
                  const waUrl = buildWhatsAppReadyUrl(selectedJob, shop, publicBaseUrl);
                  return (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#15803D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#166534]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          WhatsApp Ready Alert
                        </a>
                      ) : (
                        <span className="text-[11px] text-ink-muted">
                          Add mobile number to send WhatsApp alert
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopyWhatsAppMessage(selectedJob)}
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-subtle cursor-pointer"
                      >
                        {waCopied ? (
                          <>
                            <Check className="h-3 w-3 text-[#15803D]" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            Copy Msg
                          </>
                        )}
                      </button>
                    </div>
                  );
                })()}

                {/* Secondary quick actions: Receipt, Reprint & Privacy Purge */}
                <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-line pt-3">
                  <button
                    type="button"
                    onClick={() => setReceiptJob(selectedJob)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                    Print Receipt
                  </button>
                  {!selectedJob.filePurgedAt && (
                    <button
                      type="button"
                      disabled={reprintBusy}
                      onClick={() => void handleReprint(selectedJob)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink disabled:opacity-50 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      {reprintBusy ? 'Queueing…' : 'Reprint Job'}
                    </button>
                  )}
                  {!selectedJob.filePurgedAt && (
                    <button
                      type="button"
                      disabled={purgeBusy}
                      onClick={() => void handlePurgeFiles(selectedJob)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      {purgeBusy ? 'Deleting…' : 'Purge File'}
                    </button>
                  )}
                </div>
              </div>

              {/* Live File Preview */}
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-ink">
                    Document preview{jobFiles.length > 1 ? ` (${jobFiles.length} files)` : ''}
                  </h2>
                  {!selectedJob.filePurgedAt && activeFile && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handlePrintFile(selectedJob, activeFile.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        Print
                      </button>
                      <a
                        href={getFileDownloadUrl(selectedJob.id, activeFile.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-cobalt hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download
                      </a>
                    </div>
                  )}
                </div>

                {printMessage && (
                  <p className="text-xs text-ink-secondary">{printMessage}</p>
                )}

                {selectedJob.filePurgedAt ? (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-line bg-canvas px-4 py-8 text-center">
                    <ShieldCheck className="h-6 w-6 text-[#15803D]" aria-hidden="true" />
                    <p className="text-xs font-medium text-ink">
                      File deleted for customer privacy
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      Order billing &amp; token record retained for your daily tally.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Multi-file switcher */}
                    {jobFiles.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {jobFiles.map((f, idx) => {
                          const isCurrent = activeFile?.id === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setActiveFileId(f.id)}
                              className={`max-w-[180px] truncate rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                isCurrent
                                  ? 'border-cobalt bg-cobalt-soft text-cobalt'
                                  : 'border-line bg-canvas text-ink-secondary hover:bg-surface-subtle'
                              }`}
                            >
                              {idx + 1}. {f.originalFileName}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* ID Card (legacy uncomposed) / Passport sheet printer */}
                    {selectedJob.specs.template &&
                      selectedJob.specs.template !== 'standard' &&
                      !(
                        selectedJob.specs.template === 'id_card_a4' &&
                        selectedJob.specs.idCardLayout
                      ) && (
                        <div className="rounded-md border border-line bg-canvas p-3">
                          <TemplateSheetPreview
                            template={selectedJob.specs.template}
                            imageUrls={jobFiles.map((f) => getFilePreviewUrl(selectedJob.id, f.id))}
                            compact
                            showPrintButton
                            token={selectedJob.token}
                          />
                        </div>
                      )}

                    {activeFile && (
                      <div className="overflow-hidden rounded-md border border-line bg-canvas">
                        {isImageMime(activeFile.mimeType, activeFile.originalFileName) ? (
                          <img
                            src={getFilePreviewUrl(selectedJob.id, activeFile.id)}
                            alt={activeFile.originalFileName}
                            className={`w-full object-contain bg-surface ${
                              selectedJob.specs.template === 'id_card_a4' &&
                              selectedJob.specs.idCardLayout
                                ? 'max-h-[420px]'
                                : 'max-h-72'
                            }`}
                            referrerPolicy="no-referrer"
                          />
                        ) : isPdfMime(activeFile.mimeType, activeFile.originalFileName) ? (
                          <iframe
                            key={`${selectedJob.id}-${activeFile.id}`}
                            src={getFilePreviewUrl(selectedJob.id, activeFile.id)}
                            title={`Preview of ${activeFile.originalFileName}`}
                            className="h-72 w-full border-0 bg-surface"
                          />
                        ) : isTextMime(activeFile.mimeType, activeFile.originalFileName) ? (
                          <pre className="max-h-64 overflow-auto p-3.5 font-mono text-xs leading-relaxed text-ink whitespace-pre-wrap">
                            {textLoading
                              ? 'Loading text preview...'
                              : textPreview ?? 'Preview unavailable. Use Download to view file.'}
                          </pre>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center">
                            <FileText className="h-6 w-6 text-ink-muted" aria-hidden="true" />
                            <p className="text-xs text-ink-secondary">
                              Download to inspect this file format.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Specifications & Pricing */}
              <div className="p-5 space-y-3">
                <h2 className="text-xs font-semibold text-ink">Print specifications</h2>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                  {selectedJob.specs.template && selectedJob.specs.template !== 'standard' && (
                    <div className="col-span-2">
                      <dt className="text-ink-muted">Template</dt>
                      <dd className="mt-0.5 font-medium text-cobalt">
                        {TEMPLATE_LABELS[selectedJob.specs.template]}
                        {selectedJob.specs.template === 'id_card_a4' &&
                          selectedJob.specs.idCardLayout && (
                            <span className="text-ink-secondary font-normal">
                              {' '}· {ID_CARD_LAYOUT_LABELS[selectedJob.specs.idCardLayout]}
                              {selectedJob.specs.idCardFilter
                                ? ` · ${ID_CARD_FILTER_LABELS[selectedJob.specs.idCardFilter]}`
                                : ''}
                            </span>
                          )}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-ink-muted">Color</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {selectedJob.specs.colorMode === 'mixed'
                        ? `Mixed (Color: ${selectedJob.specs.colorPageRange || 'none'})`
                        : selectedJob.specs.colorMode === 'color'
                          ? 'Full color'
                          : 'Black & white'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Sides</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {selectedJob.specs.sides === 'double' ? 'Double-sided' : 'Single-sided'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Paper size</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {PAPER_SIZE_LABELS[selectedJob.specs.paperSize]}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Paper stock</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {PAPER_STOCK_LABELS[selectedJob.specs.paperStock]}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Pages & copies</dt>
                    <dd className="mt-0.5 font-medium text-ink tabular-nums">
                      {selectedJob.specs.effectivePagesPerCopy}p ({selectedJob.specs.pageRange}) ×{' '}
                      {selectedJob.specs.copies}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Finishing</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {FINISHING_LABELS[selectedJob.specs.finishing]}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Priority</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {PRIORITY_LABELS[selectedJob.specs.priority ?? 'standard']}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Pickup window</dt>
                    <dd className="mt-0.5 font-medium text-ink">
                      {PICKUP_WINDOW_LABELS[selectedJob.specs.pickupWindow ?? 'asap']}
                    </dd>
                  </div>
                </dl>

                <div className="pt-3 mt-3 border-t border-line space-y-1 text-xs">
                  {(selectedJob.pricing.expressFee ?? 0) > 0 && (
                    <div className="flex justify-between text-ink-secondary">
                      <span>Express rush fee</span>
                      <span className="font-mono tabular-nums">
                        +{formatMoney(selectedJob.pricing.expressFee, selectedJob.pricing.currency)}
                      </span>
                    </div>
                  )}
                  {(selectedJob.pricing.promoDiscount ?? 0) > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Promo ({selectedJob.pricing.promoCode})</span>
                      <span className="font-mono tabular-nums">
                        −{formatMoney(selectedJob.pricing.promoDiscount, selectedJob.pricing.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-xs text-ink-secondary">
                      Total ({selectedJob.pricing.sheetsNeeded} sheets ·{' '}
                      {selectedJob.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'})
                    </span>
                    <span className="font-mono text-lg font-semibold text-ink tabular-nums">
                      {formatMoney(selectedJob.pricing.totalAmount, selectedJob.pricing.currency)}
                    </span>
                  </div>
                </div>

                {selectedJob.notes && (
                  <div className="pt-3 border-t border-line">
                    <p className="text-xs text-ink-muted">Customer note</p>
                    <p className="mt-1 text-xs text-ink leading-relaxed">{selectedJob.notes}</p>
                  </div>
                )}
              </div>

              {/* Operator note + Delete */}
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="operator-note" className="text-xs font-semibold text-ink">
                    Counter note (visible on tracker)
                  </label>
                  {noteSaved && (
                    <span className="inline-flex items-center gap-1 text-xs text-[#15803D]">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Saved
                    </span>
                  )}
                </div>
                <textarea
                  id="operator-note"
                  rows={2}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={handleSaveNote}
                  placeholder="e.g. Placed in Pickup Tray 2"
                  className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface resize-none"
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={noteSaving || noteDraft.trim() === selectedJob.operatorNote}
                    onClick={handleSaveNote}
                    className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-40 cursor-pointer"
                  >
                    {noteSaving ? 'Saving…' : 'Save Note'}
                  </button>

                  {confirmDeleteId === selectedJob.id ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-ink-muted">Delete?</span>
                      <button
                        type="button"
                        onClick={() => handleDelete(selectedJob.id)}
                        className="rounded-md bg-[#B91C1C] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#991B1B] cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-xs text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedJob.id)}
                      className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
