import { MaterialChart, QuestionMaterial } from '../types/exam';

/**
 * Hình học đồ thị dùng chung cho SVG (màn hình/in) và canvas (ảnh PNG chèn vào Word).
 * Đề in đen trắng: các dãy phân biệt bằng nét đứt + kí hiệu điểm, không dựa vào màu.
 */

export const CHART_DASHES: number[][] = [[], [6, 4], [2, 3], [10, 3, 2, 3]];
export const CHART_MARKERS = ['circle', 'square', 'triangle', 'diamond'] as const;

function niceStep(range: number, target = 5): number {
  if (!(range > 0)) return 1;
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

function niceRange(min: number, max: number): { min: number; max: number; step: number; ticks: number[] } {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep(max - min);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return { min: lo, max: hi, step, ticks };
}

export function formatTick(v: number): string {
  const s = Math.abs(v) >= 1000 || Number.isInteger(v) ? String(Math.round(v * 1000) / 1000) : String(Number(v.toPrecision(4)));
  return s.replace('.', ',');
}

export interface ChartGeometry {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  xTicks: number[];
  yTicks: number[];
  x: (v: number) => number;
  y: (v: number) => number;
}

export function chartGeometry(chart: MaterialChart, width = 520, height = 300): ChartGeometry {
  const pts = chart.series.flatMap((s) => s.points);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const xr = niceRange(Math.min(...xs, 0), Math.max(...xs, 1));
  const yr = niceRange(Math.min(...ys, 0), Math.max(...ys, 1));
  const left = 58;
  const right = width - 16;
  const top = chart.series.length > 1 ? 34 : 16;
  const bottom = height - 46;
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    xTicks: xr.ticks,
    yTicks: yr.ticks,
    x: (v) => left + ((v - xr.min) / (xr.max - xr.min || 1)) * (right - left),
    y: (v) => bottom - ((v - yr.min) / (yr.max - yr.min || 1)) * (bottom - top),
  };
}

/** Bề rộng tối đa ảnh trong Word (px ở 96 dpi ≈ 15 cm) và kích thước ảnh đồ thị chèn vào Word (px). */
export const DOCX_MAX_IMAGE_PX = 560;
/** Chiều cao tối đa ảnh trong Word (px ≈ 13,2 cm): ảnh dọc (sơ đồ cao) không tràn quá một trang và còn chỗ cho câu dẫn. */
export const DOCX_MAX_IMAGE_HEIGHT_PX = 500;
export const DOCX_CHART_PX = { width: 520, height: 300 } as const;
const TWIP_PER_PX = 15;

/** Kích thước (px) ảnh chèn vào Word sau khi thu cho vừa bề rộng và chiều cao tối đa (giữ tỉ lệ). */
export function docxImageSize(width: number, height: number): { width: number; height: number } {
  const ratio = Math.min(1, DOCX_MAX_IMAGE_PX / Math.max(1, width), DOCX_MAX_IMAGE_HEIGHT_PX / Math.max(1, height));
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

/**
 * Ước lượng chiều cao (twip) khối học liệu trong Word để tính số trang:
 * dòng chú thích + (bảng: số hàng × chiều cao hàng | đồ thị: ảnh 520×300 px | hình: ảnh theo kích thước chèn).
 */
export function materialHeightTw(m: QuestionMaterial | undefined, lineTw: number): number {
  if (!m) return 0;
  const caption = lineTw + 100;
  if (m.type === 'bang' && m.table) return caption + (m.table.rows.length + 1) * (lineTw + 60) + 60;
  if (m.type === 'do_thi' && m.chart) return caption + DOCX_CHART_PX.height * TWIP_PER_PX + 100;
  if ((m.type === 'hinh' || m.type === 'so_do') && m.image) return caption + docxImageSize(m.image.width, m.image.height).height * TWIP_PER_PX + 100;
  return caption;
}

/** Vẽ đồ thị ra PNG (Uint8Array) bằng canvas trình duyệt; môi trường không có canvas → null. */
export function renderChartPng(chart: MaterialChart, width = DOCX_CHART_PX.width * 2, height = DOCX_CHART_PX.height * 2): { data: Uint8Array; width: number; height: number } | null {
  if (typeof document === 'undefined') return null;
  try {
    const scale = 2;
    const g = chartGeometry(chart, width / scale, height / scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, g.width, g.height);
    ctx.strokeStyle = '#d4d4d4';
    ctx.lineWidth = 0.6;
    ctx.font = '11px "Times New Roman", serif';
    ctx.fillStyle = '#000000';
    g.yTicks.forEach((t) => {
      ctx.beginPath();
      ctx.moveTo(g.left, g.y(t));
      ctx.lineTo(g.right, g.y(t));
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatTick(t), g.left - 6, g.y(t));
    });
    g.xTicks.forEach((t) => {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(formatTick(t), g.x(t), g.bottom + 5);
    });
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(g.left, g.top - 6);
    ctx.lineTo(g.left, g.bottom);
    ctx.lineTo(g.right + 6, g.bottom);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(chart.xLabel, (g.left + g.right) / 2, g.height - 8);
    ctx.save();
    ctx.translate(14, (g.top + g.bottom) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(chart.yLabel, 0, 0);
    ctx.restore();
    chart.series.forEach((s, i) => {
      ctx.setLineDash(CHART_DASHES[i % CHART_DASHES.length]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      s.points.forEach(([px, py], j) => (j ? ctx.lineTo(g.x(px), g.y(py)) : ctx.moveTo(g.x(px), g.y(py))));
      ctx.stroke();
      ctx.setLineDash([]);
      s.points.forEach(([px, py]) => drawMarker(ctx, CHART_MARKERS[i % CHART_MARKERS.length], g.x(px), g.y(py)));
      if (chart.series.length > 1) {
        const lx = g.left + 8 + i * 130;
        ctx.setLineDash(CHART_DASHES[i % CHART_DASHES.length]);
        ctx.beginPath();
        ctx.moveTo(lx, 14);
        ctx.lineTo(lx + 24, 14);
        ctx.stroke();
        ctx.setLineDash([]);
        drawMarker(ctx, CHART_MARKERS[i % CHART_MARKERS.length], lx + 12, 14);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.name, lx + 30, 14);
      }
    });
    const dataUrl = canvas.toDataURL('image/png');
    const bytes = dataUrlToBytes(dataUrl);
    return bytes ? { data: bytes, width, height } : null;
  } catch {
    return null;
  }
}

function drawMarker(ctx: CanvasRenderingContext2D, kind: (typeof CHART_MARKERS)[number], x: number, y: number) {
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  if (kind === 'circle') ctx.arc(x, y, 3, 0, Math.PI * 2);
  else if (kind === 'square') ctx.rect(x - 3, y - 3, 6, 6);
  else if (kind === 'triangle') {
    ctx.moveTo(x, y - 3.5);
    ctx.lineTo(x + 3.5, y + 3);
    ctx.lineTo(x - 3.5, y + 3);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x + 4, y);
    ctx.lineTo(x, y + 4);
    ctx.lineTo(x - 4, y);
    ctx.closePath();
  }
  ctx.fill();
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const comma = dataUrl.indexOf(',');
  if (comma < 0 || !/;base64$/.test(dataUrl.slice(0, comma))) return null;
  try {
    const bin = atob(dataUrl.slice(comma + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function imageTypeOf(dataUrl: string): 'png' | 'jpg' | 'gif' | 'bmp' | null {
  const m = /^data:image\/(png|jpe?g|gif|bmp)/i.exec(dataUrl);
  if (!m) return null;
  const t = m[1].toLowerCase();
  return t === 'jpeg' || t === 'jpg' ? 'jpg' : (t as 'png' | 'gif' | 'bmp');
}

/** Giới hạn ảnh gắn vào câu. */
export const IMAGE_MAX_INPUT_BYTES = 12 * 1024 * 1024;
export const IMAGE_MAX_STORED_CHARS = 450 * 1024;

/**
 * Đọc + nén ảnh giáo viên tải lên (trình duyệt): thu về cạnh dài ≤ 1600px, JPEG (hoặc PNG nếu nhỏ),
 * giảm dần chất lượng cho tới khi dataURL ≤ IMAGE_MAX_STORED_CHARS.
 */
export async function compressImageFile(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!file.type.startsWith('image/')) throw new Error('Chỉ nhận tệp ảnh (PNG, JPG…).');
  if (file.size > IMAGE_MAX_INPUT_BYTES) throw new Error('Ảnh quá lớn (> 12 MB).');
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không đọc được ảnh.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Tệp ảnh hỏng hoặc không hỗ trợ.'));
    el.src = src;
  });
  const naturalW = img.naturalWidth;
  const naturalH = img.naturalHeight;
  if (src.length <= IMAGE_MAX_STORED_CHARS && /^data:image\/(png|jpe?g)/i.test(src)) {
    return { dataUrl: src, width: naturalW, height: naturalH };
  }
  for (const [maxSide, quality] of [[1600, 0.85], [1400, 0.78], [1200, 0.72], [1000, 0.66], [900, 0.6]] as const) {
    const ratio = Math.min(1, maxSide / Math.max(naturalW, naturalH));
    const w = Math.round(naturalW * ratio);
    const h = Math.round(naturalH * ratio);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= IMAGE_MAX_STORED_CHARS) return { dataUrl: out, width: w, height: h };
  }
  throw new Error('Không nén được ảnh xuống dưới 450 KB; hãy cắt ảnh gọn hơn.');
}
