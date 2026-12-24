import { useEffect, useRef, useState } from 'react';
import { Bell, Check, Search, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import type { JobStatus, PublicTrackedJob, ShopSettings } from '../shared/types.ts';
import {
  FINISHING_LABELS,
  ID_CARD_FILTER_LABELS,
  ID_CARD_LAYOUT_LABELS,
  PAPER_SIZE_LABELS,
  PAPER_STOCK_LABELS,
  PICKUP_WINDOW_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TEMPLATE_LABELS,
} from '../shared/types.ts';
import { buildUpiPaymentUri, formatMoney, formatRelativeTime } from '../shared/pricing.ts';
import { trackOrderByCode } from '../lib/api.ts';
import { playReadyChime, unlockAudioContext } from '../lib/audioChime.ts';
import { QrCodeGraphic } from './QrCodeGraphic.tsx';

interface TrackOrderViewProps {
  shop: ShopSettings;
  initialCode: string;
  sampleTokens: string[];
  latestTrackedJob: PublicTrackedJob | null;
  onCodeChange: (code: string) => void;
}

const SOUND_PREF_KEY = 'kagazdrop_track_sound_enabled';

const PROGRESS_STEPS: { status: JobStatus; label: string }[] = [
  { status: 'pending', label: 'Received' },
  { status: 'printing', label: 'Printing' },
  { status: 'ready', label: 'Ready' },
  { status: 'completed', label: 'Picked up' },
];

const STEP_INDEX: Record<JobStatus, number> = {
  pending: 0,
  printing: 1,
  ready: 2,
  completed: 3,
  cancelled: -1,
};

export function TrackOrderView({
  shop,
  initialCode,
  sampleTokens,
  latestTrackedJob,
  onCodeChange,
}: TrackOrderViewProps) {
  const [inputCode, setInputCode] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<PublicTrackedJob | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem(SOUND_PREF_KEY);
      return stored === null ? true : stored === 'true';
    } catch {
      return true;
    }
  });
  const [readyAlertVisible, setReadyAlertVisible] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const previousStatusRef = useRef<{ token: string; status: JobStatus } | null>(null);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_PREF_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      if (next) {
        void unlockAudioContext();
      } else {
        setAutoplayBlocked(false);
      }
      return next;
    });
  };

  const triggerChime = async (markReadyBanner = false) => {
    const played = await playReadyChime();
    if (markReadyBanner) {
      setReadyAlertVisible(true);
      setAutoplayBlocked(!played);
    } else if (played) {
      setAutoplayBlocked(false);
    }
  };

  const performLookup = async (rawCode: string, fromUserGesture = false) => {
    const cleaned = rawCode.trim().toUpperCase();
    if (!cleaned) return;
    if (fromUserGesture && soundEnabled) {
      void unlockAudioContext();
    }
    setLoading(true);
    setError(null);
    setReadyAlertVisible(false);
    setAutoplayBlocked(false);
    try {
      const result = await trackOrderByCode(cleaned);
      previousStatusRef.current = { token: result.token, status: result.status };
      setOrder(result);
      onCodeChange(cleaned);
    } catch (err) {
      previousStatusRef.current = null;
      setOrder(null);
      setError(err instanceof Error ? err.message : 'Order not found.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode) {
      setInputCode(initialCode);
      void performLookup(initialCode);
    }
  }, [initialCode]);

  // Apply live SSE update and play audible chime when status transitions to Ready
  useEffect(() => {
    if (!latestTrackedJob || !order || latestTrackedJob.token !== order.token) {
      return;
    }

    const prev = previousStatusRef.current;
    const transitionedToReady =
      prev !== null &&
      prev.token === latestTrackedJob.token &&
      prev.status !== 'ready' &&
      latestTrackedJob.status === 'ready';

    previousStatusRef.current = {
      token: latestTrackedJob.token,
      status: latestTrackedJob.status,
    };

    if (
      latestTrackedJob.status !== order.status ||
      latestTrackedJob.updatedAt !== order.updatedAt ||
      latestTrackedJob.operatorNote !== order.operatorNote ||
      latestTrackedJob.paymentStatus !== order.paymentStatus
    ) {
      setOrder(latestTrackedJob);
    }

    if (transitionedToReady) {
      if (soundEnabled) {
        void triggerChime(true);
      } else {
        setReadyAlertVisible(true);
        setAutoplayBlocked(false);
      }
    } else if (latestTrackedJob.status !== 'ready') {
      setReadyAlertVisible(false);
      setAutoplayBlocked(false);
    }
  }, [latestTrackedJob, order, soundEnabled]);

  const activeStep = order ? STEP_INDEX[order.status] : -1;

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl text-balance">
            Track Pickup Status
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Enter the pickup token from your upload receipt to follow live printing progress.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle cursor-pointer"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                Sound On
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                Sound Muted
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void triggerChime(false)}
            className="whitespace-nowrap shrink-0 text-xs font-medium text-cobalt hover:underline cursor-pointer"
          >
            Test Chime
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void performLookup(inputCode, true);
        }}
        className="rounded-lg border border-line bg-surface p-5 space-y-3"
      >
        <label htmlFor="track-code-input" className="block text-xs font-medium text-ink-secondary">
          Pickup token
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              id="track-code-input"
              type="text"
              placeholder="e.g. K-102"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value.toUpperCase())}
              className="w-full rounded-md border border-line bg-canvas py-2.5 pl-9 pr-3 font-mono text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !inputCode.trim()}
            className="whitespace-nowrap shrink-0 rounded-md bg-cobalt px-5 py-2.5 text-sm font-medium text-white hover:bg-cobalt-hover disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Checking…' : 'Check Status'}
          </button>
        </div>

        {sampleTokens.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-ink-muted">
            <span>Recent tokens:</span>
            {sampleTokens.slice(0, 4).map((tok) => (
              <button
                key={tok}
                type="button"
                onClick={() => {
                  setInputCode(tok);
                  void performLookup(tok, true);
                }}
                className="font-mono font-medium text-cobalt hover:underline cursor-pointer"
              >
                {tok}
              </button>
            ))}
          </div>
        )}
      </form>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      {order && readyAlertVisible && order.status === 'ready' && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-[#166534]"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
            {autoplayBlocked
              ? `Order ${order.token} is ready — tap to play the pickup chime.`
              : `Order ${order.token} is ready for pickup at the counter.`}
          </span>
          <button
            type="button"
            onClick={() => void triggerChime(true)}
            className="whitespace-nowrap shrink-0 font-semibold text-[#15803D] hover:underline cursor-pointer"
          >
            {autoplayBlocked ? 'Play Alert' : 'Replay Chime'}
          </button>
        </div>
      )}

      {order && (
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="border-b border-line p-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-mono text-3xl font-semibold tracking-tight text-ink tabular-nums">
                {order.token}
              </p>
              <p className="mt-1 text-sm font-medium text-ink">{order.originalFileName}</p>
              <p className="mt-0.5 text-xs text-ink-muted">
                {order.customerName}
                <span aria-hidden="true" className="mx-1.5">·</span>
                Updated {formatRelativeTime(order.updatedAt)}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-sm font-semibold text-ink">
                {STATUS_LABELS[order.status]}
              </p>
              {order.status === 'ready' ? (
                <p className="mt-0.5 text-xs text-[#15803D]">
                  Ready for pickup at counter
                </p>
              ) : order.status === 'cancelled' ? (
                <p className="mt-0.5 text-xs text-[#B91C1C]">Order cancelled</p>
              ) : order.estimatedMinutes !== null && order.status !== 'completed' ? (
                <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                  Queue #{order.queuePosition ?? '—'} · Est. ~{order.estimatedMinutes} min
                </p>
              ) : null}
            </div>
          </div>

          {order.status !== 'cancelled' && (
            <div className="border-b border-line px-6 py-6">
              <ol className="grid grid-cols-4 gap-2">
                {PROGRESS_STEPS.map((step, idx) => {
                  const done = activeStep >= idx;
                  const isCurrent = activeStep === idx;
                  return (
                    <li key={step.status} className="flex flex-col items-center text-center">
                      <div
                        className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-mono font-medium transition-colors ${
                          done
                            ? 'border-cobalt bg-cobalt text-white'
                            : 'border-line-strong bg-surface text-ink-muted'
                        }`}
                      >
                        {done && !isCurrent ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          idx + 1
                        )}
                      </div>
                      <span
                        className={`mt-2 text-xs ${
                          isCurrent
                            ? 'font-semibold text-ink'
                            : done
                              ? 'text-ink-secondary'
                              : 'text-ink-muted'
                        }`}
                      >
                        {step.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          <div className="p-6 space-y-4">
            {order.operatorNote && (
              <div className="rounded-md bg-canvas px-4 py-3 text-xs text-ink">
                <span className="font-medium text-ink-secondary">Counter note: </span>
                {order.operatorNote}
              </div>
            )}

            <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-ink-muted">
                  {order.specs.template && order.specs.template !== 'standard'
                    ? 'Template'
                    : 'Color & sides'}
                </dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {order.specs.template && order.specs.template !== 'standard'
                    ? `${TEMPLATE_LABELS[order.specs.template]}${
                        order.specs.template === 'id_card_a4' && order.specs.idCardLayout
                          ? ` · ${ID_CARD_LAYOUT_LABELS[order.specs.idCardLayout]}${
                              order.specs.idCardFilter
                                ? ` · ${ID_CARD_FILTER_LABELS[order.specs.idCardFilter]}`
                                : ''
                            }`
                          : ''
                      }`
                    : `${
                        order.specs.colorMode === 'mixed'
                          ? `Mixed (${order.specs.colorPageRange || 'B&W'})`
                          : order.specs.colorMode === 'color'
                            ? 'Full color'
                            : 'Black & white'
                      } · ${order.specs.sides === 'double' ? '2-sided' : '1-sided'}`}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Paper</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {PAPER_SIZE_LABELS[order.specs.paperSize]} ·{' '}
                  {PAPER_STOCK_LABELS[order.specs.paperStock]}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Finishing</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {FINISHING_LABELS[order.specs.finishing]}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Priority & pickup</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {PRIORITY_LABELS[order.specs.priority ?? 'standard']} ·{' '}
                  {PICKUP_WINDOW_LABELS[order.specs.pickupWindow ?? 'asap']}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Payment</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {order.paymentStatus === 'paid' ? 'Paid' : 'Unpaid (pay at counter)'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Total</dt>
                <dd className="mt-0.5 font-mono font-semibold text-ink tabular-nums">
                  {formatMoney(order.pricing.totalAmount, order.pricing.currency)}
                  {(order.pricing.promoDiscount ?? 0) > 0 && (
                    <span className="ml-1.5 font-sans text-[11px] font-medium text-[#15803D]">
                      (Saved {formatMoney(order.pricing.promoDiscount, order.pricing.currency)})
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            {shop.upiId && order.paymentStatus === 'unpaid' && order.status !== 'cancelled' && (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-canvas p-4 sm:flex-row sm:items-center">
                <div className="shrink-0 rounded-md border border-line bg-white p-2">
                  <QrCodeGraphic
                    value={buildUpiPaymentUri(
                      shop.upiId,
                      shop.shopName,
                      order.pricing.totalAmount,
                      order.token
                    )}
                    size={96}
                    darkColor="#0D4B4B"
                    alt={`UPI QR code to pay ${formatMoney(order.pricing.totalAmount, order.pricing.currency)}`}
                  />
                </div>
                <div className="text-center sm:text-left">
                  <p className="text-sm font-semibold text-ink">
                    Pay {formatMoney(order.pricing.totalAmount, order.pricing.currency)} via UPI
                  </p>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Scan with GPay, PhonePe, Paytm, or BHIM. Show payment screen at the counter.
                  </p>
                  <p className="mt-1 font-mono text-xs text-ink-muted">{shop.upiId}</p>
                </div>
              </div>
            )}

            {order.filePurgedAt && (
              <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Your uploaded files were deleted for privacy after pickup.
              </p>
            )}

            <p className="border-t border-line pt-4 text-xs text-ink-muted">
              {shop.pickupInstructions} {shop.address && `· ${shop.address}`}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
