/**
 * Tự hoàn thiện đề sau khi sinh (để giáo viên không phải tải tay từng ảnh, sửa tay từng câu):
 *  - autoFixFigures:
 *      (0) câu dùng hình chưa có ảnh mà câu khác đã có ảnh cùng hình → dùng chung;
 *      (1) câu nhắc "Hình X.Y" mà không kèm hình → tự thêm học liệu hình (nếu X.Y có trong SGK), còn lại → AI viết lại;
 *      (2) cụm "cứ 3 câu" chưa có câu hình → AI viết lại 1 câu thành câu dùng hình CÓ THẬT trong SGK;
 *      (3) môn cần bảng số liệu mà đề chưa có → AI viết lại 1 câu dùng BẢNG CÓ THẬT trong SGK (số liệu chép từ danh mục,
 *          không lấy số AI viết); SGK không có bảng nào → báo rõ, không bịa;
 *      (4) cắt hình từ tệp SGK cho mọi câu dùng hình trong danh mục mà chưa có ảnh; (5) dùng chung lần nữa.
 *  - attachKnownFigures: bước (0)+(4)+(5) không gọi AI — chạy lại sau MỌI lần đề đổi (viết lại câu, giáo viên sửa).
 *  - autoFixLevels: câu bị phản biện chấm lệch mức → Gemini viết lại đúng mức (câu đã đạt không đụng).
 */
import type { ChuDeItem, CauItem, ExamConfig, QuestionItem } from '../types/exam';
import { findSourceInventory, figureSourceDocs, cropSourceFigure } from './sourceFigures';
import { rewriteQuestions, RewriteTarget } from './questionRewriter';
import {
  figureGaps, findFigure, fixFigureReferences, isFigureQuestion, levelMismatches, needsDataTable, pickTableTarget,
  shareExistingImages, SourceFigure, SourceInventory, withCroppedImage,
} from '../utils/figureAuto';
import { figureLabel, hasFigureImage } from '../utils/figureShare';

type DocsConfig = Pick<ExamConfig, 'subject' | 'grade' | 'uploadedDocs'>;

export interface FigureFixReport {
  questions: QuestionItem[];
  inventory: SourceInventory;
  figureQuestionsBefore: number;
  figureQuestionsAfter: number;
  rewritten: Array<{ id: string; cluster: string; figure: string }>;
  rewriteFailed: Array<{ id: string; cluster: string; reason: string }>;
  cropped: Array<{ label: string; page: number; docName: string; questions: number; width: number; height: number }>;
  shared: number;
  referencesFixed: number;
  notFound: Array<{ id: string; label: string; reason: string }>;
  cropFailed: Array<{ label: string; reason: string }>;
  table?: { status: 'added' | 'failed' | 'none_in_sgk' | 'not_needed'; label?: string; reason?: string };
  log: string[];
}

const figureCount = (qs: QuestionItem[]) => qs.filter((q) => isFigureQuestion(q, [])).length;

/** Danh mục hình + bảng (lỗi → rỗng), để dùng cả khi sinh đề. */
export async function safeSourceInventory(config: DocsConfig, apiKey: string, onError?: (msg: string) => void): Promise<SourceInventory> {
  if (!figureSourceDocs(config.uploadedDocs).length) return { figures: [], tables: [] };
  try {
    return await findSourceInventory(config.uploadedDocs ?? [], apiKey);
  } catch (e) {
    onError?.(e instanceof Error ? e.message : String(e));
    return { figures: [], tables: [] };
  }
}

/** Bước không gọi AI: dùng chung ảnh cùng hình + cắt hình có trong danh mục. Ghi lí do với hình không cắt được. */
export async function attachKnownFigures(questions: QuestionItem[], figures: SourceFigure[], report?: Pick<FigureFixReport, 'cropped' | 'notFound' | 'cropFailed' | 'log'> & { shared?: number }):
  Promise<QuestionItem[]> {
  let { questions: qs, shared } = shareExistingImages(questions);
  if (report) report.shared = (report.shared ?? 0) + shared.length;
  const need = new Map<string, { fig: SourceFigure; ids: string[] }>();
  for (const q of qs) {
    const m = q.material;
    if (!m || (m.type !== 'hinh' && m.type !== 'so_do') || hasFigureImage(m)) continue;
    const fig = findFigure(m, figures);
    if (!fig) {
      const reason = figures.length
        ? `"${m.figureRef ?? m.title}" không có trong danh mục ${figures.length} hình Gemini định vị được trong tệp SGK (${figures.map((f) => f.number).join(', ')})`
        : 'chưa có danh mục hình của tệp SGK';
      report?.notFound.push({ id: q.id, label: figureLabel(m), reason });
      report?.log.push(`Không cắt được ${figureLabel(m)} (câu ${q.id}): ${reason}`);
      continue;
    }
    const entry = need.get(fig.number) ?? { fig, ids: [] };
    entry.ids.push(q.id);
    need.set(fig.number, entry);
  }
  for (const { fig, ids } of need.values()) {
    try {
      const image = await cropSourceFigure(fig);
      qs = qs.map((q) => (ids.includes(q.id) ? withCroppedImage(q, fig, image) : q));
      report?.cropped.push({ label: fig.label, page: fig.page, docName: fig.docName, questions: ids.length, width: image.width, height: image.height });
      report?.log.push(`Cắt ${fig.label} từ ${fig.docName} trang ${fig.page} (${image.width}×${image.height}) cho ${ids.length} câu`);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      report?.cropFailed.push({ label: fig.label, reason });
      report?.log.push(`Lỗi cắt ${fig.label}: ${reason}`);
    }
  }
  const again = shareExistingImages(qs);
  if (report) report.shared = (report.shared ?? 0) + again.shared.length;
  return again.questions;
}

export async function autoFixFigures(
  questions: QuestionItem[],
  config: DocsConfig,
  apiKey: string,
  opts: { inventory?: SourceInventory; rewrite?: boolean; onProgress?: (msg: string) => void } = {},
): Promise<FigureFixReport> {
  const inventory = opts.inventory ?? (await findSourceInventory(config.uploadedDocs ?? [], apiKey));
  const { figures, tables } = inventory;
  const report: FigureFixReport = {
    questions, inventory, figureQuestionsBefore: figureCount(questions), figureQuestionsAfter: 0,
    rewritten: [], rewriteFailed: [], cropped: [], shared: 0, referencesFixed: 0, notFound: [], cropFailed: [], log: [],
  };
  report.log.push(`Danh mục SGK: ${figures.length} hình (${figures.map((f) => `${f.number}@tr${f.page}`).join(', ')}); ${tables.length} bảng${tables.length ? ` (${tables.map((t) => t.label).join(', ')})` : ''}`);
  // (1) Câu nhắc hình mà không kèm hình
  const ref = fixFigureReferences(questions, figures);
  let qs = ref.questions;
  report.referencesFixed = ref.fixedLocally.length;
  if (ref.fixedLocally.length) report.log.push(`Thêm học liệu hình cho ${ref.fixedLocally.length} câu đã nhắc số hình có trong SGK`);
  if (opts.rewrite !== false && figures.length) {
    // (2) Mật độ hình + câu nhắc hình không xác định được → một lượt AI viết lại
    const gaps = figureGaps(qs, config.subject, figures);
    const cluster = new Map<string, string>(gaps.map((g) => [g.target.id, `Phần ${g.roman}, câu ${g.from}–${g.to}`]));
    ref.needRewrite.forEach((q) => { if (!cluster.has(q.id)) cluster.set(q.id, 'câu nhắc hình nhưng không kèm hình'); });
    const targets: RewriteTarget[] = [...cluster.keys()].map((id) => ({ question: qs.find((q) => q.id === id)!, cluster: cluster.get(id) }));
    if (targets.length) {
      opts.onProgress?.(`Đang viết lại ${targets.length} câu thành câu dùng hình SGK có thật (luật cứ 3 câu có 1 câu hình)…`);
      try {
        const res = await rewriteQuestions('figure', targets, config, apiKey, figures);
        const byId = new Map(res.replaced.map((q) => [q.id, q]));
        qs = qs.map((q) => byId.get(q.id) ?? q);
        report.rewritten = res.replaced.map((q) => ({ id: q.id, cluster: cluster.get(q.id) ?? '', figure: figureLabel(q.material) }));
        report.rewriteFailed = res.failed.map((f) => ({ ...f, cluster: cluster.get(f.id) ?? '' }));
      } catch (e) {
        report.rewriteFailed = targets.map((t) => ({ id: t.question.id, cluster: t.cluster ?? '', reason: e instanceof Error ? e.message : String(e) }));
      }
      report.rewritten.forEach((r) => report.log.push(`Viết lại ${r.id} (${r.cluster}) dùng ${r.figure}`));
      report.rewriteFailed.forEach((r) => report.log.push(`Chưa viết lại được ${r.id} (${r.cluster}): ${r.reason}`));
    }
  }
  // (3) Bảng số liệu có thật trong SGK
  if (needsDataTable(qs, config.subject)) {
    if (!tables.length) {
      report.table = { status: 'none_in_sgk', reason: 'Tệp SGK đã tải không có bảng số liệu có số hiệu nào — app không bịa số liệu.' };
    } else if (opts.rewrite !== false) {
      const target = pickTableTarget(qs, tables);
      if (!target) report.table = { status: 'failed', reason: 'không còn câu phù hợp để chuyển thành câu dùng bảng' };
      else {
        opts.onProgress?.('Đang viết lại 1 câu dùng bảng số liệu có thật trong SGK…');
        try {
          const res = await rewriteQuestions('table', [{ question: target, cluster: 'câu dùng bảng số liệu SGK' }], config, apiKey, figures, tables);
          if (res.replaced[0]) {
            qs = qs.map((q) => (q.id === target.id ? res.replaced[0] : q));
            report.table = { status: 'added', label: res.replaced[0].material?.sourceNote };
          } else report.table = { status: 'failed', reason: res.failed[0]?.reason };
        } catch (e) {
          report.table = { status: 'failed', reason: e instanceof Error ? e.message : String(e) };
        }
      }
    }
    report.log.push(`Bảng số liệu: ${report.table?.status ?? 'chưa xử lí'}${report.table?.label ? ` — ${report.table.label}` : ''}${report.table?.reason ? ` — ${report.table.reason}` : ''}`);
  } else report.table = { status: 'not_needed' };
  // (4)(5) Cắt hình + dùng chung
  if (figures.length) opts.onProgress?.('Đang cắt hình từ tệp SGK…');
  qs = await attachKnownFigures(qs, figures, report);
  report.questions = qs;
  report.figureQuestionsAfter = figureCount(qs);
  return report;
}

export interface LevelFixReport {
  questions: QuestionItem[];
  targets: number;
  rewritten: string[];
  failed: Array<{ id: string; reason: string }>;
}

export async function autoFixLevels(
  questions: QuestionItem[],
  tab: { cauList?: CauItem[]; chuDeList?: ChuDeItem[] },
  config: DocsConfig,
  apiKey: string,
  figures: SourceFigure[] = [],
): Promise<LevelFixReport> {
  const mism = levelMismatches(questions, tab.cauList, tab.chuDeList);
  if (!mism.length) return { questions, targets: 0, rewritten: [], failed: [] };
  const res = await rewriteQuestions('level', mism.map((m) => ({ question: m.question, want: m.want, wantSub: m.wantSub, reviewNote: m.reviewNote, yccd: m.yccd })), config, apiKey, figures);
  const byId = new Map(res.replaced.map((q) => [q.id, q]));
  // Câu viết lại có thể đổi/thêm hình → gắn lại ảnh (dùng chung hoặc cắt từ SGK) trước khi chấm lại
  const merged = questions.map((q) => byId.get(q.id) ?? q);
  const withImages = figures.length || res.replaced.length ? await attachKnownFigures(merged, figures) : merged;
  return { questions: withImages, targets: mism.length, rewritten: res.replaced.map((q) => q.id), failed: res.failed };
}
