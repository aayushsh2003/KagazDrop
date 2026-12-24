import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RotateCw, X } from 'lucide-react';

type FilterMode = 'original' | 'color_scan' | 'bw_scan';
type AspectPreset = 'free' | 'id_card' | 'passport' | 'a4';

interface ScanCropModalProps {
  file: File;
  defaultAspect?: AspectPreset;
  onApply: (croppedFile: File) => void;
  onClose: () => void;
}

const ASPECT_OPTIONS: { value: AspectPreset; label: string; ratio: number | null }[] = [
  { value: 'free', label: 'Free', ratio: null },
  { value: 'id_card', label: 'ID Card', ratio: 85.6 / 54 },
  { value: 'passport', label: 'Passport 35×45', ratio: 35 / 45 },
  { value: 'a4', label: 'A4', ratio: 210 / 297 },
];

const FILTER_OPTIONS: { value: FilterMode; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'color_scan', label: 'Crisp Color' },
  { value: 'bw_scan', label: 'B&W Xerox' },
];

export function ScanCropModal({
  file,
  defaultAspect = 'free',
  onApply,
  onClose,
}: ScanCropModalProps) {
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [rotation, setRotation] = useState<number>(0);
  const [filterMode, setFilterMode] = useState<FilterMode>('color_scan');
  const [aspect, setAspect] = useState<AspectPreset>(defaultAspect);
  const [rotatedDataUrl, setRotatedDataUrl] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 800, h: 600 });

  // Normalized crop margins as percentages [0..100]
  const [crop, setCrop] = useState({ x: 4, y: 4, w: 92, h: 92 });
  const [applying, setApplying] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    kind: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    orig: { x: number; y: number; w: number; h: number };
  } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Bake rotation onto a clean preview data URL whenever source or rotation changes
  useEffect(() => {
    if (!sourceUrl) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const swap = rotation % 180 !== 0;
      const maxDim = 1400;
      const rawW = swap ? img.naturalHeight : img.naturalWidth;
      const rawH = swap ? img.naturalWidth : img.naturalHeight;
      const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(rawW * scale));
      canvas.height = Math.max(1, Math.round(rawH * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      setNaturalSize({ w: canvas.width, h: canvas.height });
      setRotatedDataUrl(canvas.toDataURL('image/jpeg', 0.92));
    };
    img.src = sourceUrl;
    return () => {
      cancelled = true;
    };
  }, [sourceUrl, rotation]);

  const activeRatio = useMemo(
    () => ASPECT_OPTIONS.find((a) => a.value === aspect)?.ratio ?? null,
    [aspect]
  );

  // Snap crop rectangle to chosen aspect ratio inside current image dimensions
  useEffect(() => {
    if (!activeRatio || naturalSize.w <= 0 || naturalSize.h <= 0) return;
    const imgAspect = naturalSize.w / naturalSize.h;
    let targetW = 86;
    let targetH = (targetW * imgAspect) / activeRatio;
    if (targetH > 88) {
      targetH = 88;
      targetW = (targetH * activeRatio) / imgAspect;
    }
    setCrop({
      x: Math.max(0, (100 - targetW) / 2),
      y: Math.max(0, (100 - targetH) / 2),
      w: Math.min(100, targetW),
      h: Math.min(100, targetH),
    });
  }, [activeRatio, naturalSize.w, naturalSize.h]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dx = ((e.clientX - drag.startX) / rect.width) * 100;
      const dy = ((e.clientY - drag.startY) / rect.height) * 100;
      const minSize = 16;

      if (drag.kind === 'move') {
        setCrop({
          x: Math.max(0, Math.min(100 - drag.orig.w, drag.orig.x + dx)),
          y: Math.max(0, Math.min(100 - drag.orig.h, drag.orig.y + dy)),
          w: drag.orig.w,
          h: drag.orig.h,
        });
        return;
      }

      let { x, y, w, h } = drag.orig;
      if (drag.kind.includes('e')) {
        w = Math.max(minSize, Math.min(100 - x, w + dx));
      }
      if (drag.kind.includes('s')) {
        h = Math.max(minSize, Math.min(100 - y, h + dy));
      }
      if (drag.kind.includes('w')) {
        const nextX = Math.max(0, Math.min(x + w - minSize, x + dx));
        w = w + (x - nextX);
        x = nextX;
      }
      if (drag.kind.includes('n')) {
        const nextY = Math.max(0, Math.min(y + h - minSize, y + dy));
        h = h + (y - nextY);
        y = nextY;
      }

      if (activeRatio && naturalSize.w > 0 && naturalSize.h > 0) {
        const imgAspect = naturalSize.w / naturalSize.h;
        const nextH = (w * imgAspect) / activeRatio;
        if (y + nextH <= 100 && nextH >= minSize) {
          h = nextH;
        } else {
          const cappedH = Math.max(minSize, Math.min(100 - y, nextH));
          w = (cappedH * activeRatio) / imgAspect;
          h = cappedH;
        }
      }

      setCrop({ x, y, w, h });
    };

    const onPointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [activeRatio, naturalSize.w, naturalSize.h]);

  const startDrag = (
    e: React.PointerEvent,
    kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...crop },
    };
  };

  const cssFilter =
    filterMode === 'bw_scan'
      ? 'grayscale(1) contrast(1.45) brightness(1.08)'
      : filterMode === 'color_scan'
        ? 'contrast(1.18) brightness(1.06) saturate(1.06)'
        : 'none';

  const handleApply = async () => {
    if (!rotatedDataUrl) return;
    setApplying(true);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not read image'));
        img.src = rotatedDataUrl;
      });

      const sx = Math.round((crop.x / 100) * img.naturalWidth);
      const sy = Math.round((crop.y / 100) * img.naturalHeight);
      const sw = Math.max(10, Math.round((crop.w / 100) * img.naturalWidth));
      const sh = Math.max(10, Math.round((crop.h / 100) * img.naturalHeight));

      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, sw, sh);
      if (cssFilter !== 'none') {
        ctx.filter = cssFilter;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

      const blob = await new Promise<Blob | null>((resolve) =>
        out.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
      if (!blob) return;

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'scan';
      const suffix = filterMode === 'bw_scan' ? '-bw-scan' : filterMode === 'color_scan' ? '-scan' : '-crop';
      const nextFile = new File([blob], `${baseName}${suffix}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
      onApply(nextFile);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Scan and crop image"
    >
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-semibold text-ink">Scan &amp; Crop Document</h2>
            <p className="text-xs text-ink-muted">
              Trim edges, rotate, and sharpen before adding to your print order.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cropper"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-canvas hover:text-ink cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#171512] p-4 flex items-center justify-center min-h-[280px]">
          {rotatedDataUrl ? (
            <div
              ref={stageRef}
              className="relative inline-block max-w-full select-none touch-none"
            >
              <img
                src={rotatedDataUrl}
                alt="Document to crop"
                draggable={false}
                className="block max-h-[50vh] max-w-full object-contain"
                style={{ filter: cssFilter }}
              />
              {/* Dark overlay outside crop window using box-shadow */}
              <div
                onPointerDown={(e) => startDrag(e, 'move')}
                style={{
                  left: `${crop.x}%`,
                  top: `${crop.y}%`,
                  width: `${crop.w}%`,
                  height: `${crop.h}%`,
                  boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
                }}
                className="absolute border-2 border-[#FDE68A] cursor-move"
              >
                {/* Rule-of-thirds light guide */}
                <span className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/25" />
                <span className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-white/25" />
                <span className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/25" />
                <span className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-white/25" />

                {/* Corner handles */}
                {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                  <button
                    key={corner}
                    type="button"
                    aria-label={`Resize ${corner}`}
                    onPointerDown={(e) => startDrag(e, corner)}
                    className={`absolute h-5 w-5 rounded-sm border-2 border-[#0D4B4B] bg-[#FDE68A] ${
                      corner === 'nw'
                        ? '-left-2.5 -top-2.5 cursor-nwse-resize'
                        : corner === 'ne'
                          ? '-right-2.5 -top-2.5 cursor-nesw-resize'
                          : corner === 'sw'
                            ? '-left-2.5 -bottom-2.5 cursor-nesw-resize'
                            : '-right-2.5 -bottom-2.5 cursor-nwse-resize'
                    }`}
                  />
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#D5E6E6]">Loading image…</p>
          )}
        </div>

        <div className="space-y-3 border-t border-line bg-surface px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-ink-secondary">Ratio</span>
              {ASPECT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAspect(opt.value)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    aspect === opt.value
                      ? 'border-cobalt bg-cobalt-soft text-cobalt'
                      : 'border-line bg-surface text-ink-secondary hover:bg-canvas'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas cursor-pointer"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Rotate 90°
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-ink-secondary">Enhance</span>
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilterMode(opt.value)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    filterMode === opt.value
                      ? 'border-cobalt bg-cobalt-soft text-cobalt'
                      : 'border-line bg-surface text-ink-secondary hover:bg-canvas'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-canvas cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applying || !rotatedDataUrl}
                onClick={() => void handleApply()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cobalt px-4 py-2 text-xs font-medium text-white hover:bg-cobalt-hover disabled:opacity-60 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {applying ? 'Saving…' : 'Use Cropped Scan'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
