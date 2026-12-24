import { useMemo, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import type { PrintJob, ShopSettings } from '../shared/types.ts';
import { exportJobsToCsv, formatMoney } from '../shared/pricing.ts';

interface DailySummaryPanelProps {
  jobs: PrintJob[];
  shop: ShopSettings;
  onClose: () => void;
}

type RangeKey = 'today' | 'yesterday' | 'all';

function isSameLocalDay(iso: string, target: Date): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === target.getFullYear() &&
    d.getMonth() === target.getMonth() &&
    d.getDate() === target.getDate()
  );
}

export function DailySummaryPanel({ jobs, shop, onClose }: DailySummaryPanelProps) {
  const [range, setRange] = useState<RangeKey>('today');

  const scopedJobs = useMemo(() => {
    if (range === 'all') return jobs;
    const target = new Date();
    if (range === 'yesterday') target.setDate(target.getDate() - 1);
    return jobs.filter((j) => isSameLocalDay(j.createdAt, target));
  }, [jobs, range]);

  const summary = useMemo(() => {
    const nonCancelled = scopedJobs.filter((j) => j.status !== 'cancelled');
    const paidJobs = nonCancelled.filter((j) => j.paymentStatus === 'paid');
    const unpaidJobs = nonCancelled.filter((j) => j.paymentStatus !== 'paid');

    let cashTotal = 0;
    let cashCount = 0;
    let upiTotal = 0;
    let upiCount = 0;
    let otherTotal = 0;
    let otherCount = 0;

    for (const j of paidJobs) {
      const ch = j.paymentChannel ?? (j.paymentMethod === 'prepaid_ref' ? 'upi' : 'cash');
      if (ch === 'upi') {
        upiTotal += j.pricing.totalAmount;
        upiCount += 1;
      } else if (ch === 'cash') {
        cashTotal += j.pricing.totalAmount;
        cashCount += 1;
      } else {
        otherTotal += j.pricing.totalAmount;
        otherCount += 1;
      }
    }

    const totalCollected = cashTotal + upiTotal + otherTotal;
    const unpaidTotal = unpaidJobs.reduce((sum, j) => sum + j.pricing.totalAmount, 0);
    const completedCount = scopedJobs.filter((j) => j.status === 'completed').length;
    const cancelledCount = scopedJobs.filter((j) => j.status === 'cancelled').length;
    const sheetsPrinted = nonCancelled.reduce((sum, j) => sum + j.pricing.sheetsNeeded, 0);
    const upiPct = totalCollected > 0 ? Math.round((upiTotal / totalCollected) * 100) : 0;
    const cashPct = totalCollected > 0 ? Math.round((cashTotal / totalCollected) * 100) : 0;

    return {
      paidJobs,
      totalCollected,
      cashTotal,
      cashCount,
      upiTotal,
      upiCount,
      otherTotal,
      otherCount,
      unpaidTotal,
      unpaidCount: unpaidJobs.length,
      completedCount,
      cancelledCount,
      sheetsPrinted,
      upiPct,
      cashPct,
    };
  }, [scopedJobs]);

  const currency = shop.pricing.currency;

  return (
    <section
      aria-label="Daily cash and UPI closing summary"
      className="no-print rounded-lg border border-line bg-surface p-5 space-y-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-ink">Daily Closing Summary</h2>
          <p className="text-xs text-ink-muted">
            Cash vs UPI collection tally and sheet volume for counter reconciliation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md bg-surface-subtle p-1">
            {(
              [
                { value: 'today' as RangeKey, label: 'Today' },
                { value: 'yesterday' as RangeKey, label: 'Yesterday' },
                { value: 'all' as RangeKey, label: 'All Time' },
              ]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  range === opt.value
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={scopedJobs.length === 0}
            onClick={() => exportJobsToCsv(scopedJobs)}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-40 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
            Export Ledger
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close daily summary"
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Metrics row */}
      <div className="grid grid-cols-2 divide-x divide-y divide-line rounded-lg border border-line bg-canvas lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4">
          <p className="text-xs text-ink-muted">Total Collected</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink tabular-nums">
            {formatMoney(summary.totalCollected, currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-secondary tabular-nums">
            {summary.paidJobs.length} paid orders
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-muted">UPI Received</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#0F6E6E] tabular-nums">
            {formatMoney(summary.upiTotal, currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-secondary tabular-nums">
            {summary.upiCount} orders ({summary.upiPct}%)
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-muted">Cash in Drawer</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {formatMoney(summary.cashTotal, currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-secondary tabular-nums">
            {summary.cashCount} orders ({summary.cashPct}%)
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-muted">Unpaid Due</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink tabular-nums">
            {formatMoney(summary.unpaidTotal, currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-secondary tabular-nums">
            {summary.unpaidCount} pending · {summary.sheetsPrinted} sheets
          </p>
        </div>
      </div>

      {/* Visual Cash vs UPI Ratio Bar */}
      {summary.totalCollected > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#0F6E6E] tabular-nums">
              UPI · {summary.upiPct}%
            </span>
            <span className="text-ink-muted tabular-nums">
              Completed: {summary.completedCount} · Cancelled: {summary.cancelledCount}
            </span>
            <span className="font-medium text-[#B45309] tabular-nums">
              Cash · {summary.cashPct}%
            </span>
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
            <div
              className="h-full bg-[#0F6E6E] transition-all"
              style={{ width: `${summary.upiPct}%` }}
            />
            <div
              className="h-full bg-[#D97706] transition-all"
              style={{ width: `${summary.cashPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Paid orders mini ledger */}
      {summary.paidJobs.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle/60 text-ink-muted">
              <tr>
                <th className="py-2 px-3 font-medium">Token</th>
                <th className="py-2 px-3 font-medium">Customer</th>
                <th className="py-2 px-3 font-medium">Channel</th>
                <th className="py-2 px-3 font-medium">Reference</th>
                <th className="py-2 px-3 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {summary.paidJobs.slice(0, 12).map((j) => {
                const ch = j.paymentChannel ?? (j.paymentMethod === 'prepaid_ref' ? 'upi' : 'cash');
                return (
                  <tr key={j.id}>
                    <td className="py-2 px-3 font-mono font-medium text-ink">{j.token}</td>
                    <td className="py-2 px-3 text-ink-secondary">{j.customerName}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`font-medium ${
                          ch === 'upi' ? 'text-[#0F6E6E]' : 'text-[#B45309]'
                        }`}
                      >
                        {ch === 'upi' ? 'UPI' : ch === 'cash' ? 'Cash' : 'Other'}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono text-ink-muted">
                      {j.paymentRef || '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-medium text-ink tabular-nums">
                      {formatMoney(j.pricing.totalAmount, j.pricing.currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-ink-muted">
          No paid orders recorded in this period yet.
        </p>
      )}
    </section>
  );
}
