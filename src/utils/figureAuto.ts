/**
 * Phần THUẦN (chạy được trong Node, có test) của việc tự lấy hình SGK cho đề:
 *  - Đọc danh mục hình Gemini trả về (số hình, trang, khung box_2d thang 0–1000) và kiểm tra hợp lệ.
 *  - Đổi khung 0–1000 sang điểm ảnh của trang, chọn tỉ lệ dựng trang để ảnh cắt đủ nét (cạnh ngắn ≥ 300 px).
 *  - Tìm các cụm "cứ 3 câu" chưa có câu hình vẽ và chọn câu sẽ được viết lại thành câu dùng hình CÓ THẬT trong SGK.
 *  - Gộp câu Gemini viết lại vào câu cũ (giữ id, phần, loại, mức, điểm, vị trí ma trận) và loại câu viết lại không hợp lệ.
 * Phần gọi mạng/dựng trang nằm ở services/sourceFigures.ts và services/questionRewriter.ts.
 */
import type { CauItem, ChuDeItem, CognitiveLevel, MaterialImage, MaterialTable, QuestionItem, QuestionMaterial } from '../types/exam';
import { figureGroupKey, figureNumber, hasFigureImage } from './figureShare';
import { FIGURE_REF, FIGURE_EVERY_N_QUESTIONS, MIN_IMAGE_SHORT_EDGE, levelFromText, materialIssues, partOfQuestion, plannedSlots, questionContentHash, subjectProfile } from './examPrinciples';
import { getAllNoiDungList } from './cv7991Engine';
import { normalizeExamQuestions } from './dataNormalizer';
import { checkAnswerIntegrity } from './answerIntegrity';

/** Một hình có số hiệu trong tài liệu SGK (scan/PDF/ảnh) đã được định vị. */
export interface SourceFigure {
  /** Số hình chuẩn hóa, vd "11.2". */
  number: string;
  /** Tên hiển thị, vd "Hình 11.2". */
  label: string;
  caption: string;
  /** Mô tả ngắn nội dung hình (bộ phận, chữ trong hình) — để AI chọn hình cho câu hỏi. */
  description: string;
  docId: string;
  docName: string;
  /** Số trang trong tệp (bắt đầu từ 1). */
  page: number;
  /** [ymin, xmin, ymax, xmax] thang 0–1000 trên trang. */
  box: [number, number, number, number];
}

/** Một bảng số liệu có số hiệu trong SGK (chép nguyên văn để dùng làm học liệu, không bịa số). */
export interface SourceTable {
  number: string;
  label: string;
  title: string;
  table: MaterialTable;
  docId: string;
  docName: string;
  page: number;
}

export interface SourceInventory {
  figures: SourceFigure[];
  tables: SourceTable[];
}

/** Trang ảnh đã gửi cho Gemini (theo thứ tự "TRANG 1, 2, …" trong yêu cầu). */
export interface SentPage {
  docId: string;
  docName: string;
  page: number;
}

const num = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').trim()));

/** Khung 0–1000 hợp lệ (đủ 4 số, đúng thứ tự, không quá nhỏ). Trả khung đã kẹp về [0, 1000]. */
export function validBox(raw: unknown): [number, number, number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const b = raw.map(num);
  if (b.some((x) => !Number.isFinite(x))) return null;
  const [ymin, xmin, ymax, xmax] = b.map((x) => Math.max(0, Math.min(1000, x)));
  if (ymax - ymin < 30 || xmax - xmin < 30) return null;
  return [ymin, xmin, ymax, xmax];
}

/**
 * Đọc danh mục hình Gemini trả về. Mỗi phần tử: {"so_hieu": "Hình 11.2", "trang": k (thứ tự ảnh trang đã gửi),
 * "box_2d": [ymin, xmin, ymax, xmax], "chu_thich": "...", "mo_ta": "..."}. Bỏ mục thiếu số hình/trang/khung;
 * trùng số hình thì giữ khung lớn nhất.
 */
export function parseFigureInventory(parsed: unknown, pages: SentPage[]): SourceFigure[] {
  const obj = parsed as any;
  const arr: any[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(obj?.hinh) ? obj.hinh
      : parsed && typeof parsed === 'object' ? (Object.values(parsed as object).find(Array.isArray) as any[]) ?? [] : [];
  const byNum = new Map<string, SourceFigure>();
  const area = (f: SourceFigure) => (f.box[2] - f.box[0]) * (f.box[3] - f.box[1]);
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue;
    const n = figureNumber(String(it.so_hieu ?? it.hinh ?? it.label ?? ''));
    const idx = Math.round(num(it.trang ?? it.page));
    const sent = Number.isFinite(idx) ? pages[idx - 1] : undefined;
    const box = validBox(it.box_2d ?? it.box);
    if (!n || !sent || !box) continue;
    const fig: SourceFigure = {
      number: n,
      label: `Hình ${n}`,
      caption: String(it.chu_thich ?? it.caption ?? '').trim(),
      description: String(it.mo_ta ?? it.description ?? '').trim(),
      docId: sent.docId,
      docName: sent.docName,
      page: sent.page,
      box,
    };
    const prev = byNum.get(n);
    if (!prev || area(fig) > area(prev)) byNum.set(n, fig);
  }
  const key = (n: string) => n.split('.').map((x) => x.padStart(4, '0')).join('.');
  return [...byNum.values()].sort((a, b) => key(a.number).localeCompare(key(b.number)));
}

const tableNumber = (t: string) => (/(?<!\p{L})bảng\s*(\d+(?:\s*[.,]\s*\d+)*)/iu.exec(String(t ?? '').normalize('NFC')) ?? [])[1]?.replace(/\s+/g, '').replace(/,/g, '.');

/** Bảng số liệu trong danh mục ({"bang": [{"so_hieu", "trang", "tieu_de", "headers", "rows"}]}); bỏ bảng thiếu cột/dòng. */
export function parseTableInventory(parsed: unknown, pages: SentPage[]): SourceTable[] {
  const arr: any[] = Array.isArray((parsed as any)?.bang) ? (parsed as any).bang : [];
  const out = new Map<string, SourceTable>();
  for (const it of arr) {
    const n = tableNumber(String(it?.so_hieu ?? ''));
    const sent = pages[Math.round(num(it?.trang)) - 1];
    const headers = Array.isArray(it?.headers) ? it.headers.map((h: unknown) => String(h ?? '').trim()) : [];
    const rows = Array.isArray(it?.rows) ? it.rows.filter(Array.isArray).map((r: unknown[]) => r.map((c) => String(c ?? '').trim())) : [];
    if (!n || !sent || headers.length < 2 || !rows.length || rows.some((r: string[]) => r.length !== headers.length)) continue;
    if (!out.has(n)) out.set(n, { number: n, label: `Bảng ${n}`, title: String(it.tieu_de ?? '').trim(), table: { headers, rows }, docId: sent.docId, docName: sent.docName, page: sent.page });
  }
  return [...out.values()];
}

export function parseSourceInventory(parsed: unknown, pages: SentPage[]): SourceInventory {
  return { figures: parseFigureInventory(parsed, pages), tables: parseTableInventory(parsed, pages) };
}

export function tableListText(tables: SourceTable[]): string {
  return tables.map((t) => `- ${t.label}${t.title ? `: ${t.title}` : ''} (${t.docName}, trang ${t.page}) — cột: ${t.table.headers.join(' | ')}; ${t.table.rows.length} dòng: ${t.table.rows.map((r) => r.join(' | ')).join(' ; ')}`).join('\n');
}

/** Khung 0–1000 → vùng cắt theo điểm ảnh trên trang rộng w × cao h, nới thêm `pad` (tỉ lệ cạnh trang) mỗi phía. */
export function boxToPixels(box: [number, number, number, number], w: number, h: number, pad = 0.012) {
  const [ymin, xmin, ymax, xmax] = box;
  const x0 = Math.max(0, Math.floor((xmin / 1000 - pad) * w));
  const y0 = Math.max(0, Math.floor((ymin / 1000 - pad) * h));
  const x1 = Math.min(w, Math.ceil((xmax / 1000 + pad) * w));
  const y1 = Math.min(h, Math.ceil((ymax / 1000 + pad) * h));
  return { sx: x0, sy: y0, sw: Math.max(1, x1 - x0), sh: Math.max(1, y1 - y0) };
}

/** Tỉ lệ dựng trang (so với kích thước gốc pw × ph) để vùng hình có cạnh ngắn ≥ minShort px; kẹp trong [minScale, maxScale]. */
export function cropRenderScale(box: [number, number, number, number], pw: number, ph: number,
  minShort = MIN_IMAGE_SHORT_EDGE + 100, minScale = 2, maxScale = 6): number {
  const short = Math.min(((box[3] - box[1]) / 1000) * pw, ((box[2] - box[0]) / 1000) * ph);
  const need = short > 0 ? minShort / short : maxScale;
  return Math.min(maxScale, Math.max(minScale, need));
}

/** Kích thước ảnh lưu (thu nhỏ khi cạnh dài > maxLong, giữ tỉ lệ). */
export function fitLongEdge(w: number, h: number, maxLong = 1600): { width: number; height: number } {
  const r = Math.min(1, maxLong / Math.max(w, h));
  return { width: Math.round(w * r), height: Math.round(h * r) };
}

export function findFigure(m: QuestionMaterial | undefined, inventory: SourceFigure[]): SourceFigure | undefined {
  if (!m || (m.type !== 'hinh' && m.type !== 'so_do')) return undefined;
  const n = figureNumber(m.figureRef) ?? figureNumber(m.title);
  return n ? inventory.find((f) => f.number === n) : undefined;
}

export function autoCropNote(f: Pick<SourceFigure, 'docName' | 'page'>): string {
  return `cắt tự động từ ${f.docName} trang ${f.page} — GV xem lại`;
}

/** Gắn ảnh cắt cho câu: giữ học liệu cũ, ghi nguồn ảnh vào sourceNote. */
export function withCroppedImage(q: QuestionItem, f: SourceFigure, image: MaterialImage): QuestionItem {
  const m = q.material!;
  const note = autoCropNote(f);
  const sourceNote = (m.sourceNote?.trim() ? `${m.sourceNote.trim()}; ` : `${f.label} SGK; `) + `ảnh ${note}`;
  return { ...q, material: { ...m, image: { ...image, name: image.name ?? `${f.label} (${note})` }, sourceNote } };
}

/** Câu tính là câu hình vẽ cho luật "cứ 3 câu": hình/sơ đồ/đồ thị hợp lệ, hoặc hình có trong danh mục (sẽ tự cắt). */
export function isFigureQuestion(q: QuestionItem, inventory: SourceFigure[] = []): boolean {
  const m = q.material;
  if (!m || (m.type !== 'hinh' && m.type !== 'so_do' && m.type !== 'do_thi')) return false;
  if (!materialIssues(m).length) return true;
  return m.type !== 'do_thi' && !hasFigureImage(m) && !!findFigure(m, inventory)
    && materialIssues(m).every((x) => x.startsWith('chưa gắn ảnh thật') || x.startsWith('học liệu chưa ghi căn cứ'));
}

export interface FigureGap {
  part: QuestionItem['part'];
  roman: string;
  /** Số thứ tự câu trong phần (từ 1). */
  from: number;
  to: number;
  /** Câu chọn để viết lại thành câu dùng hình. */
  target: QuestionItem;
}

const lessonOf = (q: QuestionItem) => (String(q.source?.bai ?? q.topic ?? '').match(/(?<!\p{L})bài\s*(\d+)/iu) ?? [])[1];

/** Các cụm 3 câu trong từng phần chưa có câu hình vẽ, kèm câu được chọn để viết lại (ưu tiên câu cùng bài có hình). */
export function figureGaps(questions: QuestionItem[], subject: string, inventory: SourceFigure[] = []): FigureGap[] {
  if (subjectProfile(subject).group === 'van_su') return [];
  const lessonsWithFigures = new Set(inventory.map((f) => f.number.split('.')[0]));
  const present = (['part1', 'part2', 'part3', 'part4'] as const).filter((pt) => questions.some((q) => partOfQuestion(q) === pt));
  const ROMAN = ['I', 'II', 'III', 'IV'];
  const gaps: FigureGap[] = [];
  present.forEach((part, idx) => {
    const inPart = questions.filter((q) => partOfQuestion(q) === part);
    for (let i = 0; i < inPart.length; i += FIGURE_EVERY_N_QUESTIONS) {
      const group = inPart.slice(i, i + FIGURE_EVERY_N_QUESTIONS);
      if (group.some((q) => isFigureQuestion(q, inventory))) continue;
      const score = (q: QuestionItem) => (q.material ? 4 : 0) + (q.highDifferentiation ? 2 : 0)
        + (lessonsWithFigures.has(lessonOf(q) ?? '') ? 0 : 1);
      const target = [...group].sort((a, b) => score(a) - score(b))[0];
      gaps.push({ part, roman: ROMAN[idx], from: i + 1, to: i + group.length, target });
    }
  });
  return gaps;
}

/** Văn bản danh mục hình đưa vào prompt (để AI chỉ chọn hình có thật). */
export function figureListText(inventory: SourceFigure[]): string {
  return inventory.map((f) => `- ${f.label}${f.caption ? `: ${f.caption}` : ''}${f.description ? ` — nội dung: ${f.description}` : ''} (${f.docName}, trang ${f.page})`).join('\n');
}

export type RewriteMode = 'figure' | 'level' | 'table';

/**
 * Gộp câu AI viết lại vào câu cũ. Giữ id, phần, loại, mức, điểm, chủ đề, vị trí ý tự luận; nội dung mới thay toàn bộ.
 * Trả lỗi (giữ câu cũ) khi: sai dạng, Đúng/Sai không đủ ý cũ, tự luận đổi vị trí ý, đáp án không hợp lệ,
 * hoặc (mode 'figure') hình không có trong danh mục SGK.
 */
export function mergeRewrittenQuestion(orig: QuestionItem, raw: unknown, mode: RewriteMode, inventory: SourceFigure[] = [], tables: SourceTable[] = []):
  { question?: QuestionItem; error?: string } {
  if (!raw || typeof raw !== 'object') return { error: 'AI không trả câu viết lại' };
  const [n] = normalizeExamQuestions([{ ...(raw as object), part: orig.part, type: orig.type, id: orig.id }]);
  if (!n?.question?.trim()) return { error: 'câu viết lại rỗng' };
  const merged: QuestionItem = {
    ...orig,
    question: n.question,
    passage: n.passage,
    options: orig.type === 'mcq_single' ? n.options : orig.options,
    correctAnswer: n.correctAnswer,
    explanation: n.explanation,
    source: n.source ?? orig.source,
    isExtension: n.isExtension ?? false,
    context: n.context ?? orig.context,
    thinkingNote: n.thinkingNote ?? orig.thinkingNote,
    material: mode === 'figure' ? n.material : (n.material ?? orig.material),
    levelReview: undefined,
    levelConfirmed: undefined,
    answerCheck: undefined,
    answerConfirmed: undefined,
  };
  if (orig.type === 'mcq_single' && (merged.options?.length !== 4 || !/^[ABCD]$/.test(String(merged.correctAnswer ?? '').trim()))) {
    return { error: 'câu trắc nghiệm viết lại không đủ 4 phương án/đáp án A–D' };
  }
  if (orig.type === 'true_false_group') {
    const labels = (orig.subItems ?? []).map((s) => s.label);
    const got = n.subItems ?? [];
    if (got.length !== labels.length) return { error: `câu Đúng/Sai viết lại không đủ ${labels.length} ý` };
    merged.subItems = labels.map((label, i) => ({ ...got[i], id: orig.subItems![i].id, label }));
  }
  if (orig.type === 'essay') {
    if (orig.essayParts?.length) {
      const ids = orig.essayParts.map((p) => p.positionId);
      const got = n.essayParts ?? [];
      if (got.length !== ids.length || got.some((p, i) => p.positionId !== ids[i])) return { error: 'câu tự luận viết lại đổi các ý a/b của bảng phân bổ' };
      merged.essayParts = got;
    }
    merged.rubric = n.rubric?.length ? n.rubric : orig.rubric;
  }
  if (mode === 'figure') {
    const f = findFigure(merged.material, inventory);
    if (!f) return { error: `hình "${merged.material?.figureRef ?? '(không ghi)'}" không có trong danh mục hình của SGK` };
    merged.material = { ...merged.material!, figureRef: merged.material!.figureRef?.trim() || f.label, sourceNote: merged.material!.sourceNote?.trim() || `${f.label} SGK (${f.docName}, trang ${f.page})` };
  } else if (mode === 'table') {
    const r = raw as any;
    const withTable = applySourceTable(merged, r.tableRef ?? r.material?.tableRef ?? r.material?.title ?? r.material?.sourceNote, tables);
    if (!withTable) return { error: `bảng "${r.tableRef ?? r.material?.title ?? '(không ghi)'}" không có trong danh mục bảng của SGK` };
    merged.material = withTable.material;
  } else if (orig.material?.image && merged.material && !merged.material.image) {
    // Viết lại theo mức: giữ ảnh đã gắn nếu vẫn là cùng hình
    if (figureNumber(merged.material.figureRef) === figureNumber(orig.material.figureRef)) merged.material = { ...merged.material, image: orig.material.image };
  }
  const integrity = checkAnswerIntegrity([merged]).filter((x) => x.kind === 'answer' || x.kind === undefined);
  if (integrity.length) return { error: `đáp án câu viết lại chưa hợp lệ: ${integrity[0].message}` };
  if (orig.type === 'essay' && merged.rubric?.length) {
    const sum = merged.rubric.reduce((s, r) => s + Math.round((Number(r.point) || 0) * 100), 0);
    if (sum !== Math.round(orig.score * 100)) merged.rubric = orig.rubric;
  }
  return { question: merged };
}

/** Mức cần viết lại cho câu lệch mức (theo ma trận) — dạng chữ cho prompt. */
export const LEVEL_VI: Record<CognitiveLevel, string> = { Biet: 'Biết (Nhận biết)', Hieu: 'Hiểu (Thông hiểu)', VanDung: 'Vận dụng' };

/** Câu bị phản biện chấm lệch mức so với ma trận (cùng luật với P6), kèm mức yêu cầu, lí do phản biện, YCCĐ. */
export interface LevelMismatch {
  question: QuestionItem;
  want?: CognitiveLevel;
  wantSub?: Record<string, CognitiveLevel>;
  reviewNote?: string;
  yccd: string[];
}

export function levelMismatches(questions: QuestionItem[], cauList: CauItem[] = [], chuDeList: ChuDeItem[] = []): LevelMismatch[] {
  const planned = plannedSlots(questions, cauList);
  const ydText = new Map<string, string>();
  getAllNoiDungList(chuDeList).forEach((n) => n.noiDung.yccd.forEach((y) => ydText.set(y.ma, y.noiDung)));
  const out: LevelMismatch[] = [];
  for (const q of questions) {
    const r = q.levelReview;
    const hash = questionContentHash(q);
    if (!r || r.missing || r.hash !== hash || q.levelConfirmed?.hash === hash) continue;
    const plan = planned.get(q.id);
    const yccd = (plan?.maYCCD ?? []).map((c) => (ydText.get(c) ? `${c}: ${ydText.get(c)}` : c));
    if (partOfQuestion(q) === 'part2' && plan?.sub) {
      const wantSub = plan.sub as Record<string, CognitiveLevel>;
      if (Object.entries(wantSub).some(([label, lvl]) => r.subLevels?.[label] && r.subLevels[label] !== lvl)) {
        out.push({ question: q, wantSub, want: plan.max, reviewNote: r.note, yccd });
      }
      continue;
    }
    const want = plan?.max ?? levelFromText(q.level);
    if (want && r.level && r.level !== want) out.push({ question: q, want, reviewNote: r.note, yccd });
  }
  return out;
}

/** Văn bản câu (câu dẫn + ý Đ/S + ý tự luận) để dò lời nhắc hình. */
const questionText = (q: QuestionItem) => [q.question, ...(q.subItems ?? []).map((s) => s.statement), ...(q.essayParts ?? []).map((p) => p.question)].join(' \n ');

/**
 * Câu nhắc tới hình/sơ đồ nhưng không kèm hình: nếu lời dẫn ghi số hình có trong danh mục → tự thêm học liệu hình (không cần AI);
 * còn lại → cần AI viết lại (dùng hình có thật hoặc bỏ lời nhắc hình).
 */
export function fixFigureReferences(questions: QuestionItem[], inventory: SourceFigure[]): { questions: QuestionItem[]; fixedLocally: string[]; needRewrite: QuestionItem[] } {
  const fixedLocally: string[] = [];
  const needRewrite: QuestionItem[] = [];
  const out = questions.map((q) => {
    const m = q.material;
    if (!FIGURE_REF.test(questionText(q)) || (m && (m.type === 'hinh' || m.type === 'so_do'))) return q;
    const n = figureNumber(questionText(q).match(/(?<!\p{L})(?:hình|sơ đồ(?:\s+ở)?\s+hình)\s*\d+(?:[.,]\d+)*/iu)?.[0]);
    const f = n ? inventory.find((x) => x.number === n) : undefined;
    if (f && !m) {
      fixedLocally.push(q.id);
      return { ...q, material: { type: 'hinh' as const, title: f.caption.replace(/^Hình\s*[\d.]+\.?\s*/iu, '') || f.label, figureRef: f.label, sourceNote: `${f.label} SGK (${f.docName}, trang ${f.page})` } };
    }
    needRewrite.push(q);
    return q;
  });
  return { questions: out, fixedLocally, needRewrite };
}

/** Câu dùng hình chưa có ảnh mà câu khác trong đề đã có ảnh của CÙNG hình → dùng chung ảnh đó (không cần AI, không cắt lại). */
export function shareExistingImages(questions: QuestionItem[]): { questions: QuestionItem[]; shared: string[] } {
  const byKey = new Map<string, MaterialImage>();
  questions.forEach((q) => { const k = figureGroupKey(q.material); if (k && hasFigureImage(q.material) && !byKey.has(k)) byKey.set(k, q.material!.image!); });
  const shared: string[] = [];
  const out = questions.map((q) => {
    const k = figureGroupKey(q.material);
    if (!k || hasFigureImage(q.material) || !byKey.has(k)) return q;
    shared.push(q.id);
    return { ...q, material: { ...q.material!, image: byKey.get(k)! } };
  });
  return { questions: out, shared };
}

/** Môn cần bảng/đồ thị số liệu (P3) mà đề chưa có câu nào dùng bảng/đồ thị hợp lệ. */
export function needsDataTable(questions: QuestionItem[], subject: string): boolean {
  return subjectProfile(subject).needsDataVisual
    && !questions.some((q) => (q.material?.type === 'bang' || q.material?.type === 'do_thi') && materialIssues(q.material).length === 0);
}

/** Câu chọn để viết lại thành câu dùng bảng SGK: không dùng hình, không vận dụng cao, ưu tiên câu cùng bài có bảng. */
export function pickTableTarget(questions: QuestionItem[], tables: SourceTable[]): QuestionItem | undefined {
  const lessons = new Set(tables.map((t) => t.number.split('.')[0]));
  const ok = questions.filter((q) => !q.material && !q.highDifferentiation && q.type !== 'essay');
  return [...ok].sort((a, b) => Number(!lessons.has(lessonOf(a) ?? '')) - Number(!lessons.has(lessonOf(b) ?? '')))[0];
}

/** Gắn bảng SGK (chép từ danh mục — không lấy số AI tự viết) cho câu viết lại theo "tableRef". */
export function applySourceTable(q: QuestionItem, tableRef: unknown, tables: SourceTable[]): QuestionItem | undefined {
  const n = tableNumber(String(tableRef ?? q.material?.title ?? q.material?.sourceNote ?? ''));
  const t = n ? tables.find((x) => x.number === n) : undefined;
  if (!t) return undefined;
  return { ...q, material: { type: 'bang', title: t.title || t.label, table: t.table, sourceNote: `${t.label} SGK (${t.docName}, trang ${t.page})` } };
}
