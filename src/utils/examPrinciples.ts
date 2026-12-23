import {
  CauItem,
  CognitiveLevel,
  PrincipleReviewState,
  QuestionContext,
  QuestionItem,
  QuestionMaterial,
} from '../types/exam';
import { normalizeSubject } from './subjectInference';
import { figureGroupKey, figureLabel } from './figureShare';
import { partRomanMap } from './answerIntegrity';
import { checkQuote, docBaseName, GateDoc, isScanDoc, readableDocs, SourceDoc, strictTokens, tokenize } from './sourceMatcher';

/**
 * SÁU NGUYÊN TẮC RA ĐỀ — LUẬT CỨNG (khóa xuất, không có nút bỏ qua; giáo viên gỡ bằng cách sửa câu).
 * P1 Bám SGK (trích dẫn dò được trong tài liệu đã tải; câu mở rộng ≤ 30%).
 * P2 Tình huống thực tế theo môn (mọi câu Vận dụng + ≥ 60% toàn đề có bối cảnh hợp môn).
 * P3 Học liệu trực quan có căn cứ (≥ 2 câu; cứ 3 câu liên tiếp trong mỗi phần có ≥ 1 câu hình vẽ; bảng/đồ thị với môn có số liệu; hình SGK phải gắn ảnh thật).
 * P4 Phân hóa (mỗi phần có câu Vận dụng theo ma trận và 1–2 câu vận dụng cao).
 * P5 Khó ở tư duy, không đánh đố (phủ định kép, từ phủ định chưa nhấn mạnh, câu dẫn quá dài, phương án "tất cả").
 * P6 Trùng lặp + mức nhận thức thực tế (phản biện AI độc lập; lệch mức → khóa tới khi sửa/xác nhận theo câu).
 */

export type PrincipleId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';

export const PRINCIPLE_TITLES: Record<PrincipleId, string> = {
  P1: 'Bám sát SGK (nguồn + đoạn trích dò được; mở rộng có đánh dấu)',
  P2: 'Tình huống thực tế theo môn thay vì học thuộc lý thuyết',
  P3: 'Khai thác hình ảnh, sơ đồ, bảng, đồ thị có căn cứ; cứ 3 câu có 1 câu hình vẽ',
  P4: 'Phân hóa: trung bình – khá – giỏi; mỗi phần có câu vận dụng cao',
  P5: 'Khó ở tư duy, không khó do diễn đạt đánh đố',
  P6: 'Kiểm soát trùng lặp và mức nhận thức thực tế',
};

/** Ngưỡng (lý do ghi trong báo cáo). */
export const EXTENSION_MAX_RATIO = 0.3;
export const CONTEXT_MIN_RATIO = 0.6;
export const MIN_VISUAL_QUESTIONS = 2;
/** Luật GV: "Cứ 3 câu sẽ có 1 câu hình vẽ" — mỗi cụm 3 câu liên tiếp trong một phần (cụm cuối có thể ít hơn) phải có ≥ 1 câu kèm hình/sơ đồ/đồ thị hợp lệ. */
export const FIGURE_EVERY_N_QUESTIONS = 3;
export const MAX_HIGH_DIFF_PER_PART = 2;
export const MIN_IMAGE_SHORT_EDGE = 300;
export const DUPLICATE_THRESHOLD = 0.6;
export const SAME_YCCD_THRESHOLD = 0.35;
export const STEM_WORD_LIMITS: Record<string, number> = { part1: 100, part2: 160, part3: 120, part4: 250 };

export const CONTEXT_LABELS: Record<QuestionContext, string> = {
  san_xuat: 'Sản xuất / kĩ thuật thực tế',
  thi_nghiem: 'Thí nghiệm / thực hành SGK',
  hien_tuong: 'Hiện tượng tự nhiên, đời sống',
  thuc_te: 'Tình huống thực tế',
  ngu_lieu: 'Ngữ liệu / tư liệu thật',
  ly_thuyet: 'Thuần lí thuyết',
};

export type SubjectGroup = 'cong_nghe' | 'khtn' | 'toan' | 'van_su' | 'dia' | 'khac';

export interface SubjectProfile {
  group: SubjectGroup;
  label: string;
  /** Bối cảnh được tính là "thực tế" với môn này. */
  allowed: QuestionContext[];
  /** Bối cảnh bắt buộc có ít nhất một câu. */
  required: QuestionContext[];
  /** Bắt buộc ≥ 1 bảng hoặc đồ thị. */
  needsDataVisual: boolean;
  /** Hướng dẫn nguyên tắc 2 đưa vào prompt. */
  promptGuide: string;
}

export function subjectProfile(subject: string): SubjectProfile {
  const raw = String(subject ?? '');
  const s = normalizeSubject(raw);
  const lower = raw.toLowerCase();
  if (s === 'Công nghệ') {
    return {
      group: 'cong_nghe',
      label: 'Công nghệ',
      allowed: ['san_xuat', 'thuc_te'],
      required: ['san_xuat'],
      needsDataVisual: true,
      promptGuide: 'Ưu tiên tình huống SẢN XUẤT CƠ KHÍ / KĨ THUẬT THỰC TẾ (gia công, lắp ráp, vận hành, bảo dưỡng máy, quy trình công nghệ, thông số kĩ thuật thật) thay vì hỏi học thuộc định nghĩa. Bảng thông số kĩ thuật, sơ đồ quy trình, bản vẽ phải lấy từ SGK.',
    };
  }
  if (['Khoa học tự nhiên', 'Vật lý', 'Hóa học', 'Sinh học'].includes(s) || /khtn|vật l[íý]/.test(lower)) {
    return {
      group: 'khtn',
      label: s,
      allowed: ['thi_nghiem', 'hien_tuong', 'thuc_te', 'san_xuat'],
      required: ['thi_nghiem', 'hien_tuong'],
      needsDataVisual: true,
      promptGuide: 'Khai thác sâu kĩ năng THỰC HÀNH THÍ NGHIỆM có trong SGK (dụng cụ, cách tiến hành, kết quả, an toàn, sai số) và GIẢI THÍCH HIỆN TƯỢNG tự nhiên trong đời sống; bắt buộc có câu phân tích ĐỒ THỊ hoặc BẢNG số liệu/bảng biến thiên làm minh chứng cho lời giải thích. Loại bỏ lối hỏi lí thuyết giáo điều, hàn lâm.',
    };
  }
  if (s === 'Toán học') {
    return {
      group: 'toan',
      label: 'Toán học',
      allowed: ['thuc_te', 'san_xuat', 'hien_tuong', 'thi_nghiem'],
      required: [],
      needsDataVisual: true,
      promptGuide: 'Ưu tiên BÀI TOÁN THỰC TẾ (đo đạc, chi phí, tối ưu, thống kê số liệu thật, chuyển động…) có dữ liệu hợp lí; khai thác bảng số liệu, bảng biến thiên, đồ thị hàm số có trong SGK.',
    };
  }
  if (s === 'Địa lý' || s === 'Lịch sử & Địa lý') {
    return {
      group: 'dia',
      label: s,
      allowed: ['ngu_lieu', 'thuc_te', 'hien_tuong'],
      required: [],
      needsDataVisual: true,
      promptGuide: 'Dùng TƯ LIỆU THẬT: bảng số liệu, biểu đồ, bản đồ, lược đồ có trong SGK; hỏi đọc – phân tích – giải thích số liệu/hiện tượng địa lí thực tế.',
    };
  }
  if (['Ngữ văn', 'Lịch sử', 'Giáo dục công dân', 'Giáo dục Kinh tế & Pháp luật'].includes(s)) {
    return {
      group: 'van_su',
      label: s,
      allowed: ['ngu_lieu', 'thuc_te'],
      required: [],
      needsDataVisual: false,
      promptGuide: s === 'Ngữ văn'
        ? 'Dùng NGỮ LIỆU THẬT (văn bản có tác giả, nguồn rõ ràng) và tình huống đời sống; không hỏi học thuộc khái niệm suông.'
        : 'Dùng TƯ LIỆU / TÌNH HUỐNG THẬT (tư liệu lịch sử, sự kiện, văn bản pháp luật, tình huống đời sống có thật) thay vì học thuộc lí thuyết.',
    };
  }
  return {
    group: 'khac',
    label: s || 'Môn học',
    allowed: ['thuc_te', 'ngu_lieu', 'san_xuat', 'thi_nghiem', 'hien_tuong'],
    required: [],
    needsDataVisual: false,
    promptGuide: 'Ưu tiên TÌNH HUỐNG THỰC TẾ phù hợp đặc thù môn học (sản phẩm, dữ liệu, ngữ cảnh sử dụng thật) thay vì học thuộc lí thuyết.',
  };
}

// ===================== Tiện ích chung =====================

const PART_LABEL: Record<string, string> = { part1: 'I', part2: 'II', part3: 'III', part4: 'IV' };
const LEVEL_NAME: Record<CognitiveLevel, string> = { Biet: 'Biết', Hieu: 'Hiểu', VanDung: 'Vận dụng' };
const LEVEL_RANK: Record<CognitiveLevel, number> = { Biet: 1, Hieu: 2, VanDung: 3 };

export function partOfQuestion(q: QuestionItem): 'part1' | 'part2' | 'part3' | 'part4' {
  if (q.part && PART_LABEL[q.part]) return q.part;
  if (q.type === 'true_false_group') return 'part2';
  if (q.type === 'short_answer') return 'part3';
  if (q.type === 'essay') return 'part4';
  return 'part1';
}

export function levelFromText(text: unknown): CognitiveLevel | undefined {
  const t = String(text ?? '').toLowerCase();
  if (!t) return undefined;
  if (t === 'vandung' || t.includes('vận dụng') || t.includes('van dung') || t.includes('mức 3')) return 'VanDung';
  if (t === 'hieu' || t.includes('hiểu') || t.includes('mức 2')) return 'Hieu';
  if (t === 'biet' || t.includes('biết') || t.includes('mức 1')) return 'Biet';
  return undefined;
}

/** Dấu nội dung câu (bỏ qua kết quả phản biện/xác nhận) — sửa câu → dấu đổi. */
export function questionContentHash(q: QuestionItem): string {
  // Bỏ nhãn mức ma trận (người phản biện chấm mù, không thấy mức) và kết quả phản biện/xác nhận
  // Kết quả "AI giải lại đề"/xác nhận đáp án cũng không phải nội dung câu (gắn kết quả không làm mất phản biện mức)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { levelReview, levelConfirmed, level, answerCheck, answerConfirmed, ...rest } = q;
  // Xác nhận "không có đơn vị" ở dòng barem không đổi nội dung câu → không làm mất xác nhận mức
  const text = JSON.stringify(rest.rubric ? { ...rest, rubric: rest.rubric.map(({ unitlessConfirmed: _u, ...step }) => step) } : rest);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16)}_${text.length}`;
}

export interface PlannedSlot {
  levels: CognitiveLevel[];
  max?: CognitiveLevel;
  sub?: Record<string, CognitiveLevel>;
  maYCCD: string[];
}

/** Ánh xạ từng câu của đề gốc → vị trí trong bảng câu (ma trận), theo thứ tự trong từng phần. */
export function plannedSlots(questions: QuestionItem[], cauList: CauItem[] = []): Map<string, PlannedSlot> {
  const map = new Map<string, PlannedSlot>();
  const byPart: Record<string, CauItem[][]> = { part1: [], part2: [], part3: [], part4: [] };
  const group = (dang: CauItem['dang'], chunk: number) => {
    const list = cauList.filter((c) => c.dang === dang);
    if (!list.length) return [] as CauItem[][];
    if (list.every((c) => typeof c.cauSo === 'number')) {
      const groups = new Map<number, CauItem[]>();
      list.forEach((c) => groups.set(c.cauSo!, [...(groups.get(c.cauSo!) ?? []), c]));
      return [...groups.entries()].sort(([a], [b]) => a - b).map(([, g]) => g);
    }
    const out: CauItem[][] = [];
    for (let i = 0; i < list.length; i += chunk) out.push(list.slice(i, i + chunk));
    return out;
  };
  byPart.part1 = group('NLC', 1);
  byPart.part2 = group('DS', 4);
  byPart.part3 = group('TLN', 1);
  byPart.part4 = group('TL', 1);
  const counters: Record<string, number> = { part1: 0, part2: 0, part3: 0, part4: 0 };
  for (const q of questions) {
    const part = partOfQuestion(q);
    const slot = byPart[part][counters[part]++];
    if (!slot?.length) continue;
    const levels = slot.map((c) => c.muc);
    const max = levels.reduce<CognitiveLevel | undefined>((m, l) => (!m || LEVEL_RANK[l] > LEVEL_RANK[m] ? l : m), undefined);
    const sub = part === 'part2'
      ? Object.fromEntries(slot.map((c, i) => [c.y ?? 'abcd'[i], c.muc]))
      : undefined;
    map.set(q.id, { levels, max, sub, maYCCD: [...new Set(slot.flatMap((c) => c.maYCCD ?? []))] });
  }
  return map;
}

function questionText(q: QuestionItem): string {
  return [
    q.question,
    ...(q.options ?? []),
    ...(q.subItems ?? []).map((s) => s.statement),
    ...(q.essayParts ?? []).map((p) => p.question),
  ].filter(Boolean).join(' ');
}

/** Ngữ liệu của câu: trường passage hoặc phần dẫn trong ngoặc kép/xuống dòng dài của câu dẫn. */
function plainPassage(q: QuestionItem): string {
  if (q.passage?.trim()) return q.passage;
  const m = /[“"]([^”"]{80,})[”"]/u.exec(q.question ?? '');
  return m ? m[1] : '';
}

function wordCount(text: string): number {
  return String(text ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

// ===================== Báo cáo =====================

export interface PrincipleIssue {
  principle: PrincipleId;
  questionId?: string;
  part?: string;
  number?: number;
  message: string;
  /** Cảnh báo: hiển thị nhưng không khóa xuất. */
  warning?: boolean;
  /** Lệch mức nhận thức: giáo viên được xác nhận theo câu. */
  levelMismatch?: boolean;
  /** Câu chưa có kết quả phản biện hợp lệ (mới/đã sửa) — cần chấm lại riêng câu này. */
  needsReview?: boolean;
  /** Số La Mã của phần theo các phần có mặt trong đề (đề không có Trả lời ngắn: Tự luận là Phần III). */
  roman?: string;
  /** Câu dùng hình SGK chưa gắn ảnh: khóa hình (theo số hình) để gom các câu cùng hình và gắn một lần. */
  missingFigure?: { key: string; label: string };
}

export type IssueRow =
  | { kind: 'issue'; issue: PrincipleIssue }
  | { kind: 'figure'; key: string; label: string; issues: PrincipleIssue[] };

/**
 * Gom các mục "chưa gắn ảnh thật của Hình X" cùng hình thành MỘT dòng (giữ thứ tự xuất hiện đầu tiên);
 * các mục khác giữ nguyên.
 */
export function groupMissingFigureIssues(issues: PrincipleIssue[]): IssueRow[] {
  const rows: IssueRow[] = [];
  const byKey = new Map<string, Extract<IssueRow, { kind: 'figure' }>>();
  for (const issue of issues) {
    const f = issue.missingFigure;
    if (!f?.key) { rows.push({ kind: 'issue', issue }); continue; }
    const row = byKey.get(f.key);
    if (row) row.issues.push(issue);
    else {
      const created = { kind: 'figure' as const, key: f.key, label: f.label, issues: [issue] };
      byKey.set(f.key, created);
      rows.push(created);
    }
  }
  return rows;
}

export interface PrincipleResult {
  id: PrincipleId;
  title: string;
  passed: boolean;
  issues: PrincipleIssue[];
}

/** Câu trích từ tệp ảnh/PDF scan: không dò tự động, không khóa — giáo viên đối chiếu bằng mắt. */
export interface ScanQuoteItem {
  questionId: string;
  part: string;
  roman?: string;
  number: number;
  quote: string;
  docName: string;
}

export interface PrincipleReport {
  passed: boolean;
  results: PrincipleResult[];
  issues: PrincipleIssue[];
  /** Câu trích từ tệp scan (giáo viên đối chiếu bằng mắt). */
  scanQuotes?: ScanQuoteItem[];
}

/** Câu cần (chấm lại) phản biện độc lập: chưa có kết quả, kết quả thiếu, hoặc nội dung đã đổi sau lượt chấm. */
export function questionsNeedingReview(questions: QuestionItem[]): QuestionItem[] {
  return questions.filter((q) => !q.levelReview || q.levelReview.missing || q.levelReview.hash !== questionContentHash(q)
    || subLevelsMissing(q).length > 0);
}

/** Ý Đúng/Sai chưa có mức phản biện riêng (luật Đ/S chấm từng ý a, b, c, d). */
export function subLevelsMissing(q: QuestionItem): string[] {
  if (partOfQuestion(q) !== 'part2' || !q.levelReview || q.levelReview.missing) return [];
  return (q.subItems ?? []).map((sub, i) => (String(sub.label || 'abcd'[i]).trim().toLowerCase().replace(/[^a-d]/g, '').slice(0, 1) || 'abcd'[i]))
    .filter((label) => !q.levelReview?.subLevels?.[label]);
}

export interface PrincipleContext {
  subject: string;
  docs?: GateDoc[];
  cauList?: CauItem[];
  review?: PrincipleReviewState;
  /** AI đã lập danh mục tệp SGK đang dùng và xác nhận không có bảng số liệu nào (GV chọn: khi đó miễn điều kiện bảng của P3). */
  sourceHasNoDataTable?: boolean;
}

export function issueLabel(issue: PrincipleIssue): string {
  const where = issue.number ? `Câu ${issue.number} (Phần ${issue.roman ?? PART_LABEL[issue.part ?? 'part1']}) ` : '';
  return `${where}${issue.message}`;
}

// ===================== P5: diễn đạt =====================

const NEG_EXCLUDE = /^(khí|gian|đổi|màu|mùi|vị|tải|trọng|ngừng|chỉ|những|số|lệch|khác)$/u;
const NEG_WORDS = new Set(['không', 'chẳng', 'chưa', 'sai']);

function negationTokens(sentence: string): Array<{ word: string; upper: boolean }> {
  const words = sentence.split(/\s+/).map((w) => w.replace(/^[^\p{L}*_]+|[^\p{L}*_]+$/gu, ''));
  const out: Array<{ word: string; upper: boolean }> = [];
  words.forEach((w, i) => {
    const bare = w.replace(/[*_]/g, '');
    const lower = bare.toLowerCase();
    if (!NEG_WORDS.has(lower)) return;
    const next = (words[i + 1] ?? '').replace(/[*_]/g, '').toLowerCase();
    if (NEG_EXCLUDE.test(next)) return;
    const emphasized = /\*\*|__|<b>|<u>/.test(w) || (bare === bare.toUpperCase() && bare.length > 1);
    out.push({ word: bare, upper: emphasized });
  });
  return out;
}

function askingSentences(text: string): string[] {
  return String(text ?? '')
    .split(/(?<=[?.!:])\s+|\n+/u)
    .filter((s) => /\?|(?<!\p{L})nào(?!\p{L})/u.test(s.toLowerCase()));
}

const ALL_NONE_OPTION = /(tất cả|cả\s+(ba|bốn|3|4)\s+(phương án|đáp án|ý)|cả\s+[A-D]\s*(,|và)\s*[A-D]|không có\s+(phương án|đáp án|ý|câu)\s+nào|các\s+(phương án|đáp án)\s+trên\s+đều)/iu;

/** Từ phủ định là TIÊU CHÍ CHỌN đáp án ("nào … không", "không đúng", "không phải là", "sai", "ngoại trừ", "trừ"). */
const NEG_CRITERION = [
  /(?<!\p{L})(nào|gì)(?!\p{L}).*(?<!\p{L})(không|chưa|chẳng)(?!\p{L})/iu,
  /(?<!\p{L})(không|chưa)\s+(đúng|chính xác|phải là|phải)(?!\p{L})/iu,
  /(?<!\p{L})sai(?!\p{L})/iu,
  /(?<!\p{L})(ngoại\s+trừ|trừ)(?!\p{L})/iu,
];
const CRITERION_WORDS = /^(không|chưa|chẳng|sai|trừ|ngoại)$/iu;

/** Lời dẫn "đúng hay sai", "đúng/sai", "Đúng – Sai" chỉ là cách hỏi của câu Đúng/Sai, không phải tiêu chí chọn ý sai. */
const TRUE_FALSE_PHRASE = /(?<!\p{L})đúng\s*(?:hay|hoặc|\/|–|-|—)\s*sai(?!\p{L})/giu;

function isCriterion(sentence: string): boolean {
  const s = sentence.replace(TRUE_FALSE_PHRASE, ' ');
  return NEG_CRITERION.some((re) => re.test(s));
}

/**
 * Tự viết HOA từ tiêu chí chọn đáp án ("nào … không", "sai", "trừ"…) trong lệnh hỏi do AI sinh ra,
 * để giáo viên không phải sửa tay từng câu. Không đụng lời dẫn "đúng hay sai" của câu Đúng/Sai.
 */
export function emphasizeCriterionWords(text: string): string {
  return String(text ?? '').split(/(?<=[?.!:])(\s+)|(\n+)/u).map((sentence) => {
    if (!sentence || !/\?|(?<!\p{L})nào(?!\p{L})/u.test(sentence.toLowerCase()) || !isCriterion(sentence)) return sentence;
    const masked = sentence.replace(TRUE_FALSE_PHRASE, (m) => m.replace(/\p{L}/gu, '#'));
    const m = /(?<!\p{L})(không|chưa|chẳng|sai|ngoại\s+trừ|trừ)(?!\p{L})/iu.exec(masked);
    if (!m) return sentence;
    const word = sentence.slice(m.index, m.index + m[0].length);
    return sentence.slice(0, m.index) + word.toUpperCase() + sentence.slice(m.index + m[0].length);
  }).join('');
}

/** Từ tiêu chí (phủ định/sai/trừ) trong câu hỏi có được viết HOA/nhấn mạnh không. */
function criterionEmphasized(sentence: string): { word: string; upper: boolean } | undefined {
  const words = sentence.split(/\s+/).map((w) => w.replace(/^[^\p{L}*_]+|[^\p{L}*_]+$/gu, ''));
  for (const w of words) {
    const bare = w.replace(/[*_]/g, '');
    if (!CRITERION_WORDS.test(bare)) continue;
    const upper = /\*\*|__/.test(w) || (bare === bare.toUpperCase() && bare.length > 1);
    return { word: bare, upper };
  }
  return undefined;
}

/** Cảnh báo diễn đạt (không khóa xuất): từ phủ định chỉ mô tả điều kiện/tình huống, không phải tiêu chí chọn. */
export function wordingWarnings(q: QuestionItem): string[] {
  const out: string[] = [];
  for (const sentence of askingSentences(q.question)) {
    if (isCriterion(sentence)) continue;
    const lower = negationTokens(sentence).filter((n) => !n.upper);
    if (lower.length) out.push(`câu hỏi có từ phủ định "${lower[0].word}" (mô tả điều kiện) — kiểm tra lại cho rõ nghĩa`);
  }
  return out;
}

export function wordingIssues(q: QuestionItem): string[] {
  const issues: string[] = [];
  const part = partOfQuestion(q);
  for (const sentence of askingSentences(q.question)) {
    const negs = negationTokens(sentence);
    if (negs.length >= 2) issues.push(`phủ định kép trong câu hỏi ("${sentence.trim().slice(0, 80)}")`);
    if (!isCriterion(sentence)) continue;
    // Chỉ khóa khi từ phủ định/sai/trừ là TIÊU CHÍ CHỌN đáp án mà chưa viết HOA
    const crit = criterionEmphasized(sentence);
    if (crit && !crit.upper) {
      issues.push(`từ "${crit.word}" là tiêu chí chọn đáp án nhưng chưa viết HOA/nhấn mạnh (viết "${crit.word.toUpperCase()}")`);
    }
    if (negs.length && part === 'part1') {
      const negOpt = (q.options ?? []).find((o) => negationTokens(o.replace(/^\s*[A-D][.:)]\s*/u, '')).length
        && /^(không|chẳng|chưa)(?!\p{L})/iu.test(o.replace(/^\s*[A-D][.:)]\s*/u, '').trim()));
      if (negOpt) issues.push('phủ định kép: lệnh hỏi phủ định nhưng có phương án bắt đầu bằng từ phủ định');
    }
  }
  const limit = STEM_WORD_LIMITS[part];
  const words = wordCount(q.question);
  if (limit && words > limit) issues.push(`câu dẫn dài ${words} từ, vượt giới hạn ${limit} từ của dạng câu này (chuyển số liệu sang bảng/đồ thị hoặc rút gọn)`);
  if (part === 'part1') {
    const bad = (q.options ?? []).find((o) => ALL_NONE_OPTION.test(o));
    if (bad) issues.push(`phương án "${bad.replace(/^\s*[A-D][.:)]\s*/u, '').slice(0, 50)}" kiểu "tất cả/không có đáp án" gây đánh đố`);
    const norm = (q.options ?? []).map((o) => tokenize(o.replace(/^\s*[A-D][.:)]\s*/u, '')).join(' ')).filter(Boolean);
    if (new Set(norm).size < norm.length) issues.push('có hai phương án trùng nội dung');
  }
  return issues;
}

// ===================== P3: học liệu =====================

export const FIGURE_REF = /(?<!\p{L})(hình|sơ đồ)(\s+(bên|dưới|sau|vẽ|trên)(?!\p{L})|\s+\d+(\.\d+)?)/iu;
export const TABLE_REF = /(?<!\p{L})bảng(\s+(bên|dưới|sau|trên|số liệu)(?!\p{L})|\s+\d+(\.\d+)?)/iu;
const CHART_REF = /(?<!\p{L})(đồ thị|biểu đồ)(\s+(bên|dưới|sau|trên)(?!\p{L})|\s+\d+(\.\d+)?|\s+(hình|ở hình))/iu;

export function materialIssues(m: QuestionMaterial | undefined): string[] {
  if (!m) return [];
  const issues: string[] = [];
  if (!m.sourceNote?.trim()) issues.push('học liệu chưa ghi căn cứ/nguồn (sourceNote)');
  if (m.type === 'bang') {
    const t = m.table;
    if (!t || t.headers.length < 2 || !t.rows.length || t.rows.some((r) => r.length !== t.headers.length)) {
      issues.push('bảng số liệu chưa đủ cột/dòng hợp lệ');
    }
  } else if (m.type === 'do_thi') {
    const c = m.chart;
    const okSeries = c?.series?.filter((s) => s.points.length >= 2 && s.points.every((p) => p.every(Number.isFinite))) ?? [];
    if (!c || !c.xLabel?.trim() || !c.yLabel?.trim() || !okSeries.length) {
      issues.push('đồ thị chưa đủ tên trục và ít nhất một dãy ≥ 2 điểm số liệu');
    }
  } else {
    if (!m.figureRef?.trim()) issues.push('hình/sơ đồ chưa ghi tên hình trong SGK (figureRef)');
    if (!m.image?.dataUrl?.startsWith('data:image/')) {
      issues.push(`chưa gắn ảnh thật của ${m.figureRef?.trim() || 'hình SGK'} — mở "Sửa" để tải ảnh lên (không dùng hình do AI tự tạo)`);
    } else if (Math.min(m.image.width, m.image.height) < MIN_IMAGE_SHORT_EDGE) {
      issues.push(`ảnh gắn kèm quá nhỏ (${m.image.width}×${m.image.height} px), cần cạnh ngắn ≥ ${MIN_IMAGE_SHORT_EDGE} px để in sắc nét`);
    }
  }
  return issues;
}

function materialValid(m: QuestionMaterial | undefined): boolean {
  return !!m && materialIssues(m).length === 0;
}

function referenceIssues(q: QuestionItem): string[] {
  const text = [q.question, ...(q.subItems ?? []).map((s) => s.statement), ...(q.essayParts ?? []).map((p) => p.question)].join(' \n ');
  const m = q.material;
  const issues: string[] = [];
  if (FIGURE_REF.test(text) && !(m && (m.type === 'hinh' || m.type === 'so_do'))) {
    issues.push('câu nhắc tới hình/sơ đồ nhưng không kèm hình — gắn ảnh hình SGK hoặc sửa lời dẫn');
  }
  if (TABLE_REF.test(text) && !(m && m.type === 'bang')) {
    issues.push('câu nhắc tới bảng nhưng không kèm bảng số liệu');
  }
  if (CHART_REF.test(text) && !(m && (m.type === 'do_thi' || m.type === 'hinh'))) {
    issues.push('câu nhắc tới đồ thị/biểu đồ nhưng không kèm đồ thị');
  }
  return issues;
}

// ===================== P6: trùng lặp =====================

function bigrams(text: string): Set<string> {
  const t = tokenize(text);
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) out.add(`${t[i]} ${t[i + 1]}`);
  return out;
}

export function similarity(a: string, b: string): number {
  const A = bigrams(a);
  const B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((x) => { if (B.has(x)) inter++; });
  return inter / (A.size + B.size - inter);
}

// ===================== P1: đoạn trích liên quan câu =====================

const STOPWORDS = new Set(('và của là thì các những được bị mà với cho này đó ấy một có không khi đã đang sẽ cũng rất nào gì sau đây trên dưới '
  + 'bao nhiêu như thế trong ngoài ở tại đến từ về theo hay hoặc nếu vì nên để ra vào lại còn chỉ mỗi cả đều câu phần bài mục hình ta bạn em '
  + 'hai ba bốn chín mười số nhất hơn sách giáo khoa sgk').split(' '));

/** Cụm 2 âm tiết liền nhau có ít nhất một âm tiết nội dung (tiếng Việt đơn âm tiết: so cụm để tránh trùng ngẫu nhiên "mô tả"/"mô phỏng"). */
function contentBigrams(text: string): Set<string> {
  const t = strictTokens(text);
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) {
    const [a, b] = [t[i], t[i + 1]];
    const content = (w: string) => w.length > 1 && !STOPWORDS.has(w) && !/^\p{N}+$/u.test(w);
    if (content(a) || content(b)) out.add(`${a} ${b}`);
  }
  return out;
}

/** Đoạn trích phải có ≥ 1 cụm từ nội dung trùng câu dẫn/phương án/ý/ngữ liệu (bỏ cụm thuộc tên bài). */
export function quoteRelevant(q: QuestionItem): boolean {
  const s = q.source;
  if (!s?.trich) return false;
  const title = contentBigrams(s.bai ?? '');
  const quote = [...contentBigrams(s.trich)].filter((w) => !title.has(w));
  if (!quote.length) return false;
  const body = contentBigrams(questionText(q) + ' ' + (q.passage ?? ''));
  return quote.some((w) => body.has(w));
}

// ===================== Kiểm toàn đề =====================

export function checkExamPrinciples(questions: QuestionItem[] = [], ctx: PrincipleContext): PrincipleReport {
  const issues: PrincipleIssue[] = [];
  const list = questions.filter(Boolean);
  const counters: Record<string, number> = { part1: 0, part2: 0, part3: 0, part4: 0 };
  const where = new Map<string, { part: string; number: number }>();
  const romans = partRomanMap(list);
  list.forEach((q) => {
    const part = partOfQuestion(q);
    where.set(q.id, { part, number: ++counters[part] });
  });
  const push = (principle: PrincipleId, q: QuestionItem | undefined, message: string, extra: Partial<PrincipleIssue> = {}) => {
    const w = q ? where.get(q.id) : undefined;
    issues.push({ principle, questionId: q?.id, part: w?.part, number: w?.number, roman: w ? romans[w.part] : undefined, message, ...extra });
  };
  const profile = subjectProfile(ctx.subject);
  const planned = plannedSlots(list, ctx.cauList ?? []);
  const levelOf = (q: QuestionItem): CognitiveLevel | undefined => planned.get(q.id)?.max ?? levelFromText(q.level);
  const total = list.length;

  if (!total) {
    return { passed: false, results: (Object.keys(PRINCIPLE_TITLES) as PrincipleId[]).map((id) => ({ id, title: PRINCIPLE_TITLES[id], passed: false, issues: [] })), issues };
  }

  // ---------- P1 ----------
  // Tài liệu chữ: dò đoạn trích chặt. Tệp ảnh/PDF scan: AI đọc trực tiếp khi ra đề — không dò, không khóa,
  // đưa vào danh sách "giáo viên đối chiếu bằng mắt".
  const allDocs = ctx.docs ?? [];
  const docs: SourceDoc[] = readableDocs(allDocs);
  const scanDocs = allDocs.filter(isScanDoc);
  const scanQuotes: ScanQuoteItem[] = [];
  const baseName = docBaseName;
  const scanDocOf = (taiLieu?: string) => {
    const wanted = baseName(taiLieu ?? '');
    return wanted ? scanDocs.find((d) => baseName(d.name) === wanted) : undefined;
  };
  if (!docs.length && !scanDocs.length) {
    push('P1', undefined, allDocs.length
      ? 'Tài liệu SGK đã tải không có chữ đọc được nên không dò được đoạn trích — cần tài liệu có chữ (Word/TXT/PDF có lớp chữ) hoặc ảnh/PDF scan.'
      : 'Chưa có tài liệu SGK trong phiên làm việc nên không dò được đoạn trích của các câu (mở từ lịch sử/tải lại trang có thể mất tệp) — hãy tải lại tài liệu SGK của bài.');
  }
  for (const q of list) {
    const s = q.source;
    if (!s || !s.bai?.trim()) {
      push('P1', q, 'chưa ghi nguồn SGK (bài)');
      continue;
    }
    if (!s.muc?.trim() && !s.thamChieu?.trim()) push('P1', q, 'nguồn chưa ghi mục hoặc hình/hoạt động/thí nghiệm SGK');
    const scanDoc = scanDocOf(s.taiLieu);
    if (scanDoc) {
      if (!s.trich?.trim()) push('P1', q, 'chưa có đoạn trích nguyên văn từ tệp scan');
      else {
        const w = where.get(q.id);
        scanQuotes.push({ questionId: q.id, part: w?.part ?? 'part1', roman: romans[w?.part ?? 'part1'], number: w?.number ?? 0, quote: s.trich.trim(), docName: scanDoc.name });
      }
    } else if (docs.length) {
      const res = checkQuote(s.trich, s.taiLieu, docs);
      if (!res.ok) push('P1', q, res.reason ?? 'đoạn trích không dò được');
      else if (!quoteRelevant(q)) push('P1', q, 'đoạn trích không liên quan nội dung câu hỏi (không có từ nội dung nào trùng câu dẫn/phương án, hoặc chỉ lặp tên bài) — trích đúng đoạn SGK làm căn cứ cho câu');
    } else if (scanDocs.length) {
      push('P1', q, `chưa ghi tài liệu nguồn ("source.tai_lieu") — ghi đúng tên tệp scan (${scanDocs.map((d) => d.name).join(', ')}) để giáo viên đối chiếu`);
    } else if (!s.trich?.trim()) {
      push('P1', q, 'chưa có đoạn trích nguyên văn từ SGK');
    }
  }
  const ext = list.filter((q) => q.isExtension);
  const totalScore = list.reduce((sum, q) => sum + (q.score || 0), 0);
  const extScore = ext.reduce((sum, q) => sum + (q.score || 0), 0);
  if (ext.length / total > EXTENSION_MAX_RATIO + 1e-9 || (totalScore > 0 && extScore / totalScore > EXTENSION_MAX_RATIO + 1e-9)) {
    push('P1', undefined, `Có ${ext.length}/${total} câu (${Math.round((extScore / (totalScore || 1)) * 100)}% số điểm) đánh dấu mở rộng ngoài SGK, vượt giới hạn ${EXTENSION_MAX_RATIO * 100}% — chuyển bớt câu về nội dung SGK.`);
  }

  // ---------- P2 ----------
  let realCount = 0;
  for (const q of list) {
    const c = q.context;
    if (!c) {
      push('P2', q, 'chưa phân loại bối cảnh (sản xuất/thí nghiệm/hiện tượng/thực tế/ngữ liệu/lí thuyết)');
      continue;
    }
    const real = c !== 'ly_thuyet' && profile.allowed.includes(c);
    if (real) realCount++;
    if (levelOf(q) === 'VanDung' && !real) {
      push('P2', q, `câu Vận dụng nhưng bối cảnh "${CONTEXT_LABELS[c]}" chưa phải tình huống thực tế của môn ${profile.label} (${profile.allowed.map((x) => CONTEXT_LABELS[x]).join(' / ')})`);
    }
  }
  if (realCount / total < CONTEXT_MIN_RATIO - 1e-9) {
    push('P2', undefined, `Chỉ ${realCount}/${total} câu (${Math.round((realCount / total) * 100)}%) có bối cảnh thực tế phù hợp môn ${profile.label}; cần ≥ ${CONTEXT_MIN_RATIO * 100}%.`);
  }
  for (const need of profile.required) {
    if (!list.some((q) => q.context === need)) {
      push('P2', undefined, `Môn ${profile.label} cần ít nhất 1 câu bối cảnh "${CONTEXT_LABELS[need]}".`);
    }
  }
  for (const q of list) {
    if (q.levelReview?.unrealistic?.trim() && q.levelReview.hash === questionContentHash(q)) {
      push('P2', q, `phản biện độc lập nhận xét tình huống xa rời thực tế/hư cấu: ${q.levelReview.unrealistic.trim()}`);
    }
  }

  // ---------- P3 ----------
  for (const q of list) {
    materialIssues(q.material).forEach((m) => push('P3', q, m, m.startsWith('chưa gắn ảnh thật')
      ? { missingFigure: { key: figureGroupKey(q.material) ?? '', label: figureLabel(q.material) } }
      : {}));
    referenceIssues(q).forEach((m) => push('P3', q, m));
  }
  // Ngữ văn/Lịch sử/GDCD: ngữ liệu văn bản có nguồn (đoạn trích tác phẩm/tư liệu ≥ 20 từ, câu có nguồn) tính là học liệu
  const isLiteraryPassage = (q: QuestionItem) => profile.group === 'van_su'
    && wordCount(plainPassage(q)) >= 20 && !!q.source?.bai?.trim();
  const visuals = list.filter((q) => materialValid(q.material) || isLiteraryPassage(q));
  if (visuals.length < MIN_VISUAL_QUESTIONS) {
    push('P3', undefined, `Đề mới có ${visuals.length} câu dùng học liệu hợp lệ (hình/sơ đồ/bảng/đồ thị có căn cứ${profile.group === 'van_su' ? ', hoặc ngữ liệu văn bản có nguồn' : ''}); cần ≥ ${MIN_VISUAL_QUESTIONS}.`);
  }
  // Luật "cứ 3 câu có 1 câu hình vẽ" (môn Ngữ văn/Lịch sử/GDCD dùng ngữ liệu văn bản nên không áp dụng).
  if (profile.group !== 'van_su') {
    const isFigure = (q: QuestionItem) => {
      const m = q.material;
      return !!m && (m.type === 'hinh' || m.type === 'so_do' || m.type === 'do_thi') && materialValid(m);
    };
    // Đánh số phần theo các phần có mặt trong đề (đề 3 phần: Tự luận là Phần III).
    const present = (['part1', 'part2', 'part3', 'part4'] as const).filter((pt) => list.some((q) => partOfQuestion(q) === pt));
    const ROMAN = ['I', 'II', 'III', 'IV'];
    present.forEach((part, idx) => {
      const inPart = list.filter((q) => partOfQuestion(q) === part);
      for (let i = 0; i < inPart.length; i += FIGURE_EVERY_N_QUESTIONS) {
        const group = inPart.slice(i, i + FIGURE_EVERY_N_QUESTIONS);
        if (group.some(isFigure)) continue;
        const first = i + 1;
        const last = i + group.length;
        push('P3', undefined, `Phần ${ROMAN[idx]}, ${first === last ? `câu ${first}` : `câu ${first}–${last}`}: chưa có câu nào dùng hình vẽ (hình/sơ đồ/đồ thị có căn cứ, đã gắn ảnh). Luật: cứ ${FIGURE_EVERY_N_QUESTIONS} câu phải có 1 câu hình vẽ, và hình phải là dữ kiện cần dùng để trả lời.`);
      }
    });
  }
  if (profile.needsDataVisual && !visuals.some((q) => q.material?.type === 'bang' || q.material?.type === 'do_thi')) {
    if (ctx.sourceHasNoDataTable) {
      push('P3', undefined, `SGK đã tải không có bảng số liệu nào — miễn điều kiện ≥ 1 câu bảng số liệu/đồ thị của môn ${profile.label} (app không bịa số liệu).`, { warning: true });
    } else {
      push('P3', undefined, `Môn ${profile.label} cần ≥ 1 câu phân tích bảng số liệu hoặc đồ thị (bảng biến thiên) làm minh chứng.`);
    }
  }

  // ---------- P4 ----------
  (['part1', 'part2', 'part3', 'part4'] as const).forEach((part) => {
    const inPart = list.filter((q) => partOfQuestion(q) === part);
    if (!inPart.length) return;
    const vd = inPart.filter((q) => levelOf(q) === 'VanDung');
    if (!vd.length) {
      push('P4', undefined, `Phần ${romans[part]} không có câu mức Vận dụng theo ma trận — học sinh giỏi không có cơ hội thể hiện tư duy vận dụng ở phần này.`);
    }
    const high = inPart.filter((q) => q.highDifferentiation);
    high.filter((q) => levelOf(q) !== 'VanDung').forEach((q) => push('P4', q, 'được đánh dấu vận dụng cao nhưng vị trí ma trận không phải mức Vận dụng'));
    const highVd = high.filter((q) => levelOf(q) === 'VanDung');
    if (vd.length && !highVd.length) {
      push('P4', undefined, `Phần ${romans[part]} chưa có câu vận dụng cao để phân hóa (đánh dấu 1–2 câu Vận dụng là "vận dụng cao" và nêu lí do khó ở tư duy).`);
    }
    if (highVd.length > MAX_HIGH_DIFF_PER_PART) {
      push('P4', undefined, `Phần ${romans[part]} có ${highVd.length} câu vận dụng cao (khuyến nghị 1–2).`, { warning: true });
    }
    highVd.filter((q) => !q.thinkingNote?.trim()).forEach((q) => push('P4', q, 'câu vận dụng cao chưa ghi rõ vì sao khó ở yêu cầu tư duy (thinkingNote)'));
  });

  // ---------- P5 ----------
  for (const q of list) {
    wordingIssues(q).forEach((m) => push('P5', q, m));
    wordingWarnings(q).forEach((m) => push('P5', q, m, { warning: true }));
    if (q.levelReview?.trickyWording?.trim() && q.levelReview.hash === questionContentHash(q)) {
      push('P5', q, `phản biện độc lập phát hiện diễn đạt đánh đố: ${q.levelReview.trickyWording.trim()}`);
    }
  }

  // ---------- P6 ----------
  const texts = list.map(questionText);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const sim = similarity(texts[i], texts[j]);
      const a = planned.get(list[i].id);
      const b = planned.get(list[j].id);
      const sameYccd = !!a && !!b && a.maYCCD.length > 0 && a.maYCCD.some((m) => b.maYCCD.includes(m)) && a.max === b.max;
      const wj = where.get(list[j].id)!;
      const ref = `Câu ${wj.number} (Phần ${romans[wj.part]})`;
      if (sim >= DUPLICATE_THRESHOLD) {
        push('P6', list[i], `gần trùng nội dung với ${ref} (độ giống ${Math.round(sim * 100)}%)`);
      } else if (sameYccd && sim >= SAME_YCCD_THRESHOLD) {
        push('P6', list[i], `cùng YCCĐ, cùng mức và tương tự ${ref} (độ giống ${Math.round(sim * 100)}%) — đổi khía cạnh kiến thức`);
      }
    }
  }
  const review = ctx.review;
  if (review?.status === 'running') {
    push('P6', undefined, 'Đang chạy phản biện độc lập mức nhận thức…');
  } else if (review?.status === 'failed') {
    push('P6', undefined, `Lượt phản biện độc lập mức nhận thức bị lỗi (${review.error || 'lỗi mạng'}) — chưa được coi là đạt. Bấm "Chạy lại kiểm mức".`);
  } else if (!review) {
    push('P6', undefined, 'Chưa chạy phản biện độc lập mức nhận thức cho đề này — bấm "Chạy lại kiểm mức".');
  }
  // Theo từng câu: câu không có kết quả, hoặc nội dung đã đổi sau lượt phản biện (dấu nội dung lệch) = CHƯA PHẢN BIỆN → khóa.
  // Trạng thái "done" của lượt chạy không bao giờ mở khóa câu không có kết quả hợp lệ.
  if (review?.status === 'done') {
    for (const q of list) {
      const r = q.levelReview;
      const hash = questionContentHash(q);
      if (!r || r.hash !== hash) {
        push('P6', q, r ? 'đã sửa sau lượt phản biện — cần chấm lại mức nhận thức câu này (bấm "Chấm lại các câu đã sửa")'
          : 'chưa được phản biện độc lập mức nhận thức (bấm "Chấm lại các câu đã sửa")', { needsReview: true });
        continue;
      }
      if (r.missing) {
        push('P6', q, 'phản biện độc lập chưa chấm câu này — bấm "Chấm lại các câu đã sửa"', { needsReview: true });
        continue;
      }
      if (q.levelConfirmed?.hash === hash) continue;
      const plan = planned.get(q.id);
      const want = plan?.max ?? levelFromText(q.level);
      const mismatches: string[] = [];
      if (partOfQuestion(q) === 'part2' && plan?.sub) {
        // Mức kỳ vọng từng ý lấy từ bảng câu (luật Đ/S: a Biết, b Hiểu, c, d Vận dụng); phản biện phải chấm riêng từng ý.
        const unrated = Object.keys(plan.sub).filter((label) => !r.subLevels?.[label]);
        if (unrated.length) {
          push('P6', q, `phản biện độc lập chưa chấm mức riêng ý ${unrated.join(', ')} — bấm "Chấm lại các câu đã sửa"`, { needsReview: true });
          continue;
        }
        Object.entries(plan.sub).forEach(([label, lvl]) => {
          const got = r.subLevels?.[label];
          if (got && got !== lvl) mismatches.push(`ý ${label}: ma trận ${LEVEL_NAME[lvl]}, phản biện ${LEVEL_NAME[got]}`);
        });
      } else if (want && r.level && r.level !== want) {
        mismatches.push(`ma trận ${LEVEL_NAME[want]}, phản biện ${LEVEL_NAME[r.level]}`);
      }
      if (mismatches.length) {
        push('P6', q, `lệch mức nhận thức (${mismatches.join('; ')})${r.note ? ` — ${r.note}` : ''}. Sửa câu (rồi chấm lại) hoặc bấm "Tôi đã kiểm, mức đúng".`, { levelMismatch: true });
      }
    }
  }

  const results: PrincipleResult[] = (Object.keys(PRINCIPLE_TITLES) as PrincipleId[]).map((id) => {
    const mine = issues.filter((x) => x.principle === id);
    return { id, title: PRINCIPLE_TITLES[id], passed: !mine.some((x) => !x.warning), issues: mine };
  });
  return { passed: results.every((r) => r.passed), results, issues, scanQuotes };
}

/** Thông báo khóa xuất (undefined khi đạt cả sáu nguyên tắc). */
export function formatPrincipleIssues(report: PrincipleReport, limit = 4): string | undefined {
  const blocking = report.issues.filter((i) => !i.warning);
  if (report.passed && !blocking.length) return undefined;
  const failed = report.results.filter((r) => !r.passed).map((r) => r.id).join(', ');
  const shown = blocking.slice(0, limit).map((i) => `[${i.principle}] ${issueLabel(i).replace(/[.;\s]+$/u, '')}`);
  const more = blocking.length > limit ? `; và ${blocking.length - limit} lỗi khác` : '';
  return `Đề chưa đạt luật 6 nguyên tắc (${failed}): ${shown.join('; ')}${more}. Xem bảng "Kiểm định 6 nguyên tắc" và sửa từng câu trước khi xuất.`;
}

/** Lỗi theo câu (để viền đỏ + "Sửa ngay"). */
export function principleIssuesByQuestion(report: PrincipleReport): Map<string, string[]> {
  const map = new Map<string, string[]>();
  report.issues.filter((i) => i.questionId && !i.warning).forEach((i) => {
    map.set(i.questionId!, [...(map.get(i.questionId!) ?? []), `[${i.principle}] ${i.message}`]);
  });
  return map;
}
