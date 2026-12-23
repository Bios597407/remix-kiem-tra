import {
  AnswerCheck,
  AnswerSolveEssay,
  AnswerSolveMcq,
  AnswerSolveTf,
  PrincipleReviewState,
  QuestionItem,
} from '../types/exam';
import { partRomanMap } from './answerIntegrity';
import { partOfQuestion, questionContentHash, subjectProfile } from './examPrinciples';

/**
 * BƯỚC "AI GIẢI LẠI ĐỀ" — kiểm đáp án độc lập (hàm thuần, không gọi mạng).
 *
 * 1) Dựng lời nhắc: CHỈ gửi câu dẫn, ngữ liệu, phương án/các ý/yêu cầu từng ý tự luận và học liệu (bảng, đồ thị dạng chữ;
 *    ảnh gửi kèm dạng inline image). KHÔNG gửi đáp án, giải thích, barem, phân tích nhiễu, nguồn/đoạn trích SGK, mức,
 *    ghi chú tư duy — kể cả đoạn SGK liên quan (để AI giải độc lập như học sinh, không bị "mớm" bởi nguồn của người ra đề).
 * 2) AI trả JSON lời giải; CODE so khớp với đáp án đề (AI không tự so).
 * 3) Cổng: chưa chạy / đang chạy / lỗi → khóa; câu thiếu kết quả, câu sửa sau khi giải → khóa tới khi giải lại;
 *    lệch đáp án → khóa tới khi sửa rồi giải lại, hoặc giáo viên xác nhận kèm lí do (gắn dấu nội dung câu).
 */

export const ANSWER_VERIFY_TITLE = 'AI giải lại đề (kiểm đáp án độc lập)';
/** Lí do xác nhận "đáp án đề đúng" tối thiểu (kí tự, đã bỏ khoảng trắng thừa). */
export const MIN_CONFIRM_REASON_CHARS = 15;
/** Sai số tương đối cho phép khi so kết quả số tự luận. */
export const NUMERIC_REL_TOLERANCE = 0.01;
/** Số câu gửi mỗi lượt gọi AI. */
export const SOLVE_BATCH_SIZE = 6;

const LETTERS = ['A', 'B', 'C', 'D'];
const OPTION_PREFIX = /^\s*(?:[A-D][.:)]\s*)+/u;
/** Dấu đánh đáp án lỡ để trong phương án ("*", "(đúng)", "✓") — gỡ trước khi gửi AI. */
const OPTION_MARKS = /^(?:\s*[*✓✔]+\s*)+|(?:\s*(?:[*✓✔]+|\((?:đúng|đ|đáp án|correct)\)))+\s*$/giu;
export const cleanOption = (o: unknown) => String(o ?? '').replace(OPTION_PREFIX, '').replace(OPTION_MARKS, '').trim();

type Kind = 'mcq' | 'tf' | 'essay' | 'short';

export function solveKind(q: QuestionItem): Kind {
  const part = partOfQuestion(q);
  if (part === 'part2') return 'tf';
  if (part === 'part3') return 'short';
  if (part === 'part4') return 'essay';
  return 'mcq';
}

/** Nhãn ý Đ/S: chữ a–d đứng riêng ở cuối ("a", "a)", "Ý a", "Câu a", "TL1_a"); không đọc được → theo thứ tự. */
export const subLabel = (label: unknown, i: number) =>
  /(?:^|[^\p{L}])([a-d])\s*[).:]?\s*$/iu.exec(String(label ?? '').trim())?.[1].toLowerCase() || 'abcd'[i];

/** Nhãn ý tự luận: "TL1_a" → "a"; không tách được → theo thứ tự a, b, c… */
export function essayPartLabel(positionId: unknown, i: number): string {
  const m = /(?:^|[_\-.\s])([a-h])\)?$/i.exec(String(positionId ?? '').trim());
  return m ? m[1].toLowerCase() : 'abcdefgh'[i];
}

/** Các ý của câu tự luận (nhãn + yêu cầu); câu không chia ý → một ý nhãn "". */
export function essayParts(q: QuestionItem): Array<{ label: string; question: string; answer: string }> {
  if (q.essayParts?.length) {
    return q.essayParts.map((p, i) => ({ label: essayPartLabel(p.positionId, i), question: p.question, answer: p.answer ?? '' }));
  }
  return [{ label: '', question: '', answer: '' }];
}

// ===================== 1. Dựng lời nhắc =====================

export interface SolveImage {
  questionId: string;
  index: number;
  mimeType: string;
  data: string;
}

export interface SolveRequest {
  prompt: string;
  images: SolveImage[];
  /** Phần câu hỏi gửi AI (để kiểm "không lộ đáp án"). */
  items: unknown[];
}

const DANG: Record<Kind, string> = { mcq: 'NLC', tf: 'DS', essay: 'TL', short: 'TLN' };

function parseDataUrl(url: string | undefined): { mimeType: string; data: string } | undefined {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(String(url ?? ''));
  return m ? { mimeType: m[1], data: m[2] } : undefined;
}

/**
 * Phần đề của từng câu gửi AI — danh sách TRƯỜNG ĐƯỢC PHÉP (không bao giờ có correctAnswer, explanation, rubric,
 * essayParts.answer, subItems.isCorrect/explanation, distractorAnalysis, source, level, thinkingNote, material.sourceNote).
 */
export function buildSolveItems(questions: QuestionItem[]): { items: unknown[]; images: SolveImage[] } {
  const images: SolveImage[] = [];
  const items = questions.map((q) => {
    const kind = solveKind(q);
    const m = q.material;
    let hinh: string | undefined;
    const img = parseDataUrl(m?.image?.dataUrl);
    if (img) {
      images.push({ questionId: q.id, index: images.length + 1, ...img });
      hinh = `ẢNH SỐ ${images.length} (đính kèm sau phần văn bản)`;
    } else if (m && (m.type === 'hinh' || m.type === 'so_do')) {
      hinh = 'Câu có hình nhưng ảnh chưa được gắn';
    }
    return {
      id: q.id,
      dang: DANG[kind],
      ngu_lieu: q.passage?.trim() || undefined,
      cau_dan: q.question,
      phuong_an: kind === 'mcq' && q.options?.length
        ? Object.fromEntries(q.options.map((o, i) => [LETTERS[i] ?? String(i + 1), cleanOption(o)]))
        : undefined,
      cac_y: kind === 'tf' ? (q.subItems ?? []).map((s, i) => ({ y: subLabel(s.label, i), noi_dung: s.statement })) : undefined,
      y_tu_luan: kind === 'essay' && q.essayParts?.length
        ? q.essayParts.map((p, i) => ({ y: essayPartLabel(p.positionId, i), yeu_cau: p.question }))
        : undefined,
      hoc_lieu: m ? {
        loai: m.type,
        tieu_de: m.title,
        bang: m.table,
        // Đồ thị: chỉ nhãn trục và các điểm (không gửi tiêu đề/chú thích có thể lộ đáp án)
        do_thi: m.chart ? {
          xLabel: m.chart.xLabel,
          yLabel: m.chart.yLabel,
          series: (m.chart.series ?? []).map((sr) => ({ name: sr.name, points: sr.points })),
        } : undefined,
        hinh,
      } : undefined,
    };
  });
  return { items, images };
}

export function buildSolvePrompt(questions: QuestionItem[], config: { subject: string; grade?: string }): SolveRequest {
  const { items, images } = buildSolveItems(questions);
  const openEssay = subjectProfile(config.subject).group === 'van_su';
  const essayRule = openEssay
    ? `- Tự luận ("TL"): môn có đáp án mở — với mỗi ý chỉ nêu dàn ý ngắn các ý chính ("ket_luan"), "ket_qua": [].`
    : `- Tự luận ("TL"): giải NGẮN từng ý ("loi_giai": các bước chính, ≤ 4 dòng) và ghi KẾT QUẢ CUỐI CÙNG mà ý hỏi vào "ket_qua"
  (mỗi phần tử {"gia_tri": số JSON dùng dấu chấm thập phân, "don_vi": "đơn vị hoặc \\"\\""}; chỉ ghi kết quả cuối, KHÔNG ghi số trung gian
  hay dữ kiện đề cho). Ý không có kết quả số (giải thích, nêu tên…) → "ket_qua": [] và ghi kết luận vào "ket_luan".`;
  const shortRule = `- Trả lời ngắn ("TLN"): "ket_qua": [{"gia_tri": số, "don_vi": "..."}].`;
  const prompt = `Bạn là HỌC SINH GIỎI lớp ${config.grade ?? ''} môn ${config.subject} đang làm bài kiểm tra (Chương trình GDPT 2018).
Hãy TỰ GIẢI từng câu dưới đây một cách ĐỘC LẬP, chỉ dựa vào dữ kiện trong đề (câu dẫn, ngữ liệu, bảng, đồ thị, ảnh đính kèm)
và kiến thức chuẩn của môn học. Bạn KHÔNG có đáp án; không đoán ý người ra đề — giải như làm bài thật rồi tự soát lại.
Trung thực tuyệt đối: thà báo câu có vấn đề còn hơn chọn bừa.
- Nhiều lựa chọn ("NLC"): chọn MỘT phương án đúng nhất vào "dap_an". Xét kĩ TỪNG phương án: nếu còn phương án khác cũng đúng
  hoặc chấp nhận được về chuyên môn → liệt kê chữ cái ở "phuong_an_cung_dung". Đề thiếu dữ kiện, mâu thuẫn, mơ hồ, hình/bảng không
  đủ để kết luận → "thieu_du_kien": true. "li_do": lí do ngắn (≤ 2 câu).
- Đúng/Sai ("DS"): xét RIÊNG từng ý; "dung": true nếu nhận định đúng, false nếu sai. Ý mơ hồ/không đủ dữ kiện để kết luận chắc chắn
  → "mo_ho": true. "li_do": lí do ngắn cho từng ý.
${essayRule}
${shortRule}
Ảnh đính kèm được đánh số theo "hoc_lieu.hinh" (ẢNH SỐ k).

DANH SÁCH CÂU (JSON):
${JSON.stringify(items, null, 1)}

Trả về DUY NHẤT một mảng JSON, đủ ${items.length} phần tử, giữ nguyên "id":
[{"id": "...", "dang": "NLC", "dap_an": "A|B|C|D", "phuong_an_cung_dung": [], "thieu_du_kien": false, "li_do": "..."},
 {"id": "...", "dang": "DS", "cac_y": {"a": {"dung": true, "mo_ho": false, "li_do": "..."}, "b": {...}, "c": {...}, "d": {...}}, "thieu_du_kien": false, "li_do": ""},
 {"id": "...", "dang": "TL", "cac_y": [{"y": "a", "loi_giai": "...", "ket_qua": [{"gia_tri": 1.5, "don_vi": "phút"}], "ket_luan": "...", "thieu_du_kien": false}], "li_do": ""}]`;
  return { prompt, images, items };
}

// ===================== 2. Đọc phản hồi AI =====================

const truthy = (v: unknown) => v === true || /^(true|có|co|yes|1)$/i.test(String(v ?? '').trim());

function toBool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  const t = String(v ?? '').trim().toLowerCase();
  if (/^(true|đúng|dung|đ|d|t)$/.test(t)) return true;
  if (/^(false|sai|s|f|không đúng|không|chưa đúng)$/.test(t)) return false;
  return undefined;
}

const letterOf = (v: unknown) => {
  const t = String(v ?? '');
  const m = /^\s*\(?([A-Da-d])(?![\p{L}])/u.exec(t) ?? /(?:phương án|đáp án|chọn)\s*:?\s*\(?([A-D])(?![\p{L}])/iu.exec(t);
  return m ? m[1].toUpperCase() : undefined;
};

function parseMcq(r: any, q: QuestionItem): AnswerSolveMcq | undefined {
  const raw0 = r.dap_an ?? r.answer;
  // AI ghi nguyên nội dung phương án thay vì chữ cái → tra theo nội dung
  const byText = (q.options ?? []).findIndex((o) => cleanOption(o).toLowerCase().replace(/[.\s]+$/, '') === String(raw0 ?? '').trim().toLowerCase().replace(/[.\s]+$/, ''));
  const answer = letterOf(raw0) ?? (byText >= 0 ? LETTERS[byText] : undefined);
  if (!answer) return undefined;
  const raw = Array.isArray(r.phuong_an_cung_dung) ? r.phuong_an_cung_dung : String(r.phuong_an_cung_dung ?? '').split(/[,;\s]+/);
  const alsoCorrect = [...new Set(raw.map(letterOf).filter((x: string | undefined): x is string => !!x && x !== answer))] as string[];
  return { kind: 'mcq', answer, alsoCorrect, insufficient: truthy(r.thieu_du_kien), reason: String(r.li_do ?? '').trim() || undefined };
}

function parseTf(r: any, q: QuestionItem): AnswerSolveTf | undefined {
  const src = r.cac_y;
  const lookup = new Map<string, any>();
  if (Array.isArray(src)) src.forEach((x: any, i: number) => lookup.set(subLabel(x?.y ?? x?.label, i), x));
  else if (src && typeof src === 'object') Object.entries(src).forEach(([k, v], i) => lookup.set(subLabel(k, i), v));
  const items: AnswerSolveTf['items'] = {};
  for (const [i, s] of (q.subItems ?? []).entries()) {
    const label = subLabel(s.label, i);
    const x = lookup.get(label);
    const value = toBool(x && typeof x === 'object' ? x.dung ?? x.value : x);
    if (value === undefined) return undefined; // thiếu ý → câu chưa giải
    items[label] = { value, ambiguous: x && typeof x === 'object' ? truthy(x.mo_ho) : false, reason: String(x?.li_do ?? '').trim() || undefined };
  }
  if (!Object.keys(items).length) return undefined;
  return { kind: 'tf', items, insufficient: truthy(r.thieu_du_kien), reason: String(r.li_do ?? '').trim() || undefined };
}

/** Độ chính xác của một số JSON (25.92 → 0,01; 6 → 1; dạng mũ → 0 = coi như chính xác). */
export function jsonPrecision(v: number): number {
  const t = String(v);
  if (/e/i.test(t)) return 0;
  return 10 ** -((t.split('.')[1] ?? '').length);
}

function parseResults(v: unknown): AnswerSolveEssay['parts'][number]['results'] {
  const arr = Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v];
  const out: AnswerSolveEssay['parts'][number]['results'] = [];
  for (const x of arr) {
    const rawValue = x && typeof x === 'object' ? (x as any).gia_tri ?? (x as any).value : x;
    const unit = x && typeof x === 'object' ? String((x as any).don_vi ?? (x as any).unit ?? '').trim() : '';
    if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
      out.push({ value: rawValue, unit: unit || undefined, precision: jsonPrecision(rawValue) });
      continue;
    }
    const n = extractNumbers(String(rawValue ?? ''))[0];
    const reading = n?.readings[0];
    if (reading) out.push({ value: reading.value, unit: unit || n.unitText, precision: reading.precision });
  }
  return out;
}

function parseEssay(r: any, q: QuestionItem, kind: Kind): AnswerSolveEssay | undefined {
  if (kind === 'short') {
    const results = parseResults(r.ket_qua ?? r.dap_an);
    if (!results.length) return undefined;
    return { kind: 'essay', parts: [{ label: '', results, solution: String(r.loi_giai ?? '').trim() || undefined }], reason: String(r.li_do ?? '').trim() || undefined };
  }
  const src = Array.isArray(r.cac_y) ? r.cac_y : r.cac_y && typeof r.cac_y === 'object'
    ? Object.entries(r.cac_y).map(([y, v]) => ({ y, ...(v as object) })) : [];
  const wanted = essayParts(q);
  const parts: AnswerSolveEssay['parts'] = [];
  for (const w of wanted) {
    const x = wanted.length === 1 && !w.label
      ? (src[0] ?? r)
      : src.find((p: any, j: number) => essayPartLabel(p?.y ?? p?.label, j) === w.label);
    if (!x || typeof x !== 'object') return undefined; // thiếu ý → câu chưa giải
    parts.push({
      label: w.label,
      solution: String(x.loi_giai ?? '').trim() || undefined,
      conclusion: String(x.ket_luan ?? '').trim() || undefined,
      results: parseResults(x.ket_qua),
      insufficient: truthy(x.thieu_du_kien),
    });
  }
  return { kind: 'essay', parts, reason: String(r.li_do ?? '').trim() || undefined };
}

/** Gắn lời giải của AI vào câu (kèm dấu nội dung gồm đáp án); câu thiếu/sai khuôn → missing (chưa giải, vẫn khóa). */
export function applySolveResult(questions: QuestionItem[], parsed: unknown, at = Date.now()): QuestionItem[] {
  const arr: any[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? (Object.values(parsed as object).find(Array.isArray) as any[]) ?? []
      : [];
  const byId = new Map<string, any>();
  arr.forEach((r) => { if (r && typeof r === 'object' && r.id !== undefined) byId.set(String(r.id), r); });
  return questions.map((q) => {
    const r = byId.get(q.id);
    const kind = solveKind(q);
    const solved = !r ? undefined : kind === 'mcq' ? parseMcq(r, q) : kind === 'tf' ? parseTf(r, q) : parseEssay(r, q, kind);
    const check: AnswerCheck = solved ? { hash: questionContentHash(q), solved, at } : { hash: questionContentHash(q), missing: true, at };
    return { ...q, answerCheck: check };
  });
}

// ===================== 3. So khớp bằng code =====================

const SUPERSCRIPT: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
const fromSuper = (t: string) => t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (c) => SUPERSCRIPT[c]).replace(/−/g, '-');

export interface NumberReading {
  value: number;
  /** Độ chính xác tuyệt đối theo cách viết (25,9 → 0,1; 404 → 1; phân số → 0 = chính xác). */
  precision: number;
  /** Cách đọc "%" → chia 100 (chỉ dùng khi AI không ghi đơn vị %). */
  percent?: boolean;
}

/** Cách đọc một số viết kiểu Việt Nam (phẩy thập phân, chấm/khoảng trắng nghìn) — trả mọi cách đọc hợp lí kèm độ chính xác. */
function readNumberToken(token: string): NumberReading[] {
  const t = token.replace(/−/g, '-');
  const neg = t.startsWith('-');
  const body = neg ? t.slice(1) : t;
  const sign = neg ? -1 : 1;
  const out: NumberReading[] = [];
  const add = (value: number, decimals: number) => {
    if (Number.isFinite(value) && !out.some((r) => r.value === value * sign)) out.push({ value: value * sign, precision: 10 ** -decimals });
  };
  const hasComma = body.includes(',');
  const hasDot = body.includes('.');
  if (hasComma && hasDot) {
    const lastComma = body.lastIndexOf(',');
    const lastDot = body.lastIndexOf('.');
    if (lastComma > lastDot) add(Number(body.replace(/\./g, '').replace(',', '.')), body.length - lastComma - 1);
    else add(Number(body.replace(/,/g, '')), body.length - lastDot - 1);
  } else if (hasComma || hasDot) {
    const sep = hasComma ? ',' : '.';
    const groups = body.split(sep);
    if (groups.length === 2) add(Number(`${groups[0]}.${groups[1]}`), groups[1].length);
    if (groups.slice(1).every((g) => g.length === 3)) add(Number(groups.join('')), 0);
  } else {
    add(Number(body), 0);
  }
  return out;
}

export interface ExtractedNumber {
  raw: string;
  /** Mọi giá trị có thể đọc (để dò); so khớp dùng readings (kèm độ chính xác). */
  values: number[];
  readings: NumberReading[];
  unit?: string;
  /** Đơn vị như viết trong đáp án (để hiển thị). */
  unitText?: string;
  /** Vị trí trong văn bản. */
  index: number;
  end: number;
  /** Số chỉ là nhãn/tham chiếu ("Hình 2", "Bảng 1.1", "(1)", "Câu 3") — không phải kết quả. */
  label?: boolean;
}

const UNIT_ALIASES: Record<string, string> = {
  'lít': 'l', 'lit': 'l', 'giờ': 'h', 'gio': 'h', 'giây': 's', 'giay': 's', 'sec': 's', 'phut': 'phút', 'min': 'phút',
  'vg/ph': 'vòng/phút', 'v/ph': 'vòng/phút', 'rpm': 'vòng/phút', 'gam': 'g', 'kilogam': 'kg', 'tan': 'tấn',
  'mét': 'm', 'met': 'm', 'milimet': 'mm', 'milimét': 'mm', 'centimet': 'cm', 'xentimet': 'cm', 'kilomet': 'km', 'kilômét': 'km',
  'm/min': 'm/phút', 'm/ph': 'm/phút', 'km/giờ': 'km/h', 'km/gio': 'km/h', 'ohm': 'ω', 'độc': '°c', '℃': '°c', 'oc': '°c', 'độ': '°', 'µm': 'μm', 'kmh': 'km/h',
};
const KNOWN_UNITS = new Set([
  'mm', 'cm', 'dm', 'm', 'km', 'μm', 'nm', 'mm2', 'cm2', 'dm2', 'm2', 'km2', 'ha', 'mm3', 'cm3', 'dm3', 'm3', 'ml', 'l',
  'mg', 'g', 'kg', 'tạ', 'tấn', 'n', 'kn', 'pa', 'kpa', 'mpa', 'atm', 'j', 'kj', 'cal', 'kcal', 'w', 'kw', 'mw', 'wh', 'kwh',
  'v', 'kv', 'mv', 'a', 'ma', 'ω', 'kω', 'hz', 'khz', 's', 'ms', 'phút', 'h', 'ngày', 'tháng', 'năm', '°c', 'k', '°', 'rad', '%',
  'mol', 'm/s', 'cm/s', 'm/phút', 'km/h', 'm/s2', 'vòng/phút', 'kg/m3', 'g/cm3', 'g/ml', 'mol/l', 'n/m2', 'n.m', 'nm2', 'đồng', 'triệu', 'nghìn',
  'tỉ', 'tỷ', 'lần', 'người', 'hb', 'hrc', 'db', 'lux', 'lm', 'bit', 'byte', 'kb', 'mb', 'gb',
]);

/** Quy đổi đơn vị cơ bản (thời gian, khối lượng, độ dài) về đơn vị gốc của nhóm. */
const UNIT_FACTOR: Record<string, [string, number]> = {
  ms: ['thoi_gian', 1e-3], s: ['thoi_gian', 1], 'phút': ['thoi_gian', 60], h: ['thoi_gian', 3600], 'ngày': ['thoi_gian', 86400],
  mg: ['khoi_luong', 1e-6], g: ['khoi_luong', 1e-3], kg: ['khoi_luong', 1], 'tạ': ['khoi_luong', 100], 'tấn': ['khoi_luong', 1000],
  'μm': ['do_dai', 1e-6], mm: ['do_dai', 1e-3], cm: ['do_dai', 1e-2], dm: ['do_dai', 0.1], m: ['do_dai', 1], km: ['do_dai', 1000],
  'm/s': ['van_toc', 1], 'cm/s': ['van_toc', 0.01], 'm/phút': ['van_toc', 1 / 60], 'km/h': ['van_toc', 1 / 3.6],
};

export function normalizeUnit(unit: unknown): string | undefined {
  let u = fromSuper(String(unit ?? '')).normalize('NFC').trim().toLowerCase()
    .replace(/\^/g, '').replace(/\s+/g, '').replace(/[.;:,)]+$/u, '');
  if (!u) return undefined;
  u = UNIT_ALIASES[u] ?? u;
  return KNOWN_UNITS.has(u) ? u : undefined;
}

const SCALE_WORDS: Record<string, number> = { 'nghìn': 1e3, 'ngàn': 1e3, 'triệu': 1e6, 'tỉ': 1e9, 'tỷ': 1e9 };
const LABEL_BEFORE = /(?:hình|bảng|câu|mục|bài|trang|chương|tiết|phần|bước|ý|sơ đồ|biểu đồ|đồ thị|mẫu|công thức)\s*$/iu;

/**
 * Tách các số (kèm cách đọc, đơn vị theo sau nếu nhận ra, vị trí) trong một đoạn đáp án/barem.
 * Bỏ chữ số dính liền sau chữ cái (T1, F2, CO2); đánh dấu số là nhãn ("Hình 2", "(1)").
 */
export function extractNumbers(text: string): ExtractedNumber[] {
  const src = String(text ?? '').normalize('NFC');
  const out: ExtractedNumber[] = [];
  const re = /(?<![\p{L}\d_])(?:([-−]?\d+(?:[.,]\d+)?)\s*(?:[·×x*]|\.(?=\s*10\s*[\^⁰¹²³⁴⁵⁶⁷⁸⁹⁻]))\s*10\s*(?:\^\s*\{?\s*([-−]?\d+)\s*\}?|([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))|([-−]?\d+)\s*\/\s*(\d+)(?![\d.,]|\s*\()|[-−]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\d.,])|[-−]?\d+(?:[.,]\d+)*)/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let readings: NumberReading[];
    if (m[1] !== undefined) {
      const exp = Number(fromSuper(m[2] ?? m[3] ?? '0'));
      readings = readNumberToken(m[1]).map((r) => ({ value: r.value * 10 ** exp, precision: r.precision * 10 ** exp }));
    } else if (m[4] !== undefined) {
      const den = Number(m[5]);
      readings = den ? [{ value: Number(m[4].replace('−', '-')) / den, precision: 0 }] : [];
    } else if (/[ \u00a0\u202f]/.test(m[0])) {
      readings = [{ value: Number(m[0].replace(/[ \u00a0\u202f]/g, '').replace('−', '-')), precision: 1 }];
    } else {
      readings = readNumberToken(m[0]);
    }
    const before = src.slice(0, m.index);
    const after = src.slice(re.lastIndex);
    const unitToken = /^\s*([^\s\d,;:()[\]{}=+<>]+[23]?(?:\/[^\s\d,;:()[\]{}=+<>]+[23]?)?)/u.exec(after)?.[1];
    // "1 a)" là nhãn ý, không phải đơn vị ampe
    const unit = /^\s*[a-h]\)/i.test(after) ? undefined : normalizeUnit(unitToken);
    const scale = SCALE_WORDS[String(unitToken ?? '').toLowerCase().replace(/[.,;]+$/, '')];
    if (scale) readings = [...readings, ...readings.map((r) => ({ value: r.value * scale, precision: r.precision * scale }))];
    if (unit === '%') readings = [...readings, ...readings.map((r) => ({ value: r.value / 100, precision: r.precision / 100, percent: true }))];
    const label = LABEL_BEFORE.test(before) || (/\(\s*$/.test(before) && /^\s*\)/.test(after));
    const unitText = unit ? String(unitToken).replace(/[.;:,)]+$/u, '') : undefined;
    if (readings.length) {
      out.push({ raw: m[0], values: readings.map((r) => r.value), readings, unit, unitText, index: m.index, end: re.lastIndex, label });
    }
  }
  return out;
}

/** Số đứng sau "=" / "≈" mà không phải toán hạng của phép tính tiếp theo (300/(…), 400·0,01, 400 + 4). */
function isEqualsResult(src: string, n: ExtractedNumber): boolean {
  if (!/[=≈]\s*$/.test(src.slice(0, n.index))) return false;
  return !/^\s*(?:[/·×*^:+]|[-−]\s*[\d(]|\()/.test(src.slice(n.end));
}

/**
 * TẬP KẾT QUẢ CUỐI của một đoạn đáp án (chỉ kết quả, không số trung gian/dữ kiện/nhãn):
 * - có nhãn "Đáp số"/"ĐS"/"Kết quả:" → số đầu tiên sau nhãn cuối cùng;
 * - không thì: các số đứng sau "=" / "≈" (bỏ toán hạng) trong ĐOẠN CUỐI có phép tính (đoạn = tách theo ";", ". ", xuống dòng)
 *   + số đi với "lần" trong đoạn cuối cùng của văn bản;
 * - đoạn văn không có "=", "≈" hay nhãn → không có kết quả số (số trong câu định tính là dữ kiện, không phải kết quả).
 */
export function finalResults(text: string): ExtractedNumber[] {
  const src = String(text ?? '').normalize('NFC');
  const nums = extractNumbers(src).filter((n) => !n.label);
  if (!nums.length) return [];
  const marker = [...src.matchAll(/(?:đáp số|(?<![\p{L}])ĐS(?![\p{L}])|kết quả(?: cuối)?\s*[:：])\s*[:：]?/giu)].pop();
  if (marker) {
    const afterMarker = nums.find((n) => n.index >= (marker.index ?? 0) + marker[0].length);
    if (afterMarker) return [afterMarker];
  }
  // Ranh giới đoạn: ";" / xuống dòng / dấu chấm câu (chấm theo sau là khoảng trắng hoặc hết văn bản)
  const bounds = [0];
  for (const b of src.matchAll(/;|\n|\.(?=\s|$)/g)) bounds.push((b.index ?? 0) + 1);
  const segOf = (i: number) => bounds.filter((b) => b <= i).length - 1;
  const results = nums.filter((n) => isEqualsResult(src, n));
  const lastText = segOf(src.replace(/[\s.;]+$/u, '').length - 1);
  const timesInLast = nums.filter((n) => segOf(n.index) === lastText && n.unit === 'lần');
  if (!results.length) return [];
  const lastSeg = segOf(results[results.length - 1].index);
  // Kết quả chính (phần tử cuối) là số sau "=" cuối; số "… lần" của câu cuối đứng trước
  const out = [...timesInLast, ...results.filter((n) => segOf(n.index) === lastSeg)];
  return out.filter((n, i) => out.indexOf(n) === i);
}

/** Kết quả cuối chính (số cuối của tập kết quả). */
export function finalResult(text: string): ExtractedNumber | undefined {
  const r = finalResults(text);
  return r[r.length - 1];
}

export function numbersClose(a: number, b: number, tol = NUMERIC_REL_TOLERANCE): boolean {
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= tol * scale + 1e-12;
}

export const formatNumberVi = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return String(r).replace('.', ',');
};

/** Hai số (cùng đơn vị gốc) khớp: BẰNG NHAU sau khi làm tròn theo số kém chính xác hơn VÀ sai số tương đối ≤ 1%. */
export function numbersMatch(a: number, pa: number, b: number, pb: number): boolean {
  const half = Math.max(pa, pb) / 2;
  const eps = 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= half + eps && numbersClose(a, b);
}

/**
 * Kết quả AI có khớp một kết quả cuối của đáp án không. Đơn vị cùng nhóm (thời gian, khối lượng, độ dài, vận tốc) được quy đổi;
 * đơn vị nhận ra được ở cả hai bên mà khác nhóm → lệch đơn vị. AI ghi "%" thì không dùng cách đọc chia 100.
 */
export function matchFinalResult(result: { value: number; unit?: string; precision?: number }, expected: ExtractedNumber):
  { ok: true } | { ok: false; why: 'value' | 'unit' } {
  const aiUnit = normalizeUnit(result.unit);
  const exUnit = expected.unit;
  const pa = result.precision ?? jsonPrecision(result.value);
  const readings = expected.readings.filter((r) => !(r.percent && aiUnit === '%'));
  const fa = aiUnit ? UNIT_FACTOR[aiUnit] : undefined;
  const fe = exUnit ? UNIT_FACTOR[exUnit] : undefined;
  if (aiUnit && exUnit && aiUnit !== exUnit) {
    if (fa && fe && fa[0] === fe[0]) {
      return readings.some((r) => numbersMatch(r.value * fe[1], r.precision * fe[1], result.value * fa[1], pa * fa[1]))
        ? { ok: true } : { ok: false, why: 'value' };
    }
    return readings.some((r) => numbersMatch(r.value, r.precision, result.value, pa)) ? { ok: false, why: 'unit' } : { ok: false, why: 'value' };
  }
  return readings.some((r) => numbersMatch(r.value, r.precision, result.value, pa)) ? { ok: true } : { ok: false, why: 'value' };
}

export interface AnswerCompareRow {
  label: string;
  expected: string;
  ai: string;
  ok: boolean;
  /** true = chỉ ghi nhận (không so, không khóa). */
  noteOnly?: boolean;
}

export interface AnswerComparison {
  problems: string[];
  notes: string[];
  rows: AnswerCompareRow[];
  aiReason?: string;
}

const tfMark = (v: boolean | undefined) => (v === undefined ? '(chưa có)' : v ? 'Đúng' : 'Sai');

/** Các dòng barem của một ý tự luận (theo bước "a", "TL1_a", "Ý a" hoặc dòng mở đầu "a)"). */
export function rubricLinesOf(q: QuestionItem, label: string): string[] {
  return (q.rubric ?? []).filter((r) => {
    if (!label) return true;
    const step = String(r.step ?? '').trim().toLowerCase();
    return new RegExp(`(^|[^\\p{L}])${label}\\)?$`, 'u').test(step) || new RegExp(`^\\s*${label}\\s*\\)`, 'i').test(String(r.detail ?? ''));
  }).map((r) => r.detail ?? '');
}

/**
 * KẾT QUẢ CUỐI của một ý theo đáp án đề: lấy từ đáp án của ý (essayParts.answer; câu không chia ý: đáp án/giải thích);
 * chỉ khi đáp án ý không có số mới dùng barem (số sau "=" cuối của dòng barem cuối có phép tính).
 */
export function expectedFinal(q: QuestionItem, label: string):
  { result: ExtractedNumber; results: ExtractedNumber[]; from: 'đáp án' | 'barem' } | undefined {
  const pack = (results: ExtractedNumber[], from: 'đáp án' | 'barem') =>
    (results.length ? { result: results[results.length - 1], results, from } : undefined);
  if (solveKind(q) === 'short') {
    const text = String(q.correctAnswer ?? '');
    // Trả lời ngắn: đáp án thường chỉ là một số ("12,5") → nhận số đó
    const only = extractNumbers(text).filter((n) => !n.label);
    return pack(finalResults(text).length ? finalResults(text) : only.length === 1 ? only : [], 'đáp án');
  }
  const part = essayParts(q).find((p) => p.label === label);
  const answerText = q.essayParts?.length
    ? part?.answer ?? ''
    : `${typeof q.correctAnswer === 'string' ? q.correctAnswer : ''}\n${q.explanation ?? ''}`;
  const fromAnswer = pack(finalResults(answerText), 'đáp án');
  if (fromAnswer) return fromAnswer;
  const lines = rubricLinesOf(q, label);
  for (let i = lines.length - 1; i >= 0; i--) {
    const r = pack(finalResults(lines[i]), 'barem');
    if (r) return r;
  }
  return undefined;
}

/** Số liệu đề đã cho (câu dẫn, ngữ liệu, yêu cầu từng ý, bảng, đồ thị) — không gồm số nhãn ("Hình 2"). */
export function givenNumbers(q: QuestionItem): number[] {
  const m = q.material;
  const text = [
    q.question, q.passage ?? '', ...(q.essayParts ?? []).map((p) => p.question),
    ...(m?.table ? [...m.table.headers, ...m.table.rows.flat()] : []),
  ].join('\n');
  return [
    ...extractNumbers(text).filter((n) => !n.label).flatMap((n) => n.readings.filter((r) => !r.percent).map((r) => r.value)),
    ...(m?.chart?.series ?? []).flatMap((sr) => sr.points.flat()),
  ];
}

/** So lời giải AI với đáp án đề (thuần, không gọi AI). */
export function compareAnswer(q: QuestionItem, solved: AnswerCheck['solved'], subject: string): AnswerComparison {
  const problems: string[] = [];
  const notes: string[] = [];
  const rows: AnswerCompareRow[] = [];
  if (!solved) return { problems: ['AI chưa giải được câu này'], notes, rows };
  if (solved.kind === 'mcq') {
    const correct = letterOf(q.correctAnswer);
    rows.push({ label: 'Đáp án', expected: correct ?? '(chưa có)', ai: solved.answer, ok: solved.answer === correct });
    if (solved.answer !== correct) problems.push(`AI giải chọn ${solved.answer}, đáp án đề ${correct ?? '(chưa có)'}`);
    if (solved.alsoCorrect.length) {
      problems.push(`AI cho rằng có ≥ 2 đáp án đúng (${[solved.answer, ...solved.alsoCorrect].join(', ')})`);
    }
    if (solved.insufficient) problems.push('AI báo câu thiếu dữ kiện/mơ hồ, không chọn chắc chắn được');
    return { problems, notes, rows, aiReason: solved.reason };
  }
  if (solved.kind === 'tf') {
    (q.subItems ?? []).forEach((s, i) => {
      const label = subLabel(s.label, i);
      const ai = solved.items[label];
      const ok = !!ai && ai.value === s.isCorrect && !ai.ambiguous;
      rows.push({ label: `ý ${label}`, expected: tfMark(s.isCorrect), ai: ai ? `${tfMark(ai.value)}${ai.ambiguous ? ' (mơ hồ)' : ''}` : '(thiếu)', ok });
      if (!ai) problems.push(`ý ${label}: AI chưa giải`);
      else if (ai.value !== s.isCorrect) problems.push(`ý ${label}: đề ${tfMark(s.isCorrect)}, AI giải ${tfMark(ai.value)}${ai.reason ? ` — ${ai.reason}` : ''}`);
      else if (ai.ambiguous) problems.push(`ý ${label}: AI báo mơ hồ/không đủ dữ kiện${ai.reason ? ` — ${ai.reason}` : ''}`);
    });
    if (solved.insufficient) problems.push('AI báo câu thiếu dữ kiện/mơ hồ');
    return { problems, notes, rows, aiReason: solved.reason };
  }
  // Tự luận / trả lời ngắn
  const open = subjectProfile(subject).group === 'van_su';
  for (const part of solved.parts) {
    const name = part.label ? `ý ${part.label}` : 'câu';
    const aiText = part.results.length
      ? part.results.map((r) => `${formatNumberVi(r.value)}${r.unit ? ` ${r.unit}` : ''}`).join('; ')
      : (part.conclusion || part.solution || '(không có kết quả số)');
    if (part.insufficient) problems.push(`${name}: AI báo thiếu dữ kiện/mơ hồ`);
    if (open) {
      rows.push({ label: name, expected: '(đáp án mở – không so)', ai: aiText, ok: true, noteOnly: true });
      notes.push(`${name}: môn đáp án mở — chỉ ghi nhận dàn ý AI, không so tự động`);
      continue;
    }
    const exp = expectedFinal(q, part.label);
    if (!exp) {
      rows.push({ label: name, expected: '(không có kết quả số)', ai: aiText, ok: true, noteOnly: true });
      notes.push(`${name}: đáp án/barem không có kết quả số — chỉ ghi nhận lời giải AI, không so tự động`);
      continue;
    }
    const fmt = (n: ExtractedNumber) => `${n.raw}${n.unitText ? ` ${n.unitText}` : ''}`;
    const expText = [...exp.results].sort((a, b) => a.index - b.index).map(fmt).join(' hoặc ');
    if (!part.results.length) {
      rows.push({ label: name, expected: `${expText} (${exp.from})`, ai: aiText, ok: false });
      problems.push(`${name}: AI chưa đưa kết quả số (đáp án: ${expText})`);
      continue;
    }
    // Đạt khi có ít nhất một kết quả AI khớp một kết quả cuối của đáp án — trừ khi kết quả AI trùng đúng một số dữ kiện đề
    // mà kết quả của đáp án khác số đó (AI chép lại dữ kiện).
    const given = givenNumbers(q);
    const sameAsGiven = (v: number) => given.some((g) => Math.abs(g - v) <= 1e-9 * Math.max(1, Math.abs(v)));
    const checks = part.results.map((r) => {
      const hits = exp.results.map((e) => ({ e, m: matchFinalResult(r, e) }));
      const ok = hits.find((h) => h.m.ok);
      if (ok && sameAsGiven(r.value) && !ok.e.values.some((v) => Math.abs(v - r.value) <= 1e-9 * Math.max(1, Math.abs(v)))) {
        return { ok: false, why: 'given' as const };
      }
      return ok ? { ok: true } : { ok: false, why: hits.some((h) => !h.m.ok && h.m.why === 'unit') ? 'unit' as const : 'value' as const };
    });
    const okAny = checks.some((c) => c.ok);
    rows.push({ label: name, expected: `${expText} (${exp.from})`, ai: aiText, ok: okAny });
    if (!okAny) {
      const why = checks.some((c) => 'why' in c && c.why === 'given') ? ' (AI chép lại số dữ kiện của đề)'
        : checks.some((c) => 'why' in c && c.why === 'unit') ? ' (đơn vị khác đáp án)'
        : ' (không khớp sau khi làm tròn / lệch quá 1%)';
      problems.push(`${name}: AI giải ra ${aiText}, đáp án ${expText}${why}`);
    }
  }
  return { problems, notes, rows, aiReason: solved.reason };
}

// ===================== 4. Xác nhận của giáo viên =====================

export const normalizeReason = (reason: unknown) => String(reason ?? '').replace(/\s+/g, ' ').trim();

export function validConfirmReason(reason: unknown): boolean {
  return normalizeReason(reason).length >= MIN_CONFIRM_REASON_CHARS;
}

/** Xác nhận còn hiệu lực: đúng nội dung câu hiện tại (gồm đáp án) và có lí do. */
export function answerConfirmationValid(q: QuestionItem): boolean {
  return !!q.answerConfirmed && q.answerConfirmed.hash === questionContentHash(q) && validConfirmReason(q.answerConfirmed.reason);
}

/**
 * Giáo viên bấm "Tôi đã kiểm, đáp án đề đúng": chỉ nhận khi có lí do đủ dài VÀ câu đã có lời giải AI cho đúng nội dung hiện tại.
 * Trả undefined nếu không hợp lệ (không mở khóa).
 */
export function confirmAnswer(q: QuestionItem, reason: unknown, at = Date.now()): QuestionItem | undefined {
  if (!validConfirmReason(reason)) return undefined;
  const hash = questionContentHash(q);
  if (!q.answerCheck || q.answerCheck.hash !== hash || q.answerCheck.missing) return undefined;
  return { ...q, answerConfirmed: { hash, at, reason: normalizeReason(reason) } };
}

// ===================== 5. Báo cáo + cổng =====================

export type AnswerVerifyItemState = 'ok' | 'confirmed' | 'mismatch' | 'unsolved' | 'stale';

export interface AnswerVerifyItem {
  questionId: string;
  part: string;
  number: number;
  where: string;
  state: AnswerVerifyItemState;
  problems: string[];
  notes: string[];
  rows: AnswerCompareRow[];
  aiReason?: string;
  confirmReason?: string;
}

export interface AnswerVerifyReport {
  passed: boolean;
  /** Lỗi chung (chưa chạy / đang chạy / lỗi mạng). */
  globalIssue?: string;
  items: AnswerVerifyItem[];
  /** Câu còn khóa (lệch chưa xác nhận / chưa giải / sửa sau khi giải). */
  blocking: AnswerVerifyItem[];
}

/** Câu cần (giải lại): chưa có kết quả, kết quả thiếu, hoặc câu/đáp án đã sửa sau lượt giải. */
export function questionsNeedingSolve(questions: QuestionItem[]): QuestionItem[] {
  return questions.filter((q) => !q.answerCheck || q.answerCheck.missing || q.answerCheck.hash !== questionContentHash(q));
}

export function answerVerifyReport(questions: QuestionItem[] = [], state: PrincipleReviewState | undefined, subject: string): AnswerVerifyReport {
  const list = questions.filter(Boolean);
  const roman = partRomanMap(list);
  const counters: Record<string, number> = {};
  let globalIssue: string | undefined;
  if (!state) globalIssue = 'Chưa chạy bước "AI giải lại đề" cho đề này — bấm "Giải lại đề".';
  else if (state.status === 'running') globalIssue = 'Đang chạy "AI giải lại đề"…';
  else if (state.status === 'failed') globalIssue = `Lượt "AI giải lại đề" bị lỗi (${state.error || 'lỗi mạng'}) — chưa được coi là đạt. Bấm "Giải lại đề" hoặc "Giải lại các câu đã sửa".`;
  const items: AnswerVerifyItem[] = list.map((q) => {
    const part = partOfQuestion(q);
    counters[part] = (counters[part] ?? 0) + 1;
    const base = { questionId: q.id, part, number: counters[part], where: `Câu ${counters[part]} (Phần ${roman[part] ?? part})`, notes: [] as string[], rows: [] as AnswerCompareRow[] };
    const c = q.answerCheck;
    const hash = questionContentHash(q);
    if (!c) return { ...base, state: 'unsolved' as const, problems: ['chưa được AI giải lại'] };
    if (c.hash !== hash) return { ...base, state: 'stale' as const, problems: ['câu/đáp án đã sửa sau lượt AI giải — cần giải lại (bấm "Giải lại các câu đã sửa")'] };
    if (c.missing || !c.solved) return { ...base, state: 'unsolved' as const, problems: ['AI chưa trả lời giải cho câu này — bấm "Giải lại các câu đã sửa"'] };
    const cmp = compareAnswer(q, c.solved, subject);
    if (!cmp.problems.length) return { ...base, ...cmp, state: 'ok' as const };
    if (answerConfirmationValid(q)) return { ...base, ...cmp, state: 'confirmed' as const, confirmReason: q.answerConfirmed!.reason };
    return { ...base, ...cmp, state: 'mismatch' as const };
  });
  const blocking = items.filter((i) => i.state === 'mismatch' || i.state === 'unsolved' || i.state === 'stale');
  return { passed: !globalIssue && !blocking.length && list.length > 0, globalIssue, items, blocking };
}

/** Thông báo khóa xuất của bước "AI giải lại đề" (undefined = đạt). */
export function answerVerifyReleaseError(questions: QuestionItem[], state: PrincipleReviewState | undefined, subject: string, limit = 4): string | undefined {
  const report = answerVerifyReport(questions, state, subject);
  if (report.passed) return undefined;
  if (report.globalIssue) return `Đề chưa qua bước "AI giải lại đề": ${report.globalIssue}`;
  const shown = report.blocking.slice(0, limit).map((i) => `${i.where}: ${i.problems.join('; ').replace(/[.;\s]+$/u, '')}`);
  const more = report.blocking.length > limit ? `; và ${report.blocking.length - limit} câu khác` : '';
  return `Đề chưa qua bước "AI giải lại đề" (${report.blocking.length} câu): ${shown.join('; ')}${more}. `
    + 'Sửa câu/đáp án rồi bấm "Giải lại các câu đã sửa", hoặc bấm "Tôi đã kiểm, đáp án đề đúng" và ghi lí do.';
}
