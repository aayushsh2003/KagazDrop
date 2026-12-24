import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Crop,
  RotateCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { IdCardFilter, IdCardLayout } from '../shared/types.ts';
import {
  ID_CARD_FILTER_LABELS,
  ID_CARD_LAYOUT_LABELS,
} from '../shared/types.ts';
import {
  composeIdCardA4Sheet,
  detectIdCardQuad,
  loadImageFileRotated,
  warpPerspectiveAndEnhance,
  type IdCardQuad,
  type LoadedCardImage,
} from '../lib/idCardProcessor.ts';
import { IdCardCornerModal } from './IdCardCornerModal.tsx';

type CardSide = 'front' | 'back';

interface CardSlotData {
  file: File;
  rotationDeg: number;
  loaded: LoadedCardImage;
  quad: IdCardQuad;
  confidence: 'auto' | 'fallback';
  processedDataUrl: string;
}

export interface IdCardStudioState {
  frontReady: boolean;
  backReady: boolean;
  layout: IdCardLayout;
  filter: IdCardFilter;
  busy: boolean;
  getComposedFile: () => Promise<File>;
}

interface IdCardLayoutStudioProps {
  layout: IdCardLayout;
  filter: IdCardFilter;
  onLayoutChange: (layout: IdCardLayout) => void;
  onFilterChange: (filter: IdCardFilter) => void;
  resetKey: number;
  onStateChange: (state: IdCardStudioState) => void;
  onError: (msg: string | null) => void;
}

const FILTER_OPTIONS: Array<{ value: IdCardFilter; hint: string }> = [
  { value: 'color_scan', hint: 'Bright white, crisp text' },
  { value: 'bw_scan', hint: 'High-contrast Xerox look' },
  { value: 'original', hint: 'Keep original tones' },
];

export function IdCardLayoutStudio({
  layout,
  filter,
  onLayoutChange,
  onFilterChange,
  resetKey,
  onStateChange,
  onError,
}: IdCardLayoutStudioProps) {
  const [front, setFront] = useState<CardSlotData | null>(null);
  const [back, setBack] = useState<CardSlotData | null>(null);
  const [processingSide, setProcessingSide] = useState<CardSide | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [editingSide, setEditingSide] = useState<CardSide | null>(null);

  const frontUploadRef = useRef<HTMLInputElement | null>(null);
  const frontCameraRef = useRef<HTMLInputElement | null>(null);
  const backUploadRef = useRef<HTMLInputElement | null>(null);
  const backCameraRef = useRef<HTMLInputElement | null>(null);

  const frontRef = useRef<CardSlotData | null>(null);
  const backRef = useRef<CardSlotData | null>(null);
  const layoutRef = useRef<IdCardLayout>(layout);
  const filterRef = useRef<IdCardFilter>(filter);

  frontRef.current = front;
  backRef.current = back;
  layoutRef.current = layout;
  filterRef.current = filter;

  // Reset slots when parent resets the upload flow ("Print Another").
  useEffect(() => {
    setFront(null);
    setBack(null);
    setEditingSide(null);
    setProcessingSide(null);
    setPreviewUrl(null);
  }, [resetKey]);

  // Re-warp populated cards when filter changes.
  const prevFilterRef = useRef<IdCardFilter>(filter);
  useEffect(() => {
    if (prevFilterRef.current === filter) return;
    prevFilterRef.current = filter;

    const currentFront = frontRef.current;
    if (currentFront) {
      try {
        const nextUrl = warpPerspectiveAndEnhance(currentFront.loaded.canvas, currentFront.quad, filter);
        setFront((prev) => (prev ? { ...prev, processedDataUrl: nextUrl } : null));
      } catch {
        // leave previous image intact if canvas fails
      }
    }
    const currentBack = backRef.current;
    if (currentBack) {
      try {
        const nextUrl = warpPerspectiveAndEnhance(currentBack.loaded.canvas, currentBack.quad, filter);
        setBack((prev) => (prev ? { ...prev, processedDataUrl: nextUrl } : null));
      } catch {
        // leave previous image intact if canvas fails
      }
    }
  }, [filter]);

  // Recompose live half-scale A4 sheet preview whenever cards or layout change.
  useEffect(() => {
    let active = true;
    void composeIdCardA4Sheet(
      front?.processedDataUrl ?? null,
      back?.processedDataUrl ?? null,
      layout,
      { forPreview: true },
    )
      .then((res) => {
        if (active) setPreviewUrl(res.dataUrl);
      })
      .catch(() => {
        if (active) setPreviewUrl(null);
      });
    return () => {
      active = false;
    };
  }, [front?.processedDataUrl, back?.processedDataUrl, layout]);

  const getComposedFile = useCallback(async (): Promise<File> => {
    const fUrl = frontRef.current?.processedDataUrl ?? null;
    const bUrl = backRef.current?.processedDataUrl ?? null;
    if (!fUrl && !bUrl) {
      throw new Error('Please upload at least the front side of your ID card.');
    }
    const composed = await composeIdCardA4Sheet(fUrl, bUrl, layoutRef.current, {
      forPreview: false,
    });
    if (!composed.file) {
      throw new Error('Could not generate the print-ready A4 sheet.');
    }
    return composed.file;
  }, []);

  // Push readiness & composer handle back up to CustomerUploadView.
  useEffect(() => {
    onStateChange({
      frontReady: Boolean(front),
      backReady: Boolean(back),
      layout,
      filter,
      busy: processingSide !== null,
      getComposedFile,
    });
  }, [front, back, layout, filter, processingSide, getComposedFile, onStateChange]);

  const ingestFile = async (side: CardSide, file: File, openAdjuster: boolean) => {
    onError(null);
    if (!file.type.startsWith('image/')) {
      onError('Please choose an image file (JPG, PNG, or WebP) for ID card scanning.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      onError(`"${file.name}" exceeds the 25 MB upload limit.`);
      return;
    }

    setProcessingSide(side);
    try {
      const loaded = await loadImageFileRotated(file, 0);
      const detected = detectIdCardQuad(loaded.canvas);
      const processedDataUrl = warpPerspectiveAndEnhance(
        loaded.canvas,
        detected.quad,
        filterRef.current,
      );
      const slotData: CardSlotData = {
        file,
        rotationDeg: 0,
        loaded,
        quad: detected.quad,
        confidence: detected.confidence,
        processedDataUrl,
      };
      if (side === 'front') setFront(slotData);
      else setBack(slotData);

      if (openAdjuster) {
        setEditingSide(side);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not process that photo.');
    } finally {
      setProcessingSide(null);
    }
  };

  const rotateSlotQuick = async (side: CardSide) => {
    const current = side === 'front' ? front : back;
    if (!current) return;
    setProcessingSide(side);
    try {
      const nextRot = (current.rotationDeg + 90) % 360;
      const loaded = await loadImageFileRotated(current.file, nextRot);
      const detected = detectIdCardQuad(loaded.canvas);
      const processedDataUrl = warpPerspectiveAndEnhance(
        loaded.canvas,
        detected.quad,
        filterRef.current,
      );
      const updated: CardSlotData = {
        ...current,
        rotationDeg: nextRot,
        loaded,
        quad: detected.quad,
        confidence: detected.confidence,
        processedDataUrl,
      };
      if (side === 'front') setFront(updated);
      else setBack(updated);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not rotate card image.');
    } finally {
      setProcessingSide(null);
    }
  };

  const handleSwap = () => {
    if (!front || !back) return;
    setFront(back);
    setBack(front);
  };

  const removeSlot = (side: CardSide) => {
    if (side === 'front') setFront(null);
    else setBack(null);
    if (editingSide === side) setEditingSide(null);
  };

  const editingSlot = editingSide === 'front' ? front : editingSide === 'back' ? back : null;

  const renderSlot = (side: CardSide, slot: CardSlotData | null) => {
    const label = side === 'front' ? 'Front side' : 'Back side';
    const subLabel =
      side === 'front' ? 'Photo & name side (required)' : 'Address side (optional)';
    const uploadRef = side === 'front' ? frontUploadRef : backUploadRef;
    const cameraRef = side === 'front' ? frontCameraRef : backCameraRef;
    const isBusy = processingSide === side;

    return (
      <div className="rounded-lg border border-line bg-canvas p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-ink">{label}</p>
            <p className="text-[11px] text-ink-muted">{subLabel}</p>
          </div>
          {slot && (
            <button
              type="button"
              onClick={() => removeSlot(side)}
              aria-label={`Remove ${label}`}
              className="rounded p-1 text-ink-muted hover:bg-surface hover:text-[#B91C1C] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {slot ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="h-16 w-[101px] shrink-0 overflow-hidden rounded border border-line bg-white">
                <img
                  src={slot.processedDataUrl}
                  alt={`${label} straightened ID preview`}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate text-xs font-medium text-ink">{slot.file.name}</p>
                <p
                  className={`text-[11px] ${
                    slot.confidence === 'auto' ? 'text-[#15803D]' : 'text-[#B45309]'
                  }`}
                >
                  {slot.confidence === 'auto'
                    ? 'Auto-cropped to ID-1 size'
                    : 'Smart frame applied — adjust if needed'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setEditingSide(side)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-cobalt/40 bg-cobalt-soft px-2.5 py-1.5 text-[11px] font-medium text-cobalt hover:bg-cobalt-soft/80 disabled:opacity-50 cursor-pointer"
              >
                <Crop className="h-3 w-3" aria-hidden="true" />
                Adjust Corners
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void rotateSlotQuick(side)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
              >
                <RotateCw className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
                Rotate
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => uploadRef.current?.click()}
                className="whitespace-nowrap shrink-0 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                Replace
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => uploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-cobalt px-3 py-2 text-xs font-medium text-white hover:bg-cobalt-hover disabled:opacity-50 cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              {isBusy ? 'Detecting…' : 'Upload Photo'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => cameraRef.current?.click()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
              Scan with Camera
            </button>
          </div>
        )}

        <input
          ref={uploadRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void ingestFile(side, picked, false);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const captured = e.target.files?.[0];
            if (captured) void ingestFile(side, captured, true);
            e.target.value = '';
          }}
        />
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
      {editingSide && editingSlot && (
        <IdCardCornerModal
          title={
            editingSide === 'front'
              ? 'Adjust Front Side Corners'
              : 'Adjust Back Side Corners'
          }
          loaded={editingSlot.loaded}
          initialQuad={editingSlot.quad}
          initialConfidence={editingSlot.confidence}
          initialFilter={filter}
          onCancel={() => setEditingSide(null)}
          onRotate90={async () => {
            const nextRot = (editingSlot.rotationDeg + 90) % 360;
            const loaded = await loadImageFileRotated(editingSlot.file, nextRot);
            const detected = detectIdCardQuad(loaded.canvas);
            if (editingSide === 'front') {
              setFront((prev) =>
                prev
                  ? { ...prev, rotationDeg: nextRot, loaded, quad: detected.quad, confidence: detected.confidence }
                  : null,
              );
            } else {
              setBack((prev) =>
                prev
                  ? { ...prev, rotationDeg: nextRot, loaded, quad: detected.quad, confidence: detected.confidence }
                  : null,
              );
            }
            return { loaded, quad: detected.quad, confidence: detected.confidence };
          }}
          onApply={(res) => {
            if (res.filter !== filter) {
              onFilterChange(res.filter);
            }
            const nextData: CardSlotData = {
              ...editingSlot,
              loaded: res.loaded,
              quad: res.quad,
              confidence: res.confidence,
              processedDataUrl: res.dataUrl,
            };
            if (editingSide === 'front') setFront(nextData);
            else setBack(nextData);
            setEditingSide(null);
          }}
        />
      )}

      {/* Left: Capture slots + Alignment & filter controls */}
      <div className="lg:col-span-7 space-y-4">
        {renderSlot('front', front)}
        {renderSlot('back', back)}

        {front && back && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSwap}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-subtle cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
              Swap Front &amp; Back
            </button>
          </div>
        )}

        {/* Layout Toggle */}
        <div className="space-y-2 pt-1">
          <p className="text-xs font-medium text-ink-secondary">A4 arrangement</p>
          <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
            {(['side_by_side', 'stacked'] as IdCardLayout[]).map((opt) => {
              const active = layout === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onLayoutChange(opt)}
                  className={`rounded px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {ID_CARD_LAYOUT_LABELS[opt]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scan Filter Mode */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-ink-secondary">Scan filter</p>
          <div className="grid grid-cols-3 gap-2">
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onFilterChange(opt.value)}
                  className={`rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-cobalt bg-cobalt-soft'
                      : 'border-line bg-canvas hover:border-line-strong'
                  }`}
                >
                  <p className={`text-xs font-semibold ${active ? 'text-cobalt' : 'text-ink'}`}>
                    {ID_CARD_FILTER_LABELS[opt.value]}
                  </p>
                  <p className="mt-0.5 text-[10px] text-ink-muted leading-tight">{opt.hint}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Live true-scale A4 sheet preview */}
      <div className="lg:col-span-5 flex flex-col items-center rounded-lg border border-line bg-canvas p-4 space-y-3">
        <div className="w-full flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-ink">Live A4 Sheet Preview</span>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            210 × 297 mm
          </span>
        </div>

        <div className="w-full max-w-[260px] overflow-hidden rounded border border-line bg-white shadow-sm aspect-[210/297] flex items-center justify-center">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Composed A4 ID card sheet preview"
              className="h-full w-full object-contain"
            />
          ) : (
            <span className="text-xs text-ink-muted">Preparing sheet…</span>
          )}
        </div>

        <p className="text-center text-[11px] text-ink-muted leading-relaxed">
          200 DPI print-ready A4 sheet · 85.6 × 54 mm true scale. Cropping runs in your browser so raw uncropped scans are never uploaded.
        </p>
      </div>
    </div>
  );
}
