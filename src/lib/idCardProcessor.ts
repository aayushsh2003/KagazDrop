import type { IdCardFilter, IdCardLayout } from '../shared/types';

export interface Point2D {
  x: number;
  y: number;
}

/** Ordered clockwise: [top-left, top-right, bottom-right, bottom-left], normalized [0..1]. */
export type IdCardQuad = [Point2D, Point2D, Point2D, Point2D];

export interface LoadedCardImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  rotationDeg: number;
}

export interface DetectionResult {
  quad: IdCardQuad;
  confidence: 'auto' | 'fallback';
}

export interface ComposedA4Result {
  dataUrl: string;
  file: File | null;
}

/** ISO ID-1 dimensions (Aadhaar / PAN / Driving Licence / Voter ID): 85.6 × 54 mm. */
export const ID1_WIDTH_MM = 85.6;
export const ID1_HEIGHT_MM = 54;
export const ID1_ASPECT = ID1_WIDTH_MM / ID1_HEIGHT_MM;

/** A4 sheet at 200 DPI equivalent (210 × 297 mm ≈ 7.874 px/mm). */
export const A4_PX_WIDTH = 1654;
export const A4_PX_HEIGHT = 2339;
export const CARD_PX_WIDTH = 674;
export const CARD_PX_HEIGHT = 425;

/** Default straightened single-card export resolution (~300 DPI equivalent). */
export const WARP_CARD_WIDTH = 1012;
export const WARP_CARD_HEIGHT = 638;

/** Neutral fallback quad when image dimensions are unavailable. */
export const DEFAULT_ID_QUAD: IdCardQuad = [
  { x: 0.1, y: 0.18 },
  { x: 0.9, y: 0.18 },
  { x: 0.9, y: 0.82 },
  { x: 0.1, y: 0.82 },
];

export function getDefaultIdQuad(imgWidth: number, imgHeight: number): IdCardQuad {
  if (!imgWidth || !imgHeight) return DEFAULT_ID_QUAD;
  const imgAspect = imgWidth / imgHeight;
  let wNorm = 0.82;
  let hNorm = (wNorm * imgAspect) / ID1_ASPECT;
  if (hNorm > 0.78) {
    hNorm = 0.78;
    wNorm = (hNorm * ID1_ASPECT) / imgAspect;
  }
  const cx = 0.5;
  const cy = 0.5;
  const hw = wNorm / 2;
  const hh = hNorm / 2;
  return [
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
  ];
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

export async function loadImageFileRotated(
  file: File,
  rotationDeg = 0,
  maxDim = 1800,
): Promise<LoadedCardImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const drawW = Math.max(1, Math.round(natW * scale));
    const drawH = Math.max(1, Math.round(natH * scale));

    const normRot = ((rotationDeg % 360) + 360) % 360;
    const swap = normRot === 90 || normRot === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? drawH : drawW;
    canvas.height = swap ? drawW : drawH;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((normRot * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      rotationDeg: normRot,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function rotateQuad90CW(quad: IdCardQuad): IdCardQuad {
  // Original (x, y) -> rotated CW (1 - y, x), then shift indices so TL stays first.
  const mapped: Point2D[] = quad.map((p) => ({
    x: clamp01(1 - p.y),
    y: clamp01(p.x),
  }));
  return [mapped[3], mapped[0], mapped[1], mapped[2]];
}

function polygonArea(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function isConvexQuad(pts: IdCardQuad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const curSign = cross > 0 ? 1 : -1;
    if (sign === 0) sign = curSign;
    else if (sign !== curSign) return false;
  }
  return true;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Pure client-side ID card quadrilateral detector.
 * Uses border background estimation, color-distance + Sobel gradient cues,
 * connected-component masking, and extreme-corner extraction.
 */
export function detectIdCardQuad(
  source: HTMLCanvasElement | HTMLImageElement,
): DetectionResult {
  const srcW = source instanceof HTMLCanvasElement ? source.width : source.naturalWidth || source.width;
  const srcH = source instanceof HTMLCanvasElement ? source.height : source.naturalHeight || source.height;
  const fallback = (): DetectionResult => ({
    quad: getDefaultIdQuad(srcW, srcH),
    confidence: 'fallback',
  });

  if (srcW < 40 || srcH < 40) return fallback();

  const maxSide = 260;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(24, Math.round(srcW * scale));
  const h = Math.max(24, Math.round(srcH * scale));

  const scratch = document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const ctx = scratch.getContext('2d');
  if (!ctx) return fallback();
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const n = w * h;

  // Estimate background color from outer border strip.
  const bandX = Math.max(2, Math.round(w * 0.04));
  const bandY = Math.max(2, Math.round(h * 0.04));
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < bandX || x >= w - bandX || y < bandY || y >= h - bandY) {
        if ((x + y) % 2 !== 0) continue;
        const i = (y * w + x) * 4;
        rs.push(data[i]);
        gs.push(data[i + 1]);
        bs.push(data[i + 2]);
      }
    }
  }
  const bgR = medianOf(rs);
  const bgG = medianOf(gs);
  const bgB = medianOf(bs);

  // Build luminance & background-distance arrays.
  const gray = new Float32Array(n);
  const bgDist = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    gray[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    bgDist[p] = Math.sqrt(dr * dr + dg * dg + db * db);
  }

  // Smooth grayscale lightly (3x3 box) for cleaner gradients.
  const smooth = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      smooth[p] =
        (gray[p - w - 1] + gray[p - w] + gray[p - w + 1] +
          gray[p - 1] + gray[p] + gray[p + 1] +
          gray[p + w - 1] + gray[p + w] + gray[p + w + 1]) /
        9;
    }
  }

  // Sobel edge magnitude.
  const edge = new Float32Array(n);
  let sumEdge = 0;
  let sumEdgeSq = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx =
        -smooth[p - w - 1] + smooth[p - w + 1] +
        -2 * smooth[p - 1] + 2 * smooth[p + 1] +
        -smooth[p + w - 1] + smooth[p + w + 1];
      const gy =
        -smooth[p - w - 1] - 2 * smooth[p - w] - smooth[p - w + 1] +
        smooth[p + w - 1] + 2 * smooth[p + w] + smooth[p + w + 1];
      const mag = Math.hypot(gx, gy);
      edge[p] = mag;
      sumEdge += mag;
      sumEdgeSq += mag * mag;
    }
  }
  const meanEdge = sumEdge / n;
  const stdEdge = Math.sqrt(Math.max(0, sumEdgeSq / n - meanEdge * meanEdge));

  // Estimate border background variance to set an adaptive color-distance threshold.
  const borderDists: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < bandX || x >= w - bandX || y < bandY || y >= h - bandY) {
        borderDists.push(bgDist[y * w + x]);
      }
    }
  }
  const bgMedianDist = medianOf(borderDists);
  const bgThresh = Math.max(22, Math.min(72, bgMedianDist * 2.4 + 14));
  const edgeThresh = Math.max(26, Math.min(110, meanEdge + stdEdge * 0.9));

  // Candidate strategy A: Foreground mask via color-distance from border + flood fill from outer frame.
  const extractQuadFromMask = (mask: Uint8Array): IdCardQuad | null => {
    // Keep only the largest 4-connected foreground component.
    const visited = new Uint8Array(n);
    const queue = new Int32Array(n);
    let bestCount = 0;
    let bestPixels: number[] = [];

    for (let i = 0; i < n; i++) {
      if (!mask[i] || visited[i]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;
      const comp: number[] = [];
      while (head < tail) {
        const cur = queue[head++];
        comp.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0 && mask[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          queue[tail++] = cur - 1;
        }
        if (cx < w - 1 && mask[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          queue[tail++] = cur + 1;
        }
        if (cy > 0 && mask[cur - w] && !visited[cur - w]) {
          visited[cur - w] = 1;
          queue[tail++] = cur - w;
        }
        if (cy < h - 1 && mask[cur + w] && !visited[cur + w]) {
          visited[cur + w] = 1;
          queue[tail++] = cur + w;
        }
      }
      if (comp.length > bestCount) {
        bestCount = comp.length;
        bestPixels = comp;
      }
    }

    if (bestCount < n * 0.08 || bestCount > n * 0.94) return null;

    // Extract extreme corners via (x+y) and (x-y).
    let tlP = bestPixels[0];
    let brP = bestPixels[0];
    let trP = bestPixels[0];
    let blP = bestPixels[0];
    let minSum = Infinity;
    let maxSum = -Infinity;
    let maxDiff = -Infinity;
    let minDiff = Infinity;

    for (let k = 0; k < bestPixels.length; k++) {
      const p = bestPixels[k];
      const x = p % w;
      const y = (p - x) / w;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) { minSum = sum; tlP = p; }
      if (sum > maxSum) { maxSum = sum; brP = p; }
      if (diff > maxDiff) { maxDiff = diff; trP = p; }
      if (diff < minDiff) { minDiff = diff; blP = p; }
    }

    const toPt = (p: number): Point2D => {
      const x = p % w;
      const y = (p - x) / w;
      return { x: clamp01(x / (w - 1)), y: clamp01(y / (h - 1)) };
    };

    const quad: IdCardQuad = [toPt(tlP), toPt(trP), toPt(brP), toPt(blP)];
    const area = polygonArea(quad);
    if (area < 0.14 || area > 0.95) return null;
    if (!isConvexQuad(quad)) return null;

    // Compute pixel-space edge lengths and sanity-check aspect ratio.
    const dist = (a: Point2D, b: Point2D) =>
      Math.hypot((a.x - b.x) * srcW, (a.y - b.y) * srcH);
    const topW = dist(quad[0], quad[1]);
    const botW = dist(quad[3], quad[2]);
    const leftH = dist(quad[0], quad[3]);
    const rightH = dist(quad[1], quad[2]);
    const avgW = (topW + botW) * 0.5;
    const avgH = (leftH + rightH) * 0.5;
    if (avgW < 20 || avgH < 20) return null;

    const ratio = avgW / avgH;
    const validLandscape = ratio >= 1.15 && ratio <= 2.2;
    const validPortrait = ratio >= 0.45 && ratio <= 0.87;
    if (!validLandscape && !validPortrait) return null;

    // Reject overly skewed trapezoids where opposite sides differ wildly.
    const wBalance = Math.min(topW, botW) / Math.max(topW, botW);
    const hBalance = Math.min(leftH, rightH) / Math.max(leftH, rightH);
    if (wBalance < 0.55 || hBalance < 0.55) return null;

    return quad;
  };

  // Strategy A: Flood-fill background starting from image perimeter.
  const isBg = new Uint8Array(n);
  const bgQueue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;
  const seed = (x: number, y: number) => {
    const p = y * w + x;
    if (isBg[p]) return;
    if (bgDist[p] < bgThresh * 1.15 && edge[p] < edgeThresh * 1.1) {
      isBg[p] = 1;
      bgQueue[qTail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (qHead < qTail) {
    const cur = bgQueue[qHead++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const visit = (np: number) => {
      if (isBg[np]) return;
      if (bgDist[np] < bgThresh && edge[np] < edgeThresh) {
        isBg[np] = 1;
        bgQueue[qTail++] = np;
      }
    };
    if (cx > 0) visit(cur - 1);
    if (cx < w - 1) visit(cur + 1);
    if (cy > 0) visit(cur - w);
    if (cy < h - 1) visit(cur + w);
  }

  const fgMaskA = new Uint8Array(n);
  for (let i = 0; i < n; i++) fgMaskA[i] = isBg[i] ? 0 : 1;
  const quadA = extractQuadFromMask(fgMaskA);
  if (quadA) return { quad: quadA, confidence: 'auto' };

  // Strategy B: Pure background-difference foreground mask (works well for dark tables).
  const fgMaskB = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    fgMaskB[i] = bgDist[i] >= bgThresh ? 1 : 0;
  }
  const quadB = extractQuadFromMask(fgMaskB);
  if (quadB) return { quad: quadB, confidence: 'auto' };

  // Strategy C: Strong edge density mask when background color matches card tone.
  const edgeMask = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (edge[p] >= edgeThresh) {
        edgeMask[p] = 1;
        edgeMask[p - 1] = 1;
        edgeMask[p + 1] = 1;
        edgeMask[p - w] = 1;
        edgeMask[p + w] = 1;
      }
    }
  }
  // Fill bounding interior of connected edge cluster only if clearly framed.
  const quadC = extractQuadFromMask(edgeMask);
  if (quadC) return { quad: quadC, confidence: 'auto' };

  return fallback();
}

/** Solve 8x8 linear system A * x = b via Gaussian elimination with partial pivoting. */
function solve8x8(A: number[][], b: number[]): number[] | null {
  const m = 8;
  const mat = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < m; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(mat[col][col]);
    for (let row = col + 1; row < m; row++) {
      const val = Math.abs(mat[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = mat[col];
      mat[col] = mat[pivotRow];
      mat[pivotRow] = tmp;
    }
    const pivot = mat[col][col];
    for (let j = col; j <= m; j++) mat[col][j] /= pivot;
    for (let row = 0; row < m; row++) {
      if (row === col) continue;
      const factor = mat[row][col];
      for (let j = col; j <= m; j++) {
        mat[row][j] -= factor * mat[col][j];
      }
    }
  }
  return mat.map((row) => row[m]);
}

/** Homography mapping destination (dx, dy) -> source (sx, sy). */
function computeHomography(srcPts: Point2D[], dstPts: Point2D[]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const dx = dstPts[i].x;
    const dy = dstPts[i].y;
    const sx = srcPts[i].x;
    const sy = srcPts[i].y;
    A.push([dx, dy, 1, 0, 0, 0, -dx * sx, -dy * sx]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -dx * sy, -dy * sy]);
    b.push(sy);
  }
  const h = solve8x8(A, b);
  if (!h) return null;
  return [...h, 1];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function applyEnhancementFilter(
  imgData: ImageData,
  filter: IdCardFilter,
): void {
  if (filter === 'original') return;

  const { data, width, height } = imgData;
  const n = width * height;

  // Build luminance histogram for percentile white/black point stretch.
  const hist = new Uint32Array(256);
  const lum = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    lum[p] = y;
    hist[clampByte(y)]++;
  }

  const findPercentile = (pct: number): number => {
    const target = Math.floor(n * pct);
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };

  if (filter === 'color_scan') {
    const blackPt = Math.min(85, findPercentile(0.015));
    const whitePt = Math.max(175, findPercentile(0.965));
    const span = Math.max(48, whitePt - blackPt);

    for (let p = 0; p < n; p++) {
      const i = p * 4;
      // Lift white-point and gently deepen shadows.
      let r = ((data[i] - blackPt) / span) * 255;
      let g = ((data[i + 1] - blackPt) / span) * 255;
      let b = ((data[i + 2] - blackPt) / span) * 255;

      // Subtle S-curve contrast around midpoint for crisp card text.
      const curve = (v: number) => {
        const t = Math.min(1, Math.max(0, v / 255));
        const s = t * t * (3 - 2 * t);
        return (t * 0.62 + s * 0.38) * 255;
      };
      r = curve(r);
      g = curve(g);
      b = curve(b);

      // Gentle saturation boost (+10%) so official emblems stay natural.
      const avg = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = 1.1;
      data[i] = clampByte(avg + (r - avg) * sat);
      data[i + 1] = clampByte(avg + (g - avg) * sat);
      data[i + 2] = clampByte(avg + (b - avg) * sat);
      data[i + 3] = 255;
    }

    // Light 3x3 unsharp mask on RGB to sharpen small Aadhaar/PAN digits.
    const copy = new Uint8ClampedArray(data);
    const amount = 0.28;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const blur =
            (copy[i - width * 4 + c] +
              copy[i + width * 4 + c] +
              copy[i - 4 + c] +
              copy[i + 4 + c] +
              copy[i + c] * 4) /
            8;
          data[i + c] = clampByte(copy[i + c] + (copy[i + c] - blur) * amount);
        }
      }
    }
    return;
  }

  // 'bw_scan': Shadow-normalised Xerox monochrome via integral image local mean.
  const stride = width + 1;
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowBase = y * width;
    const intRow = (y + 1) * stride;
    const prevIntRow = y * stride;
    for (let x = 0; x < width; x++) {
      rowSum += lum[rowBase + x];
      integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
    }
  }

  const radius = Math.max(12, Math.round(width / 26));
  const globalBlack = Math.min(90, findPercentile(0.03));
  const globalWhite = Math.max(165, findPercentile(0.92));
  const globalSpan = Math.max(45, globalWhite - globalBlack);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const localMean = Math.max(25, sum / area);

      const p = y * width + x;
      const val = lum[p];

      // Normalize out uneven phone shadow, blended with global stretch so photos stay legible.
      const shadowNorm = Math.min(255, (val / localMean) * 232);
      const globalNorm = Math.min(255, Math.max(0, ((val - globalBlack) / globalSpan) * 255));
      let out = shadowNorm * 0.62 + globalNorm * 0.38;

      // Crisp Xerox tone curve: push near-white paper to pure white, darken ink.
      if (out > 208) out = 255;
      else if (out < 62) out *= 0.65;
      else {
        const t = (out - 62) / (208 - 62);
        out = Math.pow(t, 1.35) * 255;
      }

      const b = clampByte(out);
      const i = p * 4;
      data[i] = b;
      data[i + 1] = b;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
}

/**
 * Perspective-warps the selected 4-corner quad into a flat ID-1 rectangle
 * and applies the chosen scan enhancement filter.
 */
export function warpPerspectiveAndEnhance(
  source: HTMLCanvasElement | HTMLImageElement,
  quad: IdCardQuad,
  filter: IdCardFilter,
  outWidth = WARP_CARD_WIDTH,
  outHeight = WARP_CARD_HEIGHT,
): string {
  const srcW = source instanceof HTMLCanvasElement ? source.width : source.naturalWidth || source.width;
  const srcH = source instanceof HTMLCanvasElement ? source.height : source.naturalHeight || source.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) throw new Error('Canvas context unavailable.');
  srcCtx.drawImage(source, 0, 0, srcW, srcH);
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  const srcPts: Point2D[] = quad.map((pt) => ({
    x: pt.x * (srcW - 1),
    y: pt.y * (srcH - 1),
  }));
  const dstPts: Point2D[] = [
    { x: 0, y: 0 },
    { x: outWidth - 1, y: 0 },
    { x: outWidth - 1, y: outHeight - 1 },
    { x: 0, y: outHeight - 1 },
  ];

  const H = computeHomography(srcPts, dstPts);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outWidth;
  outCanvas.height = outHeight;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Canvas context unavailable.');

  if (!H) {
    // Graceful fallback if corners are degenerate.
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, outWidth, outHeight);
    outCtx.drawImage(source, 0, 0, outWidth, outHeight);
    return outCanvas.toDataURL('image/jpeg', 0.92);
  }

  const outImg = outCtx.createImageData(outWidth, outHeight);
  const outData = outImg.data;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;

  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const denom = h6 * x + h7 * y + h8;
      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;
      const outIdx = (y * outWidth + x) * 4;

      if (sx < 0 || sy < 0 || sx >= srcW - 1 || sy >= srcH - 1) {
        outData[outIdx] = 255;
        outData[outIdx + 1] = 255;
        outData[outIdx + 2] = 255;
        outData[outIdx + 3] = 255;
        continue;
      }

      // Bilinear interpolation for smooth perspective text & edges.
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + srcW * 4;
      const i11 = i01 + 4;

      outData[outIdx] = clampByte(
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11,
      );
      outData[outIdx + 1] = clampByte(
        srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11,
      );
      outData[outIdx + 2] = clampByte(
        srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11,
      );
      outData[outIdx + 3] = 255;
    }
  }

  applyEnhancementFilter(outImg, filter);
  outCtx.putImageData(outImg, 0, 0);
  return outCanvas.toDataURL('image/jpeg', 0.92);
}

function drawCutMarks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
): void {
  const gap = 8 * scale;
  const len = 18 * scale;
  ctx.save();
  ctx.strokeStyle = '#9E9A92';
  ctx.lineWidth = Math.max(1, 1.4 * scale);

  // Subtle dashed outer guide frame directly around card edge.
  ctx.save();
  ctx.setLineDash([8 * scale, 6 * scale]);
  ctx.strokeStyle = '#C8C3B9';
  ctx.lineWidth = Math.max(1, 1.1 * scale);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();

  // Four corner crop ticks.
  ctx.beginPath();
  // Top-left
  ctx.moveTo(x - gap - len, y); ctx.lineTo(x - gap, y);
  ctx.moveTo(x, y - gap - len); ctx.lineTo(x, y - gap);
  // Top-right
  ctx.moveTo(x + w + gap, y); ctx.lineTo(x + w + gap + len, y);
  ctx.moveTo(x + w, y - gap - len); ctx.lineTo(x + w, y - gap);
  // Bottom-right
  ctx.moveTo(x + w + gap, y + h); ctx.lineTo(x + w + gap + len, y + h);
  ctx.moveTo(x + w, y + h + gap); ctx.lineTo(x + w, y + h + gap + len);
  // Bottom-left
  ctx.moveTo(x - gap - len, y + h); ctx.lineTo(x - gap, y + h);
  ctx.moveTo(x, y + h + gap); ctx.lineTo(x, y + h + gap + len);
  ctx.stroke();
  ctx.restore();
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export A4 sheet image.'));
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Composes straightened Front and Back ID card scans onto a single true-scale A4 sheet.
 * `side_by_side` places both cards cleanly across the top band so the lower 2/3 can be reused.
 * `stacked` centers both cards vertically on one side of A4.
 */
export async function composeIdCardA4Sheet(
  frontDataUrl: string | null,
  backDataUrl: string | null,
  layout: IdCardLayout,
  options?: { forPreview?: boolean },
): Promise<ComposedA4Result> {
  const forPreview = Boolean(options?.forPreview);
  const scale = forPreview ? 0.5 : 1;

  const sheetW = Math.round(A4_PX_WIDTH * scale);
  const sheetH = Math.round(A4_PX_HEIGHT * scale);
  const cardW = Math.round(CARD_PX_WIDTH * scale);
  const cardH = Math.round(CARD_PX_HEIGHT * scale);

  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, sheetW, sheetH);

  let slots: Array<{ label: string; x: number; y: number; url: string | null }>;
  if (layout === 'side_by_side') {
    const topY = Math.round(140 * scale);
    const gapX = Math.round(80 * scale);
    const startX = Math.round((sheetW - (cardW * 2 + gapX)) / 2);
    slots = [
      { label: 'FRONT SIDE', x: startX, y: topY, url: frontDataUrl },
      { label: 'BACK SIDE', x: startX + cardW + gapX, y: topY, url: backDataUrl },
    ];
  } else {
    const gapY = Math.round(160 * scale);
    const startY = Math.round((sheetH - (cardH * 2 + gapY)) / 2);
    const x = Math.round((sheetW - cardW) / 2);
    slots = [
      { label: 'FRONT SIDE', x, y: startY, url: frontDataUrl },
      { label: 'BACK SIDE', x, y: startY + cardH + gapY, url: backDataUrl },
    ];
  }

  for (const slot of slots) {
    if (slot.url) {
      const img = await loadHtmlImage(slot.url);
      ctx.drawImage(img, slot.x, slot.y, cardW, cardH);
      drawCutMarks(ctx, slot.x, slot.y, cardW, cardH, scale);
    } else if (forPreview) {
      // Show subtle slot guides in preview only — never baked into final print file.
      ctx.save();
      ctx.fillStyle = '#F8F6F1';
      ctx.fillRect(slot.x, slot.y, cardW, cardH);
      ctx.setLineDash([8 * scale, 6 * scale]);
      ctx.strokeStyle = '#CBC2B3';
      ctx.lineWidth = Math.max(1, 2 * scale);
      ctx.strokeRect(slot.x, slot.y, cardW, cardH);
      ctx.setLineDash([]);
      ctx.fillStyle = '#70685D';
      ctx.font = `600 ${Math.round(24 * scale)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(slot.label, slot.x + cardW / 2, slot.y + cardH / 2 - 12 * scale);
      ctx.font = `500 ${Math.round(18 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#8F877B';
      ctx.fillText('85.6 × 54 mm', slot.x + cardW / 2, slot.y + cardH / 2 + 20 * scale);
      ctx.restore();
    }
  }

  // Subtle horizontal fold/reuse cue line in side-by-side preview only.
  if (forPreview && layout === 'side_by_side') {
    const lineY = Math.round(740 * scale);
    ctx.save();
    ctx.setLineDash([10 * scale, 8 * scale]);
    ctx.strokeStyle = '#E2DBD0';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    ctx.moveTo(Math.round(80 * scale), lineY);
    ctx.lineTo(sheetW - Math.round(80 * scale), lineY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#9A9286';
    ctx.font = `500 ${Math.round(20 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Bottom 2/3 left blank for reuse or trimming', sheetW / 2, lineY + 34 * scale);
    ctx.restore();
  }

  if (forPreview) {
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.85),
      file: null,
    };
  }

  const blob = await canvasToBlob(canvas, 0.94);
  const fileName =
    layout === 'stacked' ? 'id-card-a4-stacked.jpg' : 'id-card-a4-side-by-side.jpg';
  const file = new File([blob], fileName, { type: 'image/jpeg' });
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  return { dataUrl, file };
}
