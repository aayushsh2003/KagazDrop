import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, Scan, Sparkles, X } from 'lucide-react';
import type { IdCardFilter } from '../shared/types.ts';
import { ID_CARD_FILTER_LABELS } from '../shared/types.ts';
import {
  detectIdCardQuad,
  warpPerspectiveAndEnhance,
  type IdCardQuad,
  type LoadedCardImage,
  type Point2D,
} from '../lib/idCardProcessor.ts';

interface IdCardCornerModalProps {
  title: string;
  loaded: LoadedCardImage;
  initialQuad: IdCardQuad;
  initialConfidence: 'auto' | 'fallback';
  initialFilter: IdCardFilter;
  onCancel: () => void;
  onRotate90: () => Promise<{
    loaded: LoadedCardImage;
    quad: IdCardQuad;
    confidence: 'auto' | 'fallback';
  }>;
  onApply: (result: {
    loaded: LoadedCardImage;
    quad: IdCardQuad;
    confidence: 'auto' | 'fallback';
    filter: IdCardFilter;
    dataUrl: string;
  }) => void;
}

const CORNER_LABELS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const FILTERS: IdCardFilter[] = ['color_scan', 'bw_scan', 'original'];

function bilerp(quad: IdCardQuad, u: number, v: number): Point2D {
  const [tl, tr, br, bl] = quad;
  return {
    x:
      tl.x * (1 - u) * (1 - v) +
      tr.x * u * (1 - v) +
      br.x * u * v +
      bl.x * (1 - u) * v,
    y:
      tl.y * (1 - u) * (1 - v) +
      tr.y * u * (1 - v) +
      br.y * u * v +
      bl.y * (1 - u) * v,
  };
}

export function IdCardCornerModal({
  title,
  loaded: initialLoaded,
  initialQuad,
  initialConfidence,
  initialFilter,
  onCancel,
  onRotate90,
  onApply,
}: IdCardCornerModalProps) {
  const [loaded, setLoaded] = useState<LoadedCardImage>(initialLoaded);
  const [quad, setQuad] = useState<IdCardQuad>(initialQuad);
  const [confidence, setConfidence] = useState<'auto' | 'fallback'>(initialConfidence);
  const [filter, setFilter] = useState<IdCardFilter>(initialFilter);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [rotating, setRotating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [previewThumb, setPreviewThumb] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgSrc = useMemo(
    () => loaded.canvas.toDataURL('image/jpeg', 0.86),
    [loaded.canvas],
  );

  // Refresh compact straightened card preview when quad settles or filter/image changes.
  useEffect(() => {
    if (draggingIndex !== null) return;
    const timer = window.setTimeout(() => {
      try {
        const url = warpPerspectiveAndEnhance(loaded.canvas, quad, filter, 320, 202);
        setPreviewThumb(url);
      } catch {
        setPreviewThumb(null);
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [loaded.canvas, quad, filter, draggingIndex]);

  const updateCornerFromPointer = useCallback((idx: number, clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    setQuad((prev) => {
      const next = [...prev] as IdCardQuad;
      next[idx] = { x, y };
      return next;
    });
  }, []);

  const handleHandlePointerDown = (
    idx: number,
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingIndex(idx);
  };

  const handleHandlePointerMove = (
    idx: number,
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (draggingIndex !== idx) return;
    updateCornerFromPointer(idx, e.clientX, e.clientY);
  };

  const handleHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingIndex(null);
  };

  const handleAutoDetect = () => {
    const detected = detectIdCardQuad(loaded.canvas);
    setQuad(detected.quad);
    setConfidence(detected.confidence);
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      const next = await onRotate90();
      setLoaded(next.loaded);
      setQuad(next.quad);
      setConfidence(next.confidence);
    } finally {
      setRotating(false);
    }
  };

  const handleApply = () => {
    setApplying(true);
    // Let React paint button feedback before synchronous perspective warp.
    window.requestAnimationFrame(() => {
      try {
        const dataUrl = warpPerspectiveAndEnhance(loaded.canvas, quad, filter);
        onApply({ loaded, quad, confidence, filter, dataUrl });
      } finally {
        setApplying(false);
      }
    });
  };

  // Build SVG overlay paths in [0..100] coordinate space.
  const quadPath = `M ${quad[0].x * 100} ${quad[0].y * 100} L ${quad[1].x * 100} ${quad[1].y * 100} L ${quad[2].x * 100} ${quad[2].y * 100} L ${quad[3].x * 100} ${quad[3].y * 100} Z`;
  const maskPath = `M 0 0 H 100 V 100 H 0 Z ${quadPath}`;

  const gridLines = useMemo(() => {
    const steps = [1 / 3, 2 / 3];
    const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (const s of steps) {
      const a = bilerp(quad, s, 0);
      const b = bilerp(quad, s, 1);
      lines.push({ x1: a.x * 100, y1: a.y * 100, x2: b.x * 100, y2: b.y * 100 });
      const c = bilerp(quad, 0, s);
      const d = bilerp(quad, 1, s);
      lines.push({ x1: c.x * 100, y1: c.y * 100, x2: d.x * 100, y2: d.y * 100 });
    }
    return lines;
  }, [quad]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-3 sm:p-5 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onCancel}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            <p
              className={`mt-0.5 text-xs ${
                confidence === 'auto' ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              {confidence === 'auto'
                ? 'Card edges detected — drag corners to adjust'
                : 'Using smart card frame — drag corners to fit'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close corner adjuster"
            onClick={onCancel}
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Main interactive canvas + compact straightened preview */}
        <div className="flex-1 overflow-y-auto bg-canvas p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
            <div className="lg:col-span-8 flex flex-col items-center">
              <div
                ref={stageRef}
                className="relative inline-block max-w-full select-none overflow-visible rounded border border-line bg-[#171512] touch-none"
              >
                <img
                  src={imgSrc}
                  alt="ID card scan"
                  draggable={false}
                  className="block max-h-[54vh] max-w-full w-auto h-auto pointer-events-none select-none"
                />

                {/* Dimmed outer mask + perspective grid */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  <path
                    d={maskPath}
                    fill="rgba(23, 21, 18, 0.54)"
                    fillRule="evenodd"
                  />
                  {gridLines.map((line, i) => (
                    <line
                      key={i}
                      x1={line.x1}
                      y1={line.y1}
                      x2={line.x2}
                      y2={line.y2}
                      stroke="rgba(255, 255, 255, 0.42)"
                      strokeWidth={0.4}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  <path
                    d={quadPath}
                    fill="none"
                    stroke="#D97706"
                    strokeWidth={2.2}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {/* 4 draggable corner handles (44px touch target) */}
                {quad.map((pt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`${CORNER_LABELS[idx]} corner`}
                    onPointerDown={(e) => handleHandlePointerDown(idx, e)}
                    onPointerMove={(e) => handleHandlePointerMove(idx, e)}
                    onPointerUp={handleHandlePointerUp}
                    onPointerCancel={handleHandlePointerUp}
                    style={{
                      left: `${pt.x * 100}%`,
                      top: `${pt.y * 100}%`,
                    }}
                    className={`absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full touch-none focus:outline-none ${
                      draggingIndex === idx ? 'cursor-grabbing scale-110' : 'cursor-grab'
                    }`}
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#D97706] bg-white/95 shadow-md">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#0D4B4B]" />
                    </span>
                  </button>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoDetect}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
                >
                  <Scan className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                  Auto-Detect
                </button>
                <button
                  type="button"
                  disabled={rotating}
                  onClick={() => void handleRotate()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-50 cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                  {rotating ? 'Rotating…' : 'Rotate 90°'}
                </button>
              </div>
            </div>

            {/* Straightened preview + filter choice */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-md border border-line bg-surface p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-ink">Straightened preview</p>
                  <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                    85.6 × 54 mm
                  </span>
                </div>
                <div className="overflow-hidden rounded border border-line bg-canvas aspect-[85.6/54] flex items-center justify-center">
                  {previewThumb ? (
                    <img
                      src={previewThumb}
                      alt="Straightened ID card preview"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-[11px] text-ink-muted">Updating…</span>
                  )}
                </div>
              </div>

              <div className="rounded-md border border-line bg-surface p-3.5 space-y-2.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Sparkles className="h-3.5 w-3.5 text-cobalt" aria-hidden="true" />
                  Scan filter
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {FILTERS.map((f) => {
                    const active = filter === f;
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFilter(f)}
                        className={`rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-cobalt bg-cobalt-soft text-cobalt'
                            : 'border-line bg-canvas text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                        }`}
                      >
                        {ID_CARD_FILTER_LABELS[f]}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  Applies straight to both card sides on the final A4 sheet.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line bg-surface px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            className="whitespace-nowrap shrink-0 rounded-md border border-line bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-surface-subtle cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={applying || rotating}
            onClick={handleApply}
            className="whitespace-nowrap shrink-0 rounded-md bg-cobalt px-4 py-2 text-xs font-medium text-white hover:bg-cobalt-hover disabled:opacity-50 cursor-pointer"
          >
            {applying ? 'Straightening…' : 'Apply Straightened Card'}
          </button>
        </div>
      </div>
    </div>
  );
}
