import { QuestionItem, RubricStep, SubStatement } from '../types/exam';

/**
 * LUẬT ĐÁP ÁN THEO MẪU "ĐỀ KIỂM TRA - RÚT GỌN - CHUẨN CHỈNH" (giáo viên đã chốt):
 * - Phần II Đúng/Sai: mỗi ý a–d phải có "Hướng dẫn giải thích ngắn gọn"; ý có số liệu phải ghi phép tính.
 * - Phần III Tự luận: mỗi dòng barem đúng 0,25 điểm; dòng tính toán có công thức, thay số, kết quả kèm đơn vị.
 * Các hàm ở đây chỉ KIỂM (không tự sửa nội dung); cổng xuất (answerIntegrity → releaseGate) dùng chung.
 */

export const MIN_TF_EXPLANATION_WORDS = 5;
export const RUBRIC_LINE_POINT = 0.25;
const LINE_CENTS = 25;

/** Đơn vị SI và đơn vị thường gặp trong đề tiếng Việt (so khớp phân biệt hoa/thường, dài trước ngắn sau). */
export const UNIT_TOKENS: string[] = [
  'vòng/phút', 'vòng/s', 'km/h', 'm/s²', 'm/s2', 'm/s', 'cm/s', 'km/s', 'rad/s', 'kg/m³', 'kg/m3', 'g/cm³', 'g/cm3',
  'g/mol', 'mol/L', 'N/m²', 'N/m2', 'N/m', 'N.m', 'Nm', 'J/kg', 'J/(kg.K)', 'J/kgK', 'W/m²',
  'kWh', 'kW.h', 'Wh', 'mAh', 'Ah', 'HRC', 'HB', 'HV', 'MJ', 'kJ', 'J', 'cal', 'kcal', 'MW', 'kW', 'W', 'mW', 'kN', 'N', 'kPa', 'MPa', 'Pa', 'atm', 'mmHg', 'bar',
  'kV', 'mV', 'V', 'mA', 'kA', 'A', 'kΩ', 'MΩ', 'Ω', 'ohm', 'µF', 'μF', 'nF', 'pF', 'F', 'mH', 'H', 'T', 'Wb', 'C',
  'Hz', 'kHz', 'MHz', 'dB',
  'km²', 'km2', 'cm²', 'cm2', 'mm²', 'mm2', 'dm²', 'dm2', 'm²', 'm2', 'ha',
  'cm³', 'cm3', 'dm³', 'dm3', 'mm³', 'm³', 'm3', 'mL', 'ml', 'lít', 'L', 'l',
  'km', 'dm', 'cm', 'mm', 'µm', 'μm', 'nm', 'm',
  'tấn', 'tạ', 'yến', 'kg', 'mg', 'g',
  'giờ', 'phút', 'giây', 'ngày', 'năm', 'ms', 'min', 'h', 's',
  '°C', '℃', 'oC', '°F', 'độ C', 'độ', '°', 'K', 'rad', 'mol', 'mmol', 'M',
  'đồng', 'nghìn đồng', 'triệu đồng', 'USD', 'vòng', 'người', 'cây', 'con', 'quả', 'chiếc', 'sản phẩm', 'lần', 'bước', 'cái',
  '%',
].sort((a, b) => b.length - a.length);

const DIGIT = /\d/u;
/** Ký hiệu/chữ (kể cả tiếng Việt, Hy Lạp, lệnh LaTeX). */
const LETTER = /[A-Za-zÀ-ỹΑ-ωĐđ\\]/u;

/** Bỏ ký hiệu LaTeX đơn giản để soát chữ: $…$, \text{…}, \cdot, \times, \approx, \,. */
export function plainMath(text: unknown): string {
  let raw = String(text ?? '').normalize('NFC');
  // \frac và \sqrt có thể lồng nhau: thay từ trong ra ngoài tới khi không đổi.
  for (let i = 0; i < 6; i++) {
    const next = raw
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/gu, '($1)/($2)')
      .replace(/\\sqrt\s*\{([^{}]*)\}/gu, '√($1)');
    if (next === raw) break;
    raw = next;
  }
  return raw
    // mũ 2, 3 sau ký hiệu ("mv^2", "v^{2}") → ², ³ để nhận dạng công thức; không đụng "10^5"
    .replace(/(\p{L})\s*\^\s*\{?\s*2\s*\}?/gu, '$1²')
    .replace(/(\p{L})\s*\^\s*\{?\s*3\s*\}?/gu, '$1³')
    .replace(/\\(?:text|mathrm|mathit|rm|operatorname)\s*\{([^}]*)\}/gu, ' $1 ')
    .replace(/\\(?:cdot|times)/gu, '.')
    .replace(/\\approx/gu, '≈')
    .replace(/\\(?:,|;|!|quad|qquad)/gu, ' ')
    .replace(/\\left|\\right/gu, '')
    .replace(/\\dfrac|\\frac/gu, 'frac')
    .replace(/[{}$]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function wordCount(text: unknown): number {
  return plainMath(text).split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Có phép tính: có dấu "=" (hoặc "≈") và có chữ số. */
export function hasCalculation(text: unknown): boolean {
  const t = plainMath(text);
  return /[=≈]/u.test(t) && DIGIT.test(t);
}

/**
 * Có so sánh giữa hai số (vd "3,2% > 2,14%", "40 HB ≤ 100 HB", "89,2 m/phút nhỏ hơn 100 m/phút"): với ý Đúng/Sai,
 * lập luận bằng so sánh số liệu cũng là phép tính hợp lệ, không bắt buộc có dấu "=".
 */
export function hasNumericComparison(text: unknown): boolean {
  return /\d[\d.,]*\s*[^\d<>≤≥=≈\n]{0,15}?(?:[<>≤≥]|(?:lớn|nhỏ|bé|cao|thấp) hơn(?: hoặc bằng)?|(?:không )?vượt(?: quá)?|không quá)\s*[^\d<>≤≥=≈\n]{0,15}?[-−]?\d/iu.test(plainMath(text))
    // ít nhất một vế là số liệu thật (đại lượng có đơn vị/% hoặc số thập phân), tránh "bảng 2 lớn hơn bảng 1"
    && (hasQuantity(text) || /\d[.,]\d/u.test(plainMath(text)));
}

function unitAt(text: string): string | undefined {
  const t = text.replace(/^\s*\(?\s*/u, '');
  for (const unit of UNIT_TOKENS) {
    if (!t.startsWith(unit)) continue;
    const next = t.slice(unit.length, unit.length + 1);
    // Đơn vị phải đứng riêng (không dính chữ phía sau: "m" ≠ "mà"); "%" và ký hiệu độ không cần.
    if (!next || !/[\p{L}\p{N}]/u.test(next) || /^[%°℃]/u.test(unit)) return unit;
  }
  return undefined;
}

/** Bỏ các cụm "số + đơn vị" (vd "4 mm", "1,5 phút") để không nhầm chữ của đơn vị là ký hiệu công thức. */
function stripQuantities(text: string): string {
  let out = '';
  let last = 0;
  const re = /\d+(?:[.,]\d+)?\s*/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const unit = unitAt(text.slice(m.index + m[0].length));
    const leading = text.slice(m.index + m[0].length).length - text.slice(m.index + m[0].length).replace(/^\s*\(?\s*/u, '').length;
    if (!unit) continue;
    const end = m.index + m[0].length + leading + unit.length;
    out += `${text.slice(last, m.index)} `;
    last = end;
    re.lastIndex = end;
  }
  return out + text.slice(last);
}

/** Có số kèm đơn vị/đại lượng trong câu (vd "50 kg", "3,2 m", "80 %"). */
export function hasQuantity(text: unknown): boolean {
  const t = plainMath(text);
  const re = /\d+(?:[.,]\d+)?\s*/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (unitAt(t.slice(m.index + m[0].length))) return true;
  }
  return false;
}

/** Có phép toán giữa các số (vd "50.10", "2 + 3", "8/2", "=") trong câu. */
function hasNumericOperation(text: string): boolean {
  return /\d\s*[+\-−×x*/:^.=]\s*\d/u.test(text.replace(/(\d),(\d)/gu, '$1$2')) || /[=≈]/u.test(text) && DIGIT.test(text);
}

/**
 * Ý Đúng/Sai "có số liệu": nhận định có chữ số, và nhận định hoặc câu dẫn có đại lượng (số kèm đơn vị) hoặc phép tính.
 * Ý chỉ có số liệu ở câu dẫn mà nhận định không nói tới số nào thì không bắt ghi phép tính.
 */
export function tfItemNeedsCalculation(stem: unknown, statement: unknown): boolean {
  const s = plainMath(statement);
  if (!DIGIT.test(s.replace(/^\s*[a-d]\)\s*/u, ''))) return false;
  const st = plainMath(stem);
  return hasQuantity(s) || hasNumericOperation(s) || hasQuantity(st) || hasNumericOperation(st);
}

/** Lỗi giải thích của một ý Đúng/Sai; undefined = đạt. */
export function tfExplanationIssue(stem: unknown, sub: Pick<SubStatement, 'statement' | 'explanation'>): string | undefined {
  const explanation = plainMath(sub.explanation);
  if (!explanation) return 'thiếu giải thích';
  if (wordCount(explanation) < MIN_TF_EXPLANATION_WORDS) return `giải thích quá ngắn (dưới ${MIN_TF_EXPLANATION_WORDS} từ)`;
  if (tfItemNeedsCalculation(stem, sub.statement) && !hasCalculation(explanation) && !hasNumericComparison(explanation)) {
    return 'ý có số liệu nhưng giải thích chưa ghi phép tính hoặc so sánh số liệu (cần "=" hoặc ">", "<", "≥", "≤" giữa các số)';
  }
  return undefined;
}

/** Các ý Đúng/Sai của một câu chưa đạt luật giải thích. */
export function tfExplanationIssues(q: QuestionItem): Array<{ label: string; index: number; message: string }> {
  const stem = [q.passage, q.question].filter(Boolean).join(' ');
  return (q.subItems ?? []).flatMap((sub, index) => {
    const message = tfExplanationIssue(stem, sub);
    return message ? [{ label: sub?.label || 'abcd'[index], index, message }] : [];
  });
}

/** Nội dung barem: bỏ gạch đầu dòng "•" và đuôi "| 0,25 điểm" nếu AI chép theo mẫu vào nội dung. */
export function cleanRubricDetail(detail: unknown): string {
  return String(detail ?? '')
    .replace(/^\s*[•\-–*]\s*/u, '')
    .replace(/\s*\|\s*\d+(?:[.,]\d+)?\s*(?:điểm|đ)\s*\.?\s*$/iu, '')
    .trim();
}

/** Dấu nội dung một dòng barem (dùng cho xác nhận "không có đơn vị": sửa dòng là mất xác nhận). */
export function rubricLineFingerprint(detail: unknown): string {
  const text = cleanRubricDetail(detail).normalize('NFC').replace(/\s+/gu, ' ');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16)}_${text.length}`;
}

export function isUnitlessConfirmed(step: RubricStep): boolean {
  return !!step.unitlessConfirmed && step.unitlessConfirmed === rubricLineFingerprint(step.detail);
}

export interface CalcLineCheck {
  isCalc: boolean;
  formula: boolean;
  substitution: boolean;
  result: boolean;
  unit: boolean;
}

/** Số kết quả: có thể có khoảng trắng hàng nghìn ("90 000", NBSP/U+202F đã thành khoảng trắng), thập phân, lũy thừa. */
const RESULT_NUMBER = /^\s*[-−]?\s*\d+(?:[ \u00A0\u202F]\d{3})*(?:[.,]\d+)*(?:\s*\^\s*[-−]?\d+)?(?:\s*[.x×]\s*10\s*\^?\s*[-−]?\d+)?\s*/u;
/** Vế có biểu thức công thức: chữ (ký hiệu đại lượng) kèm phép toán, vd "m.g.h", "A / t", "√(2gh)". */
const FORMULA_EXPR = /\p{L}[^=]*?[.*/+\-−×·^√]\s*\d*[\p{L}(√]|√\s*\(?[^)=]*\p{L}/u;
/** Chia bằng ":" — chỉ khi cả vế là ký hiệu : ký hiệu ("A : t", "Z₂ : Z₁"), không bắt dấu ":" trong câu văn. */
const COLON_DIVISION = /^\(?[\p{L}₀-₉]{1,4}\)?\s*:\s*\(?[\p{L}₀-₉]{1,4}\)?$/u;
/**
 * Tích ký hiệu viết liền (không dấu nhân): chỉ nhận dạng các tích hay gặp hoặc cụm có π, ρ, ½, ², ³ —
 * KHÔNG coi ký hiệu đơn có chỉ số/hậu tố ("I₁", "nZn", "Wđ", "vmax", "AC") là công thức.
 */
const COMPACT_PRODUCTS = new Set([
  'mgh', 'mg', 'ma', 'mc', 'mcΔt', 'mcΔT', 'mL', 'mλ', 'mq', 'UI', 'UIt', 'RI²', 'I²R', 'I²Rt', 'Pt', 'Fs', 'Fv', 'Fd',
  'kx', 'qU', 'qE', 'ρV', 'Vρ', 'ρgh', 'ρgV', 'Dn', 'πDn', 'nM', 'CV', 'CM.V', 'mv', 'mv²', '½mv²', 'πr²', 'πd²', 'sn', 'Sn',
  'vt', 'dh', 'DV', 'dV', 'λf', 'ωr', 'ah', 'ab', 'abc', 'BIl', 'qmt', 'CMV', 'UIt', 'dhS', 'Dgh',
]);
function isCompactProduct(token: string): boolean {
  const t = token.replace(/\/\d+(?:[.,]\d+)?$/u, '').replace(/^\d+(?:[.,]\d+)?/u, '');
  if (!/\p{L}/u.test(t) || /\s/u.test(t)) return false;
  if (COMPACT_PRODUCTS.has(t)) return true;
  return /[πρ½²³]/u.test(t) && /\p{L}/u.test(t.replace(/[πρ]/gu, '')) && !/[₀-₉]/u.test(t);
}

/**
 * Soát một dòng barem tính toán:
 * - công thức: có ký hiệu/chữ ở vế trái của MỘT dấu "=" bất kỳ trong dòng (vd "Ta có 2x + 3 = 7 nên x = 2");
 * - thay số: chỉ bắt khi dòng có chuỗi "= biểu thức công thức = …" (vd "Wt = m.g.h = 60 J" thiếu thay số);
 *   dòng chỉ một "=" mà vế phải là số (+ đơn vị) là dòng KẾT LUẬN, không đòi thay số ("W = 60 J", "Đổi 36 km/h = 10 m/s");
 * - kết quả cuối là số (nhận khoảng trắng hàng nghìn) kèm đơn vị.
 */
export function checkCalcLine(detail: unknown): CalcLineCheck {
  const text = plainMath(cleanRubricDetail(detail).replace(/^\s*[a-zđ]\)\s*/iu, ''));
  if (!hasCalculation(text)) return { isCalc: false, formula: true, substitution: true, result: true, unit: true };
  const segments = text.split(/[=≈]/u);
  const formula = segments.slice(0, -1).some((seg) => LETTER.test(/(\S+)\s*$/u.exec(seg)?.[1] ?? ''));
  const middle = segments.slice(1, -1);
  // Vế công thức: có phép toán giữa ký hiệu ("m.g.h", "L/(s·n)") hoặc một cụm ký hiệu viết liền ("mgh", "ρV", "πDn/1000").
  // Mỗi vế công thức phải có một vế THAY SỐ đứng sau nó (trước kết quả cuối): "Wt = mgh = 60 J" thiếu thay số;
  // "T₁ = 300/(0,4.500) = 1,5 phút; T₂ = L/(s.n) = 6 phút" thiếu thay số ở phép tính thứ hai.
  const isFormulaSeg = (seg: string) => {
    const t = stripQuantities(seg).trim();
    return FORMULA_EXPR.test(t) || COLON_DIVISION.test(t) || isCompactProduct(t);
  };
  const isSubstitutionSeg = (seg: string) => DIGIT.test(seg) && !isFormulaSeg(seg);
  let substitution = true;
  middle.forEach((seg, i) => {
    if (isFormulaSeg(seg) && !middle.slice(i + 1).some(isSubstitutionSeg)) substitution = false;
  });
  const last = segments[segments.length - 1] ?? '';
  const num = RESULT_NUMBER.exec(last);
  const result = !!num;
  const unit = !!num && !!unitAt(last.slice(num[0].length));
  return { isCalc: true, formula, substitution, result, unit };
}

const vi = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export interface RubricLineIssue {
  index: number;
  message: string;
  /** Dòng chỉ thiếu đơn vị → giáo viên có thể xác nhận "không có đơn vị". */
  unitOnly?: boolean;
  /** Dòng có điểm là bội 0,25 lớn hơn 0,25 → có thể tách dòng. */
  splittable?: boolean;
}

/** Lỗi từng dòng barem Tự luận theo mẫu (0,25 điểm/dòng; dòng tính có công thức, thay số, kết quả + đơn vị). */
export function rubricLineIssues(q: QuestionItem): RubricLineIssue[] {
  const rubric = Array.isArray(q.rubric) ? q.rubric : [];
  const issues: RubricLineIssue[] = [];
  rubric.forEach((step, index) => {
    const cents = Math.round((Number(step?.point) || 0) * 100);
    if (cents !== LINE_CENTS) {
      issues.push({
        index,
        message: `dòng ${index + 1} ghi ${vi(cents / 100)} điểm, mỗi dòng barem phải đúng 0,25 điểm`,
        splittable: cents > LINE_CENTS && cents % LINE_CENTS === 0,
      });
    }
    if (!cleanRubricDetail(step?.detail).replace(/^\s*[a-zđ]\)\s*/iu, '').trim()) {
      issues.push({ index, message: `dòng ${index + 1} chưa có nội dung chấm` });
      return;
    }
    const calc = checkCalcLine(step.detail);
    if (!calc.isCalc) return;
    const missing: string[] = [];
    if (!calc.formula) missing.push('công thức (ký hiệu trước dấu "=")');
    if (!calc.substitution) missing.push('bước thay số');
    if (!calc.result) missing.push('kết quả cuối');
    if (missing.length) issues.push({ index, message: `dòng ${index + 1} tính toán thiếu ${missing.join(', ')}` });
    if (calc.result && !calc.unit && !isUnitlessConfirmed(step)) {
      issues.push({ index, message: `dòng ${index + 1} kết quả chưa ghi đơn vị (đại lượng không đơn vị thì xác nhận "không có đơn vị")`, unitOnly: true });
    }
  });
  return issues;
}

/**
 * Tách một dòng barem điểm k×0,25 thành k dòng 0,25 điểm CHỈ khi nội dung tự có đủ k vế
 * (ngăn bằng ";", xuống dòng, "•" hoặc dấu chấm kết câu). Không đủ vế → null (giáo viên tự sửa; không bịa nội dung).
 */
export function splitRubricLine(step: RubricStep): RubricStep[] | null {
  const cents = Math.round((Number(step.point) || 0) * 100);
  if (cents <= LINE_CENTS || cents % LINE_CENTS) return null;
  const k = cents / LINE_CENTS;
  const prefix = /^\s*([a-zđ]\)\s*)/iu.exec(step.detail)?.[1] ?? '';
  const body = cleanRubricDetail(step.detail.slice(prefix.length));
  const pieces = body
    .split(/\s*(?:;|\n|•|(?<=[^\d\s])\.\s+(?=\p{Lu}))\s*/u)
    .map((p) => p.trim().replace(/[.;]\s*$/u, ''))
    .filter(Boolean);
  if (pieces.length < k) return null;
  const groups: string[][] = Array.from({ length: k }, () => []);
  pieces.forEach((piece, i) => groups[Math.min(k - 1, Math.floor((i * k) / pieces.length))].push(piece));
  return groups.map((g) => ({ step: step.step, point: RUBRIC_LINE_POINT, detail: `${prefix}${g.join('; ')}` }));
}
