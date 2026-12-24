import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import type { PromoCode, ShopSettings } from '../shared/types.ts';
import { calculatePrintPrice, formatMoney } from '../shared/pricing.ts';

interface PricingViewProps {
  shop: ShopSettings;
  onSave: (settings: ShopSettings) => Promise<ShopSettings>;
}

export function PricingView({ shop, onSave }: PricingViewProps) {
  const [draft, setDraft] = useState<ShopSettings>(shop);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoDesc, setNewPromoDesc] = useState('');
  const [newPromoPct, setNewPromoPct] = useState(10);
  const [newPromoMinSheets, setNewPromoMinSheets] = useState(1);

  useEffect(() => {
    setDraft(shop);
  }, [shop]);

  const sampleQuotes = useMemo(() => {
    const bwDoc = calculatePrintPrice(
      {
        colorMode: 'bw',
        sides: 'double',
        paperSize: 'A4',
        paperStock: 'standard_80',
        finishing: 'staple',
        copies: 1,
        effectivePagesPerCopy: 10,
      },
      draft.pricing
    );
    const colorDeck = calculatePrintPrice(
      {
        colorMode: 'color',
        sides: 'single',
        paperSize: 'A4',
        paperStock: 'heavy_120',
        finishing: 'spiral',
        copies: 1,
        effectivePagesPerCopy: 12,
      },
      draft.pricing
    );
    const poster = calculatePrintPrice(
      {
        colorMode: 'color',
        sides: 'single',
        paperSize: 'A3',
        paperStock: 'glossy_photo',
        finishing: 'none',
        copies: 2,
        effectivePagesPerCopy: 1,
      },
      draft.pricing
    );
    return { bwDoc, colorDeck, poster };
  }, [draft.pricing]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await onSave(draft);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2400);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save shop settings.');
    } finally {
      setSaving(false);
    }
  };

  const updatePricing = (patch: Partial<ShopSettings['pricing']>) => {
    setDraft((prev) => ({
      ...prev,
      pricing: { ...prev.pricing, ...patch },
    }));
  };

  const handleAddPromo = () => {
    const cleaned = newPromoCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleaned.length < 2) return;
    if ((draft.pricing.promoCodes ?? []).some((p) => p.code === cleaned)) return;
    const created: PromoCode = {
      code: cleaned,
      description: newPromoDesc.trim() || `${newPromoPct}% discount`,
      discountPct: Math.max(1, Math.min(80, Number(newPromoPct) || 10)),
      minSheets: Math.max(1, Math.floor(Number(newPromoMinSheets) || 1)),
      active: true,
    };
    updatePricing({ promoCodes: [...(draft.pricing.promoCodes ?? []), created] });
    setNewPromoCode('');
    setNewPromoDesc('');
    setNewPromoPct(10);
    setNewPromoMinSheets(1);
  };

  const handleTogglePromo = (code: string) => {
    updatePricing({
      promoCodes: (draft.pricing.promoCodes ?? []).map((p) =>
        p.code === code ? { ...p, active: !p.active } : p
      ),
    });
  };

  const handleDeletePromo = (code: string) => {
    updatePricing({
      promoCodes: (draft.pricing.promoCodes ?? []).filter((p) => p.code !== code),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl text-balance">
            Pricing & Shop Details
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Changes apply immediately to new customer uploads and the printed counter QR standee.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {saved && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Settings saved
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="whitespace-nowrap shrink-0 rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white hover:bg-cobalt-hover disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Shop Identity */}
          <section className="rounded-lg border border-line bg-surface p-6 space-y-4">
            <h2 className="text-base font-semibold text-ink">Shop identity & standee</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="shop-name" className="block text-xs font-medium text-ink-secondary">
                  Shop name
                </label>
                <input
                  id="shop-name"
                  type="text"
                  required
                  value={draft.shopName}
                  onChange={(e) => setDraft({ ...draft, shopName: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="token-prefix" className="block text-xs font-medium text-ink-secondary">
                  Pickup token prefix
                </label>
                <input
                  id="token-prefix"
                  type="text"
                  maxLength={4}
                  value={draft.tokenPrefix}
                  onChange={(e) => setDraft({ ...draft, tokenPrefix: e.target.value.toUpperCase() })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="shop-tagline" className="block text-xs font-medium text-ink-secondary">
                  Standee subtitle
                </label>
                <input
                  id="shop-tagline"
                  type="text"
                  value={draft.tagline}
                  onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="shop-address" className="block text-xs font-medium text-ink-secondary">
                  Address / counter location
                </label>
                <input
                  id="shop-address"
                  type="text"
                  value={draft.address}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="shop-hours" className="block text-xs font-medium text-ink-secondary">
                  Opening hours
                </label>
                <input
                  id="shop-hours"
                  type="text"
                  value={draft.hours}
                  onChange={(e) => setDraft({ ...draft, hours: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="shop-phone" className="block text-xs font-medium text-ink-secondary">
                  Phone number
                </label>
                <input
                  id="shop-phone"
                  type="text"
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="shop-wifi" className="block text-xs font-medium text-ink-secondary">
                  Shop Wi-Fi note (optional)
                </label>
                <input
                  id="shop-wifi"
                  type="text"
                  value={draft.wifiNote}
                  onChange={(e) => setDraft({ ...draft, wifiNote: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="shop-upi" className="block text-xs font-medium text-ink-secondary">
                  UPI ID for instant GPay / PhonePe / Paytm QR (optional)
                </label>
                <input
                  id="shop-upi"
                  type="text"
                  placeholder="yourshop@okaxis"
                  value={draft.upiId ?? ''}
                  onChange={(e) => setDraft({ ...draft, upiId: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="pickup-instructions" className="block text-xs font-medium text-ink-secondary">
                  Pickup instructions
                </label>
                <input
                  id="pickup-instructions"
                  type="text"
                  value={draft.pickupInstructions}
                  onChange={(e) => setDraft({ ...draft, pickupInstructions: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="base-url-override" className="block text-xs font-medium text-ink-secondary">
                  Custom QR base URL (leave blank to use the live app URL)
                </label>
                <input
                  id="base-url-override"
                  type="url"
                  placeholder="https://print.yourshop.com"
                  value={draft.publicBaseUrlOverride}
                  onChange={(e) => setDraft({ ...draft, publicBaseUrlOverride: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div className="sm:col-span-2 rounded-lg border border-line bg-canvas px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-ink">
                    Auto-delete customer files after pickup
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    Protects Aadhaar, PAN, and personal documents by removing uploaded files when orders are marked Completed. Billing totals stay saved.
                  </p>
                </div>
                <input
                  id="auto-delete-toggle"
                  type="checkbox"
                  checked={Boolean(draft.autoDeleteAfterPickup)}
                  onChange={(e) =>
                    setDraft({ ...draft, autoDeleteAfterPickup: e.target.checked })
                  }
                  className="h-4 w-4 shrink-0 accent-cobalt cursor-pointer"
                />
              </div>
            </div>
          </section>

          {/* Pricing Rates */}
          <section className="rounded-lg border border-line bg-surface p-6 space-y-5">
            <h2 className="text-base font-semibold text-ink">Print rates & finishing fees</h2>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <label htmlFor="currency" className="block text-xs font-medium text-ink-secondary">
                  Currency
                </label>
                <select
                  id="currency"
                  value={draft.pricing.currency}
                  onChange={(e) => updatePricing({ currency: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-cobalt focus:bg-surface"
                >
                  <option value="₹">₹ (INR)</option>
                  <option value="$">$ (USD)</option>
                  <option value="€">€ (EUR)</option>
                  <option value="£">£ (GBP)</option>
                </select>
              </div>
              <div>
                <label htmlFor="bw-rate" className="block text-xs font-medium text-ink-secondary">
                  B&W per page
                </label>
                <input
                  id="bw-rate"
                  type="number"
                  min={0.01}
                  step={0.01}
                  value={draft.pricing.bwPerPage}
                  onChange={(e) => updatePricing({ bwPerPage: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="color-rate" className="block text-xs font-medium text-ink-secondary">
                  Color per page
                </label>
                <input
                  id="color-rate"
                  type="number"
                  min={0.01}
                  step={0.01}
                  value={draft.pricing.colorPerPage}
                  onChange={(e) => updatePricing({ colorPerPage: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="duplex-pct" className="block text-xs font-medium text-ink-secondary">
                  2-sided discount %
                </label>
                <input
                  id="duplex-pct"
                  type="number"
                  min={0}
                  max={60}
                  step={1}
                  value={draft.pricing.duplexDiscountPct}
                  onChange={(e) => updatePricing({ duplexDiscountPct: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
            </div>

            <div className="border-t border-line pt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="a3-mult" className="block text-xs font-medium text-ink-secondary">
                  A3 size multiplier
                </label>
                <input
                  id="a3-mult"
                  type="number"
                  min={0.5}
                  step={0.05}
                  value={draft.pricing.sizeMultipliers.A3}
                  onChange={(e) =>
                    updatePricing({
                      sizeMultipliers: {
                        ...draft.pricing.sizeMultipliers,
                        A3: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="heavy-stock" className="block text-xs font-medium text-ink-secondary">
                  Bond 100 gsm / sheet
                </label>
                <input
                  id="heavy-stock"
                  type="number"
                  min={0}
                  step={0.05}
                  value={draft.pricing.stockSurcharges.heavy_120}
                  onChange={(e) =>
                    updatePricing({
                      stockSurcharges: {
                        ...draft.pricing.stockSurcharges,
                        heavy_120: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="glossy-stock" className="block text-xs font-medium text-ink-secondary">
                  Glossy photo / sheet
                </label>
                <input
                  id="glossy-stock"
                  type="number"
                  min={0}
                  step={0.05}
                  value={draft.pricing.stockSurcharges.glossy_photo}
                  onChange={(e) =>
                    updatePricing({
                      stockSurcharges: {
                        ...draft.pricing.stockSurcharges,
                        glossy_photo: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
            </div>

            <div className="border-t border-line pt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <label htmlFor="fee-staple" className="block text-xs font-medium text-ink-secondary">
                  Staple / copy
                </label>
                <input
                  id="fee-staple"
                  type="number"
                  min={0}
                  step={0.1}
                  value={draft.pricing.finishingFees.staple}
                  onChange={(e) =>
                    updatePricing({
                      finishingFees: {
                        ...draft.pricing.finishingFees,
                        staple: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="fee-spiral" className="block text-xs font-medium text-ink-secondary">
                  Spiral bind / copy
                </label>
                <input
                  id="fee-spiral"
                  type="number"
                  min={0}
                  step={0.25}
                  value={draft.pricing.finishingFees.spiral}
                  onChange={(e) =>
                    updatePricing({
                      finishingFees: {
                        ...draft.pricing.finishingFees,
                        spiral: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="fee-laminate" className="block text-xs font-medium text-ink-secondary">
                  Laminate / sheet
                </label>
                <input
                  id="fee-laminate"
                  type="number"
                  min={0}
                  step={0.1}
                  value={draft.pricing.finishingFees.laminate}
                  onChange={(e) =>
                    updatePricing({
                      finishingFees: {
                        ...draft.pricing.finishingFees,
                        laminate: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="eta-minutes" className="block text-xs font-medium text-ink-secondary">
                  Est. mins / job
                </label>
                <input
                  id="eta-minutes"
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  value={draft.pricing.estimatedMinutesPerJob}
                  onChange={(e) =>
                    updatePricing({ estimatedMinutesPerJob: Number(e.target.value) })
                  }
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="express-fee" className="block text-xs font-medium text-ink-secondary">
                  Express rush fee
                </label>
                <input
                  id="express-fee"
                  type="number"
                  min={0}
                  max={200}
                  step={1}
                  value={draft.pricing.expressFee ?? 0}
                  onChange={(e) => updatePricing({ expressFee: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="id-card-fee" className="block text-xs font-medium text-ink-secondary">
                  ID Card A4 / sheet
                </label>
                <input
                  id="id-card-fee"
                  type="number"
                  min={0}
                  max={500}
                  step={1}
                  value={draft.pricing.idCardSheetFee ?? 20}
                  onChange={(e) => updatePricing({ idCardSheetFee: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
              <div>
                <label htmlFor="passport-fee" className="block text-xs font-medium text-ink-secondary">
                  Passport 8-up / sheet
                </label>
                <input
                  id="passport-fee"
                  type="number"
                  min={0}
                  max={500}
                  step={1}
                  value={draft.pricing.passportSheetFee ?? 60}
                  onChange={(e) => updatePricing({ passportSheetFee: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink tabular-nums focus:border-cobalt focus:bg-surface"
                />
              </div>
            </div>
          </section>

          {/* Promo codes management */}
          <section className="rounded-lg border border-line bg-surface p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-ink">Promo & discount codes</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Customers can enter active codes on the upload screen. Click Save Settings to publish changes.
              </p>
            </div>

            <div className="divide-y divide-line border border-line rounded-md">
              {(draft.pricing.promoCodes ?? []).length === 0 ? (
                <p className="px-4 py-5 text-xs text-ink-muted text-center">
                  No promo codes configured.
                </p>
              ) : (
                (draft.pricing.promoCodes ?? []).map((promo) => (
                  <div
                    key={promo.code}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-ink">{promo.code}</span>
                      <span aria-hidden="true" className="mx-2 text-ink-muted">·</span>
                      <span className="text-ink-secondary tabular-nums">
                        {promo.discountPct}% off
                      </span>
                      <span aria-hidden="true" className="mx-2 text-ink-muted">·</span>
                      <span className="text-ink-muted tabular-nums">
                        Min {promo.minSheets} sheets
                      </span>
                      {promo.description && (
                        <p className="mt-0.5 text-[11px] text-ink-muted">{promo.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleTogglePromo(promo.code)}
                        className={`font-medium cursor-pointer ${
                          promo.active ? 'text-[#15803D]' : 'text-ink-muted'
                        }`}
                      >
                        {promo.active ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${promo.code}`}
                        onClick={() => handleDeletePromo(promo.code)}
                        className="text-ink-muted hover:text-[#B91C1C] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 items-end pt-1">
              <div className="col-span-1">
                <label htmlFor="new-promo-code" className="block text-[11px] font-medium text-ink-secondary">
                  Code
                </label>
                <input
                  id="new-promo-code"
                  type="text"
                  placeholder="WELCOME5"
                  value={newPromoCode}
                  onChange={(e) => setNewPromoCode(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </div>
              <div className="col-span-1">
                <label htmlFor="new-promo-desc" className="block text-[11px] font-medium text-ink-secondary">
                  Label
                </label>
                <input
                  id="new-promo-desc"
                  type="text"
                  placeholder="First order"
                  value={newPromoDesc}
                  onChange={(e) => setNewPromoDesc(e.target.value)}
                  className="mt-1 w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
                />
              </div>
              <div>
                <label htmlFor="new-promo-pct" className="block text-[11px] font-medium text-ink-secondary">
                  Off %
                </label>
                <input
                  id="new-promo-pct"
                  type="number"
                  min={1}
                  max={80}
                  value={newPromoPct}
                  onChange={(e) => setNewPromoPct(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="new-promo-min" className="block text-[11px] font-medium text-ink-secondary">
                  Min sheets
                </label>
                <input
                  id="new-promo-min"
                  type="number"
                  min={1}
                  max={1000}
                  value={newPromoMinSheets}
                  onChange={(e) => setNewPromoMinSheets(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={handleAddPromo}
                className="inline-flex items-center justify-center gap-1 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer col-span-2 sm:col-span-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add
              </button>
            </div>
          </section>
        </div>

        {/* Side live quote preview + paper stock visual */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            {imgError ? (
              <div className="flex h-44 items-center justify-center bg-surface-subtle text-xs text-ink-muted">
                75 gsm · Bond 100 gsm · Glossy photo
              </div>
            ) : (
              <img
                src="/src/assets/images/indian_paper_swatches_1798106605065.jpg"
                alt="Copier paper, bond resume stock, glossy photo sheet, lamination pouch, and spiral binding coils"
                className="h-44 w-full object-cover"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
              />
            )}
            <div className="p-5 space-y-3">
              <h2 className="text-sm font-semibold text-ink">Live sample quotes</h2>
              <p className="text-xs text-ink-muted">
                Preview how rate edits affect typical walk-in orders.
              </p>
              <dl className="divide-y divide-line text-xs pt-1">
                <div className="flex items-center justify-between py-2.5">
                  <div>
                    <dt className="font-medium text-ink">10p assignment notes</dt>
                    <dd className="text-ink-muted">A4 · Front &amp; back · Stapled</dd>
                  </div>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatMoney(sampleQuotes.bwDoc.totalAmount, draft.pricing.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <div>
                    <dt className="font-medium text-ink">12p college project</dt>
                    <dd className="text-ink-muted">Color · Bond 100 gsm · Spiral bound</dd>
                  </div>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatMoney(sampleQuotes.colorDeck.totalAmount, draft.pricing.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <div>
                    <dt className="font-medium text-ink">2× A3 fest posters</dt>
                    <dd className="text-ink-muted">Color · Glossy photo stock</dd>
                  </div>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatMoney(sampleQuotes.poster.totalAmount, draft.pricing.currency)}
                  </span>
                </div>
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}
