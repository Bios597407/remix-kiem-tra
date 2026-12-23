/**
 * Một hình SGK dùng cho nhiều câu (vd "Hình 11.2"):
 * - Nhận diện cùng hình theo SỐ HÌNH chuẩn hóa ("Hình 11.2" / "hình 11,2" / "H11.2" / "H.11.2" → "11.2").
 * - Gắn một ảnh cho mọi câu cùng hình còn thiếu ảnh.
 * - Xuất Word: cùng một ảnh (trùng số hình hoặc trùng dữ liệu ảnh) chỉ in đầy đủ ở câu đầu tiên dùng hình trong đề;
 *   các câu sau in dòng "(Xem Hình 11.2 ở Câu k, Phần …)". Luật P3 không đổi: câu dùng chung hình vẫn là câu hình vẽ.
 */
import type { MaterialImage, QuestionItem, QuestionMaterial } from '../types/exam';

const FIG_NUM = /(?<!\p{L})(?:hình|h)\s*\.?\s*(\d+(?:\s*[.,]\s*\d+)*)/iu;

/** Số hình chuẩn hóa trong một chuỗi ("Hình 11.2 SGK…" → "11.2"); không có → undefined. */
export function figureNumber(text: string | undefined): string | undefined {
  const m = FIG_NUM.exec(String(text ?? '').normalize('NFC'));
  return m ? m[1].replace(/\s+/g, '').replace(/,/g, '.') : undefined;
}

const isFigure = (m: QuestionMaterial | undefined): m is QuestionMaterial => !!m && (m.type === 'hinh' || m.type === 'so_do');

/** Khóa hình của học liệu (theo số hình trong figureRef, rồi tiêu đề); chỉ với hình/sơ đồ. */
export function figureKey(m: QuestionMaterial | undefined): string | undefined {
  if (!isFigure(m)) return undefined;
  const n = figureNumber(m.figureRef) ?? figureNumber(m.title);
  return n ? `hinh:${n}` : undefined;
}

/** Khóa gom nhóm câu cùng hình: số hình; không có số thì tên hình. */
export function figureGroupKey(m: QuestionMaterial | undefined): string | undefined {
  if (!isFigure(m)) return undefined;
  return figureKey(m) ?? `ten:${figureLabel(m).toLowerCase()}`;
}

/** Tên hiển thị của hình: "Hình 11.2" (hoặc figureRef/tiêu đề khi không có số). */
export function figureLabel(m: QuestionMaterial | undefined): string {
  const n = figureNumber(m?.figureRef) ?? figureNumber(m?.title);
  return n ? `Hình ${n}` : (m?.figureRef?.trim() || m?.title?.trim() || 'hình SGK');
}

export const hasFigureImage = (m: QuestionMaterial | undefined) => !!m?.image?.dataUrl?.startsWith('data:image/');

/** Các câu tham chiếu cùng hình (cùng khóa figureGroupKey) mà CHƯA có ảnh — trừ câu `exceptId`. */
export function questionsMissingFigure(questions: QuestionItem[], key: string | undefined, exceptId?: string): QuestionItem[] {
  if (!key) return [];
  return questions.filter((q) => q.id !== exceptId && figureGroupKey(q.material) === key && !hasFigureImage(q.material));
}

/** Gắn ảnh cho câu (giữ nguyên các trường học liệu khác). */
export function withFigureImage(q: QuestionItem, image: MaterialImage): QuestionItem {
  return q.material ? { ...q, material: { ...q.material, image } } : q;
}

/** Gắn cùng một ảnh cho mọi câu cùng hình còn thiếu ảnh; trả về các câu đã đổi. */
export function attachFigureToAll(questions: QuestionItem[], key: string, image: MaterialImage): QuestionItem[] {
  return questionsMissingFigure(questions, key).map((q) => withFigureImage(q, image));
}

/** Sổ ghi hình đã in trong MỘT tệp Word: lần đầu in đầy đủ, lần sau trả về chỗ đã in. */
export interface FigureRegistry {
  /** Trả về nơi hình đã in trước đó (vd "Câu 2, Phần I"), hoặc undefined và ghi nhận `where` là lần in đầu. */
  claim(m: QuestionMaterial, where: string): string | undefined;
}

export function createFigureRegistry(): FigureRegistry {
  const seen = new Map<string, string>();
  return {
    claim(m, where) {
      if (!isFigure(m) || !hasFigureImage(m)) return undefined;
      const keys = [figureKey(m), `img:${m.image!.dataUrl}`].filter((k): k is string => !!k);
      const prev = keys.map((k) => seen.get(k)).find(Boolean);
      if (prev) return prev;
      keys.forEach((k) => seen.set(k, where));
      return undefined;
    },
  };
}

/** Dòng thay thế cho hình đã in ở câu trước. */
export function seeFigureText(m: QuestionMaterial, where: string): string {
  return `(Xem ${figureLabel(m)} ở ${where})`;
}
