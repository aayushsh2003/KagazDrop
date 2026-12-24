import { useState } from 'react';
import { Check, Copy, Download, Printer } from 'lucide-react';
import type { ShopSettings } from '../shared/types.ts';
import { formatMoney } from '../shared/pricing.ts';
import { downloadQrPng, downloadQrSvg, QrCodeGraphic } from './QrCodeGraphic.tsx';

interface CounterQrViewProps {
  shop: ShopSettings;
  uploadUrl: string;
  onNavigateUpload: () => void;
  onNavigatePricing: () => void;
}

export function CounterQrView({
  shop,
  uploadUrl,
  onNavigateUpload,
  onNavigatePricing,
}: CounterQrViewProps) {
  const [copied, setCopied] = useState(false);
  const [imgError, setImgError] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(uploadUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const input = document.createElement('input');
      input.value = uploadUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl text-balance">
            Counter QR Standee
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Print this sheet for your Xerox counter so customers can send files directly without WhatsApp or USB drives.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-hover cursor-pointer"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Standee
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Printable Standee Preview */}
        <div className="lg:col-span-7 print-only-root">
          <article className="h-full flex flex-col justify-between overflow-hidden rounded-xl border border-line bg-surface text-center">
            <div className="bg-masthead px-8 py-7 text-white">
              <p className="font-display text-base font-semibold text-[#FDE68A] tracking-tight">
                {shop.shopName}
              </p>
              <h2 className="mt-1.5 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white text-balance">
                Scan to Print Instantly
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-[#D5E6E6]">
                {shop.tagline}
              </p>
            </div>

            <div className="px-8 py-8 flex flex-col items-center">
              <div className="rounded-xl border border-line bg-white p-5">
                <QrCodeGraphic
                  value={uploadUrl}
                  size={232}
                  darkColor="#0D4B4B"
                  alt={`QR code to upload print files to ${shop.shopName}`}
                />
              </div>
              <p className="mt-4 max-w-sm break-all font-mono text-xs text-ink-muted">
                {uploadUrl}
              </p>
              {shop.upiId && (
                <p className="mt-2 text-xs text-ink-secondary">
                  UPI accepted: <span className="font-mono font-medium text-ink">{shop.upiId}</span>
                </p>
              )}
            </div>

            <div className="px-8 pb-6">
              <div className="grid grid-cols-1 gap-4 border-t border-line pt-6 text-left sm:grid-cols-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-cobalt">01.</p>
                  <p className="mt-1 text-sm font-medium text-ink">Scan with phone</p>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Use Google Lens, camera, or any QR app — no install required.
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xs font-semibold text-cobalt">02.</p>
                  <p className="mt-1 text-sm font-medium text-ink">Upload PDF / photos</p>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Choose B&W or colour, single or front &amp; back, copies, and binding.
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xs font-semibold text-cobalt">03.</p>
                  <p className="mt-1 text-sm font-medium text-ink">Collect by token</p>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Pay via UPI or cash and show your token when status reads Ready.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-xs text-ink-muted">
                <span>{shop.hours}</span>
                <span className="tabular-nums">
                  B&amp;W {formatMoney(shop.pricing.bwPerPage, shop.pricing.currency)}/p
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  Color {formatMoney(shop.pricing.colorPerPage, shop.pricing.currency)}/p
                </span>
                {shop.wifiNote && <span>{shop.wifiNote}</span>}
              </div>
            </div>
          </article>
        </div>

        {/* Side actions & Indian print counter photo */}
        <div className="no-print lg:col-span-5 flex flex-col gap-6">
          <div className="rounded-xl border border-line bg-surface p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-ink">Share &amp; export</h2>
              <p className="mt-1 text-xs text-ink-secondary">
                Customers who scan this code land directly on your mobile upload page.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="upload-url-field" className="block text-xs font-medium text-ink-secondary">
                Customer upload link
              </label>
              <div className="flex gap-2">
                <input
                  id="upload-url-field"
                  type="text"
                  readOnly
                  value={uploadUrl}
                  className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => downloadQrPng(uploadUrl, 'kagazdrop-counter-qr.png')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => downloadQrSvg(uploadUrl, 'kagazdrop-counter-qr.svg')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download SVG
              </button>
            </div>

            <div className="border-t border-line pt-4 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={onNavigateUpload}
                className="text-xs font-medium text-cobalt hover:underline cursor-pointer"
              >
                Open customer upload screen
              </button>
              <button
                type="button"
                onClick={onNavigatePricing}
                className="text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                Edit shop details &amp; UPI
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[220px] overflow-hidden rounded-xl border border-line bg-surface">
            {imgError ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center bg-surface-subtle p-6 text-center">
                <p className="font-display text-sm font-semibold text-ink">{shop.shopName}</p>
                <p className="mt-1 text-xs text-ink-muted">{shop.address}</p>
              </div>
            ) : (
              <img
                src="/src/assets/images/indian_print_counter_1798106602202.jpg"
                alt="Modern Indian print and Xerox counter with A4 paper reams and spiral-bound copies"
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
