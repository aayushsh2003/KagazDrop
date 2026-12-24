import { Printer } from 'lucide-react';
import type { PrintTemplate } from '../shared/types.ts';

interface TemplateSheetPreviewProps {
  template: PrintTemplate;
  imageUrls: string[];
  compact?: boolean;
  showPrintButton?: boolean;
  token?: string;
}

export function TemplateSheetPreview({
  template,
  imageUrls,
  compact = false,
  showPrintButton = false,
  token,
}: TemplateSheetPreviewProps) {
  if (template === 'standard') return null;

  const frontUrl = imageUrls[0] ?? '';
  const backUrl = imageUrls[1] ?? imageUrls[0] ?? '';

  const escapeAttr = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const handlePrintSheet = () => {
    const safeFront = escapeAttr(frontUrl);
    const safeBack = escapeAttr(backUrl);
    const safeToken = token ? escapeAttr(token) : '';
    const popupHtml =
      template === 'id_card_a4'
        ? `
          <div style="display:flex;flex-direction:column;align-items:center;gap:14mm;padding:20mm 0;">
            <div style="width:85.6mm;height:54mm;border:0.4mm dashed #888;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:3mm;">
              ${safeFront ? `<img src="${safeFront}" style="width:100%;height:100%;object-fit:cover;" />` : '<span>Front Side</span>'}
            </div>
            <div style="width:85.6mm;height:54mm;border:0.4mm dashed #888;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:3mm;">
              ${safeBack ? `<img src="${safeBack}" style="width:100%;height:100%;object-fit:cover;" />` : '<span>Back Side</span>'}
            </div>
            ${safeToken ? `<p style="font-family:monospace;font-size:10px;color:#666;margin-top:8mm;">Token ${safeToken} · ID Card Actual Size (85.6 × 54 mm)</p>` : ''}
          </div>
        `
        : `
          <div style="display:grid;grid-template-columns:repeat(4,35mm);gap:4mm;justify-content:center;padding:12mm 0;">
            ${Array.from({ length: 8 })
              .map(
                () => `
              <div style="width:35mm;height:45mm;border:0.3mm dashed #999;overflow:hidden;background:#fff;">
                ${safeFront ? `<img src="${safeFront}" style="width:100%;height:100%;object-fit:cover;" />` : ''}
              </div>`
              )
              .join('')}
          </div>
          ${safeToken ? `<p style="text-align:center;font-family:monospace;font-size:10px;color:#666;">Token ${safeToken} · Passport Sheet 8-up (35 × 45 mm)</p>` : ''}
        `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(`<!doctype html><html><head><title>Print Sheet</title><style>@page{size:A4 portrait;margin:8mm;}body{margin:0;background:#fff;}</style></head><body>${popupHtml}</body></html>`);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 2000);
    }, 350);
  };

  if (template === 'id_card_a4') {
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-ink-secondary">
            A4 sheet preview · Front &amp; back at actual size (85.6 × 54 mm)
          </p>
          {showPrintButton && frontUrl && (
            <button
              type="button"
              onClick={handlePrintSheet}
              className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-2.5 py-1 text-xs font-medium text-white hover:bg-cobalt-hover cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print A4 Card Sheet
            </button>
          )}
        </div>
        <div
          className={`mx-auto rounded-lg border border-line bg-white shadow-xs ${
            compact ? 'max-w-[240px] p-4' : 'max-w-[280px] p-5'
          }`}
          style={{ aspectRatio: '210 / 297' }}
        >
          <div className="flex h-full flex-col items-center justify-center gap-4">
            <div
              className="relative w-[82%] overflow-hidden rounded border border-dashed border-[#B7AEA0] bg-canvas flex items-center justify-center"
              style={{ aspectRatio: '85.6 / 54' }}
            >
              {frontUrl ? (
                <img src={frontUrl} alt="ID Card front" className="h-full w-full object-cover" />
              ) : (
                <span className="text-[11px] text-ink-muted">Front photo</span>
              )}
              <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white">
                FRONT
              </span>
            </div>
            <div
              className="relative w-[82%] overflow-hidden rounded border border-dashed border-[#B7AEA0] bg-canvas flex items-center justify-center"
              style={{ aspectRatio: '85.6 / 54' }}
            >
              {backUrl ? (
                <img src={backUrl} alt="ID Card back" className="h-full w-full object-cover" />
              ) : (
                <span className="text-[11px] text-ink-muted">Back photo</span>
              )}
              <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white">
                BACK
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink-secondary">
          Passport photo sheet · 8 copies (35 × 45 mm) with cut guides
        </p>
        {showPrintButton && frontUrl && (
          <button
            type="button"
            onClick={handlePrintSheet}
            className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-2.5 py-1 text-xs font-medium text-white hover:bg-cobalt-hover cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print 8-up Sheet
          </button>
        )}
      </div>
      <div className="mx-auto max-w-[360px] rounded-lg border border-line bg-white p-3">
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden border border-dashed border-[#B7AEA0] bg-canvas flex items-center justify-center"
              style={{ aspectRatio: '35 / 45' }}
            >
              {frontUrl ? (
                <img
                  src={frontUrl}
                  alt={`Passport copy ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-ink-muted">#{idx + 1}</span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
