import { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type {
  AppView,
  JobStatus,
  PaymentChannel,
  PaymentStatus,
  PrintJob,
  PublicTrackedJob,
  ShopSettings,
} from './shared/types.ts';
import {
  batchUpdateJobs,
  deletePrintJob,
  fetchConfig,
  fetchJobs,
  fetchShop,
  purgeJobFiles,
  reprintPrintJob,
  updatePrintJob,
  updateShop,
} from './lib/api.ts';
import { applyRouteSeo } from './lib/seo.ts';
import { QueueView } from './components/QueueView.tsx';
import { CounterQrView } from './components/CounterQrView.tsx';
import { CustomerUploadView } from './components/CustomerUploadView.tsx';
import { TrackOrderView } from './components/TrackOrderView.tsx';
import { PricingView } from './components/PricingView.tsx';

function readInitialRoute(): { view: AppView; trackCode: string } {
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get('view');
  const code = (params.get('code') ?? '').trim().toUpperCase();
  if (rawView === 'upload' || rawView === 'qr' || rawView === 'track' || rawView === 'pricing') {
    return { view: rawView, trackCode: code };
  }
  return { view: 'queue', trackCode: code };
}

const FALLBACK_SHOP: ShopSettings = {
  shopName: 'KagazDrop Print Centre',
  tagline: 'Scan the QR, send PDFs or WhatsApp files, and collect at the counter — no USB or cable needed.',
  address: 'Shop 12, FC Road, Near Fergusson Gate, Pune',
  phone: '+91 98204 51234',
  hours: 'Mon–Sun · 8:30 AM – 9:30 PM',
  wifiNote: 'Shop Wi-Fi: KagazDrop-Guest',
  upiId: 'kagazdrop@okaxis',
  pickupInstructions: 'Show your token number at the Xerox counter once status reads Ready.',
  tokenPrefix: 'K',
  nextTokenNumber: 101,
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
    sizeMultipliers: { A4: 1, Letter: 1, A3: 2 },
    stockSurcharges: { standard_80: 0, heavy_120: 3, glossy_photo: 25 },
    finishingFees: { none: 0, staple: 2, spiral: 35, laminate: 20 },
    estimatedMinutesPerJob: 3,
    promoCodes: [],
  },
};

const NAV_ITEMS: { view: AppView; label: string }[] = [
  { view: 'queue', label: 'Queue' },
  { view: 'qr', label: 'Counter QR' },
  { view: 'track', label: 'Track Order' },
  { view: 'pricing', label: 'Pricing' },
];

export default function App() {
  const initialRoute = useMemo(() => readInitialRoute(), []);
  const [view, setView] = useState<AppView>(initialRoute.view);
  const [trackCode, setTrackCode] = useState<string>(initialRoute.trackCode);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [shop, setShop] = useState<ShopSettings>(FALLBACK_SHOP);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [appUrl, setAppUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [latestTrackedJob, setLatestTrackedJob] = useState<PublicTrackedJob | null>(null);

  const navigate = useCallback((nextView: AppView, code = '') => {
    setView(nextView);
    setMobileMenuOpen(false);
    if (nextView === 'track' && code) {
      setTrackCode(code.toUpperCase());
    }
    const params = new URLSearchParams();
    if (nextView !== 'queue') params.set('view', nextView);
    if (nextView === 'track' && code) params.set('code', code.toUpperCase());
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Keep SEO title, description, canonical URL, and robots policy synced with active view
  useEffect(() => {
    applyRouteSeo(view, Boolean(trackCode));
  }, [view, trackCode]);

  // Load initial shop settings, app config, and print queue
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    Promise.all([fetchConfig(), fetchShop(), fetchJobs()])
      .then(([cfg, shopData, jobsData]) => {
        if (!active) return;
        setAppUrl(cfg.appUrl);
        setShop(shopData);
        setJobs(jobsData);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to connect to print server.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Real-time Server-Sent Events subscription across tabs and phones
  useEffect(() => {
    const source = new EventSource('/api/events');

    source.addEventListener('job:created', (event) => {
      try {
        const job = JSON.parse((event as MessageEvent).data) as PrintJob;
        setJobs((prev) => {
          if (prev.some((j) => j.id === job.id)) return prev;
          return [job, ...prev];
        });
      } catch {
        // ignore malformed event
      }
    });

    source.addEventListener('job:updated', (event) => {
      try {
        const updated = JSON.parse((event as MessageEvent).data) as PrintJob;
        setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      } catch {
        // ignore malformed event
      }
    });

    source.addEventListener('job:tracked', (event) => {
      try {
        const tracked = JSON.parse((event as MessageEvent).data) as PublicTrackedJob;
        setLatestTrackedJob(tracked);
      } catch {
        // ignore malformed event
      }
    });

    source.addEventListener('job:deleted', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { id: string };
        setJobs((prev) => prev.filter((j) => j.id !== payload.id));
      } catch {
        // ignore malformed event
      }
    });

    source.addEventListener('shop:updated', (event) => {
      try {
        const nextShop = JSON.parse((event as MessageEvent).data) as ShopSettings;
        setShop(nextShop);
      } catch {
        // ignore malformed event
      }
    });

    return () => {
      source.close();
    };
  }, []);

  const publicBaseUrl = useMemo(() => {
    const override = shop.publicBaseUrlOverride.trim();
    if (override) return override.replace(/\/$/, '');
    if (appUrl) return appUrl.replace(/\/$/, '');
    return window.location.origin;
  }, [shop.publicBaseUrlOverride, appUrl]);

  const uploadUrl = `${publicBaseUrl}/?view=upload`;

  const handleUpdateJob = useCallback(
    async (
      id: string,
      patch: {
        status?: JobStatus;
        paymentStatus?: PaymentStatus;
        paymentChannel?: PaymentChannel;
        operatorNote?: string;
      }
    ) => {
      const updated = await updatePrintJob(id, patch);
      setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
    },
    []
  );

  const handleBatchUpdateJobs = useCallback(
    async (
      ids: string[],
      patch: {
        status?: JobStatus;
        paymentStatus?: PaymentStatus;
        paymentChannel?: PaymentChannel;
      }
    ) => {
      const { updated } = await batchUpdateJobs(ids, patch);
      const map = new Map(updated.map((j) => [j.id, j]));
      setJobs((prev) => prev.map((j) => map.get(j.id) ?? j));
    },
    []
  );

  const handlePurgeJobFiles = useCallback(async (id: string) => {
    const updated = await purgeJobFiles(id);
    setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
  }, []);

  const handleReprintJob = useCallback(async (id: string) => {
    const created = await reprintPrintJob(id);
    setJobs((prev) => (prev.some((j) => j.id === created.id) ? prev : [created, ...prev]));
    return created;
  }, []);

  const handleDeleteJob = useCallback(async (id: string) => {
    await deletePrintJob(id);
    setJobs((prev) => prev.filter((j) => j.id !== id));
  }, []);

  const handleSaveShop = useCallback(async (nextSettings: ShopSettings) => {
    const saved = await updateShop(nextSettings);
    setShop(saved);
    return saved;
  }, []);

  const sampleTokens = useMemo(() => jobs.slice(0, 4).map((j) => j.token), [jobs]);

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Strict 3-zone Top Bar Contract — Deep Peacock Teal Masthead */}
      <header className="no-print sticky top-0 z-30 bg-masthead text-[#F8F6F1] border-b border-white/10">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => navigate('queue')}
            className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            KagazDrop
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#D5E6E6]"
          >
            {NAV_ITEMS.map((item) => {
              const active = view === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => navigate(item.view)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-[#CCE2E2] hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[21px] h-[3px] bg-[#F59E0B]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('upload')}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#F8F6F1] px-4 py-2 text-xs font-semibold text-masthead transition-colors hover:bg-[#FEF3C7] cursor-pointer"
            >
              New Print Job
            </button>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="inline-flex md:hidden items-center justify-center rounded-lg p-2 text-[#D5E6E6] hover:bg-white/10 hover:text-white cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile dropdown navigation */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile"
            className="border-t border-white/10 bg-[#0A3E3E] px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const active = view === item.view;
                return (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => navigate(item.view)}
                    className={`rounded-lg px-3 py-2.5 text-left text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-white/15 text-[#FDE68A]'
                        : 'text-[#D5E6E6] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {loadError && (
          <div className="no-print mb-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#B91C1C]">
            {loadError}
          </div>
        )}

        {view === 'queue' && (
          <QueueView
            jobs={jobs}
            loading={loading}
            shop={shop}
            publicBaseUrl={publicBaseUrl}
            onUpdateJob={handleUpdateJob}
            onBatchUpdateJobs={handleBatchUpdateJobs}
            onPurgeJobFiles={handlePurgeJobFiles}
            onReprintJob={handleReprintJob}
            onDeleteJob={handleDeleteJob}
            onNavigateUpload={() => navigate('upload')}
            onNavigateTrack={(code) => navigate('track', code)}
            onNavigateQr={() => navigate('qr')}
          />
        )}

        {view === 'qr' && (
          <CounterQrView
            shop={shop}
            uploadUrl={uploadUrl}
            onNavigateUpload={() => navigate('upload')}
            onNavigatePricing={() => navigate('pricing')}
          />
        )}

        {view === 'upload' && (
          <CustomerUploadView
            shop={shop}
            publicBaseUrl={publicBaseUrl}
            latestTrackedJob={latestTrackedJob}
            onJobCreated={(tracked) => {
              setLatestTrackedJob(tracked);
            }}
            onNavigateTrack={(code) => navigate('track', code)}
            onNavigateQueue={() => navigate('queue')}
          />
        )}

        {view === 'track' && (
          <TrackOrderView
            shop={shop}
            initialCode={trackCode}
            sampleTokens={sampleTokens}
            latestTrackedJob={latestTrackedJob}
            onCodeChange={(code) => {
              setTrackCode(code);
              const params = new URLSearchParams();
              params.set('view', 'track');
              params.set('code', code);
              window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
            }}
          />
        )}

        {view === 'pricing' && <PricingView shop={shop} onSave={handleSaveShop} />}
      </main>

      <footer className="no-print border-t border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>
            {shop.shopName}
            {shop.address && (
              <>
                <span aria-hidden="true" className="mx-2">·</span>
                {shop.address}
              </>
            )}
            {shop.phone && (
              <>
                <span aria-hidden="true" className="mx-2">·</span>
                {shop.phone}
              </>
            )}
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('upload')}
              className="hover:text-ink cursor-pointer"
            >
              Upload
            </button>
            <button
              type="button"
              onClick={() => navigate('track')}
              className="hover:text-ink cursor-pointer"
            >
              Track Order
            </button>
            <button
              type="button"
              onClick={() => navigate('qr')}
              className="hover:text-ink cursor-pointer"
            >
              Counter QR
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
