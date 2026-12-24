/**
 * Best-effort client-side PDF page count estimator.
 * Scans uncompressed PDF object headers for `/Type /Page` entries (excluding `/Pages`).
 */
export async function detectDocumentPageCount(file: File): Promise<number> {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) {
    try {
      const buffer = await file.arrayBuffer();
      const decoder = new TextDecoder('latin1');
      const text = decoder.decode(buffer);
      const matches = text.match(/\/Type\s*\/Page\b(?!s)/g);
      if (matches && matches.length > 0) {
        return Math.min(1000, matches.length);
      }
      const countMatch = text.match(/\/Type\s*\/Pages[\s\S]{0,120}?\/Count\s+(\d+)/);
      if (countMatch) {
        const count = Number(countMatch[1]);
        if (Number.isFinite(count) && count >= 1) {
          return Math.min(1000, count);
        }
      }
    } catch {
      return 1;
    }
    return 1;
  }

  if (file.type === 'text/plain' || name.endsWith('.txt')) {
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).length;
      return Math.max(1, Math.min(1000, Math.ceil(lines / 48)));
    } catch {
      return 1;
    }
  }

  return 1;
}
