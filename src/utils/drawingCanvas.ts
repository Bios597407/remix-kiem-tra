/* In tờ vẽ ra ảnh PNG 300 điểm/inch và gắn vào câu hỏi. */
import type { QuestionItem, SgkFigure } from '../types/exam';
import { kindOf, TEXT, writeQuestion, type DrawingSpec, type Params, type Sheet, type Stroke } from './drawings';

const DOTS = 12;                                                       // điểm ảnh trên mỗi mm giấy
const WIDTH: Record<Stroke, number> = { dam: 0.5, manh: 0.25, dut: 0.25, tam: 0.25 };
/** Chia nét đứt, nét gạch chấm cho vừa chiều dài, để hai đầu luôn là nét gạch và chạm đúng đường bao. */
const dashes = (s: Stroke, length: number): number[] => {
  if (s === 'dut') { const n = Math.max(2, Math.round((length + 1) / 3)); return [(length - (n - 1)) / n, 1]; }
  if (s === 'tam') { const n = Math.max(2, Math.round((length + 2.2) / 8.2)); return [(length - (n - 1) * 2.2) / n, 0.8, 0.6, 0.8]; }
  return [];
};

export function sheetPng(sheet: Sheet): { dataUrl: string; width: number; height: number } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sheet.width * DOTS);
  canvas.height = Math.round(sheet.height * DOTS);
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(DOTS, DOTS);
  c.strokeStyle = c.fillStyle = '#000';
  c.lineCap = 'butt'; c.lineJoin = 'miter';
  const stroke = (s: Stroke, length = 0) => { c.lineWidth = WIDTH[s]; c.setLineDash(dashes(s, length)); if (s === 'dam') c.lineCap = 'square'; else c.lineCap = 'butt'; c.stroke(); };
  for (const m of sheet.marks) {
    if (m.t === 'line') { c.beginPath(); c.moveTo(m.x1, m.y1); c.lineTo(m.x2, m.y2); stroke(m.s, Math.hypot(m.x2 - m.x1, m.y2 - m.y1)); }
    else if (m.t === 'circle') { c.beginPath(); c.arc(m.x, m.y, m.r, 0, Math.PI * 2); stroke(m.s); }
    else if (m.t === 'arrow') {
      c.save(); c.translate(m.x, m.y); c.rotate(m.a); c.beginPath(); c.moveTo(0, 0); c.lineTo(-2.8, -0.48); c.lineTo(-2.8, 0.48); c.closePath(); c.fill(); c.restore();
    }
  }
  // Chữ vẽ sau cùng, có nền trắng để không nét nào cắt qua chữ số
  c.font = `${TEXT}px Arial, "Liberation Sans", Helvetica, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  for (const m of sheet.marks) {
    if (m.t !== 'text') continue;
    c.save(); c.translate(m.x, m.y); if (m.up) c.rotate(-Math.PI / 2);
    const w = c.measureText(m.text).width;
    c.fillStyle = '#fff'; c.fillRect(-w / 2 - 0.3, -TEXT * 0.78, w + 0.6, TEXT * 0.84);
    c.fillStyle = '#000'; c.fillText(m.text, 0, 0); c.restore();
  }
  return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
}

export function drawingFigure(kindId: string, params: Params): SgkFigure {
  const kind = kindOf(kindId), sheet = kind.draw(params);
  return {
    id: `BV-${kindId}-${kind.fields.map(({ key }) => params[key]).join('-')}`, docId: 'ban-ve', docName: 'Bản vẽ do app vẽ', page: 0, box: [0, 0, 1000, 1000],
    label: kind.name, caption: '', approved: true, widthCm: sheet.width / 10, ...sheetPng(sheet),
  };
}

export const TYPE_OF = { mcq_single: 'NLC', true_false_group: 'DS', short_answer: 'TLN' } as const;
export type DrawnType = 'NLC' | 'DS' | 'TLN';

/** Nội dung câu có bản vẽ cho mã đề thứ `index` (0 là mã gốc). */
export function drawnContent(spec: DrawingSpec, type: DrawnType, index = 0): Pick<QuestionItem, 'question' | 'correctAnswer' | 'explanation' | 'options' | 'subItems' | 'figure' | 'drawing'> {
  const { params, written } = writeQuestion(spec, type, index);
  return { ...written, figure: drawingFigure(spec.kind, params), drawing: spec };
}

/** Câu của mã đề thứ `index`: cùng dạng, cùng mức, nhưng bộ số, hình và đáp án riêng. */
export function drawnVariant(q: QuestionItem, index: number): QuestionItem {
  const type = TYPE_OF[q.type as keyof typeof TYPE_OF];
  if (!q.drawing || !type || !index) return q;
  const next = drawnContent(q.drawing, type, index);
  return { ...q, ...next, options: next.options ?? q.options, subItems: next.subItems?.map((s, i) => ({ ...s, level: q.subItems?.[i]?.level })) as QuestionItem['subItems'] };
}
