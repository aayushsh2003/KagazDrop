import { Printer, X } from 'lucide-react';
import type {
  PaymentStatus,
  PriceBreakdown,
  PrintSpecs,
  ShopSettings,
} from '../shared/types.ts';
import {
  FINISHING_LABELS,
  ID_CARD_FILTER_LABELS,
  ID_CARD_LAYOUT_LABELS,
  PAPER_SIZE_LABELS,
  PAPER_STOCK_LABELS,
  PICKUP_WINDOW_LABELS,
  PRIORITY_LABELS,
  TEMPLATE_LABELS,
} from '../shared/types.ts';
import { formatMoney } from '../shared/pricing.ts';
import { QrCodeGraphic } from './QrCodeGraphic.tsx';

export interface ReceiptData {
  token: string;
  customerName: string;
  originalFileName: string;
  createdAt: string;
  specs: PrintSpecs;
  pricing: PriceBreakdown;
  paymentStatus: PaymentStatus;
}

interface ReceiptPrintModalProps {
  shop: ShopSettings;
  receipt: ReceiptData;
  publicBaseUrl: string;
  onClose: () => void;
}

export function ReceiptPrintModal({
  shop,
  receipt,
  publicBaseUrl,
  onClose,
}: ReceiptPrintModalProps) {
  const trackUrl = `${publicBaseUrl}/?view=track&code=${encodeURIComponent(receipt.token)}`;
  const timestamp = new Date(receipt.createdAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Receipt for ${receipt.token}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-lg border border-line bg-surface shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Pickup Receipt</h2>
          <button
            type="button"
            aria-label="Close receipt preview"
            onClick={onClose}
            className="rounded-md p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="print-only-root max-h-[75vh] overflow-y-auto p-6 bg-white text-ink">
          <div className="text-center border-b border-dashed border-line-strong pb-4">
            <p className="font-display text-lg font-semibold text-ink">{shop.shopName}</p>
            {shop.address && <p className="mt-0.5 text-[11px] text-ink-muted">{shop.address}</p>}
            {shop.phone && <p className="text-[11px] text-ink-muted">{shop.phone}</p>}
            <p className="mt-3 text-[11px] text-ink-muted">Pickup token</p>
            <p className="font-mono text-3xl font-semibold tracking-tight text-ink tabular-nums">
              {receipt.token}
            </p>
            <p className="mt-1 font-mono text-[11px] text-ink-muted">{timestamp}</p>
          </div>

          <div className="py-4 space-y-2 text-xs border-b border-dashed border-line-strong">
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Customer</span>
              <span className="font-medium text-right truncate">{receipt.customerName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">File</span>
              <span className="font-medium text-right truncate max-w-[190px]">
                {receipt.originalFileName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Spec</span>
              <span className="text-right">
                {receipt.specs.template && receipt.specs.template !== 'standard'
                  ? `${TEMPLATE_LABELS[receipt.specs.template]}${
                      receipt.specs.template === 'id_card_a4' && receipt.specs.idCardLayout
                        ? ` · ${ID_CARD_LAYOUT_LABELS[receipt.specs.idCardLayout]}${
                            receipt.specs.idCardFilter
                              ? ` · ${ID_CARD_FILTER_LABELS[receipt.specs.idCardFilter]}`
                              : ''
                          }`
                        : ''
                    }`
                  : `${
                      receipt.specs.colorMode === 'mixed'
                        ? 'Mixed'
                        : receipt.specs.colorMode === 'color'
                          ? 'Color'
                          : 'B&W'
                    } · ${receipt.specs.sides === 'double' ? '2-sided' : '1-sided'} · ${
                      PAPER_SIZE_LABELS[receipt.specs.paperSize].split(' ')[0]
                    }`}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Stock</span>
              <span className="text-right">{PAPER_STOCK_LABELS[receipt.specs.paperStock]}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Finishing</span>
              <span className="text-right">{FINISHING_LABELS[receipt.specs.finishing]}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Volume</span>
              <span className="font-mono text-right tabular-nums">
                {receipt.specs.effectivePagesPerCopy}p × {receipt.specs.copies}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Priority</span>
              <span className="text-right font-medium">
                {PRIORITY_LABELS[receipt.specs.priority ?? 'standard']}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted">Pickup</span>
              <span className="text-right">
                {PICKUP_WINDOW_LABELS[receipt.specs.pickupWindow ?? 'asap']}
              </span>
            </div>
          </div>

          <dl className="py-4 space-y-1.5 text-xs border-b border-dashed border-line-strong">
            {receipt.pricing.templateFee && receipt.pricing.templateFee > 0 ? (
              <div className="flex justify-between">
                <dt className="text-ink-secondary">
                  Template ({receipt.specs.copies} sheet{receipt.specs.copies === 1 ? '' : 's'})
                </dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(receipt.pricing.templateFee, receipt.pricing.currency)}
                </dd>
              </div>
            ) : (
              <div className="flex justify-between">
                <dt className="text-ink-secondary">
                  Printing ({receipt.pricing.totalPrintedSides} sides)
                </dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(receipt.pricing.printingSubtotal, receipt.pricing.currency)}
                </dd>
              </div>
            )}
            {receipt.pricing.stockSubtotal > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Paper stock</dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(receipt.pricing.stockSubtotal, receipt.pricing.currency)}
                </dd>
              </div>
            )}
            {receipt.pricing.finishingSubtotal > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-secondary">{FINISHING_LABELS[receipt.specs.finishing]}</dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(receipt.pricing.finishingSubtotal, receipt.pricing.currency)}
                </dd>
              </div>
            )}
            {(receipt.pricing.expressFee ?? 0) > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Express rush fee</dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(receipt.pricing.expressFee, receipt.pricing.currency)}
                </dd>
              </div>
            )}
            {(receipt.pricing.promoDiscount ?? 0) > 0 && (
              <div className="flex justify-between text-[#15803D]">
                <dt>Promo ({receipt.pricing.promoCode})</dt>
                <dd className="font-mono tabular-nums">
                  −{formatMoney(receipt.pricing.promoDiscount, receipt.pricing.currency)}
                </dd>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-2.5 text-sm font-semibold text-ink">
              <dt>Total</dt>
              <dd className="font-mono text-base tabular-nums">
                {formatMoney(receipt.pricing.totalAmount, receipt.pricing.currency)}
              </dd>
            </div>
            <div className="flex justify-between text-[11px] text-ink-muted">
              <dt>Payment status</dt>
              <dd className="font-medium text-ink">
                {receipt.paymentStatus === 'paid' ? 'Paid' : 'Due at counter'}
              </dd>
            </div>
          </dl>

          <div className="pt-4 flex flex-col items-center text-center">
            <QrCodeGraphic
              value={trackUrl}
              size={108}
              darkColor="#0D4B4B"
              alt={`QR code to track ${receipt.token}`}
            />
            <p className="mt-2 text-[11px] text-ink-muted">
              Scan to track live status · {shop.hours}
            </p>
            {shop.upiId && (
              <p className="mt-1 font-mono text-[10px] text-ink-muted">
                UPI: {shop.upiId}
              </p>
            )}
          </div>
        </div>

        <div className="no-print flex items-center justify-end gap-2 border-t border-line bg-canvas px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-4 py-2 text-xs font-medium text-white hover:bg-cobalt-hover cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print Receipt
          </button>
        </div>
      </div>
    </div>
  );
}
