/**
 * Đối chiếu đoạn trích của câu hỏi với văn bản tài liệu SGK giáo viên đã tải (nguyên tắc 1).
 * - Chỉ dùng chữ trích được thật từ tệp (DOCX/TXT/PDF có lớp chữ); ảnh scan/PDF không có chữ không tính.
 * - Chuẩn hóa: NFC, chữ thường, bỏ dấu thanh (để không lệch do kiểu bỏ dấu "hoà/hòa"), bỏ dấu câu,
 *   nối gạch ngắt dòng, gộp khoảng trắng.
 * - Cho phép sai lệch nhỏ: khoảng cách sửa theo TỪ ≤ 15% số từ đoạn trích (tối đa 1 từ với đoạn 8–13 từ).
 */

export interface SourceDoc {
  name: string;
  content: string;
}

/** Số từ tối thiểu của đoạn trích nguyên văn. */
export const MIN_QUOTE_WORDS = 8;
/** Tỉ lệ sai lệch theo từ cho phép khi dò đoạn trích. */
export const QUOTE_TOLERANCE = 0.15;
/** Số chữ cái tối thiểu để coi một tệp là "có chữ đọc được". */
export const MIN_READABLE_LETTERS = 200;

/** Văn bản giữ chỗ do fileParser tạo khi không trích được chữ (ảnh, PDF scan, lỗi đọc). */
const PLACEHOLDER = /^\s*\[(?:Tài liệu đính kèm|Lỗi đọc file|Tài liệu Word|Đã nhận file|Tài liệu đính kèm Word)[^\]]*\]\s*$/u;

export function readableText(content: string | undefined): string {
  const text = String(content ?? '');
  if (!text.trim() || PLACEHOLDER.test(text)) return '';
  return text;
}

export function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

/** Tài liệu có chữ đọc được (đủ để đối chiếu trích dẫn). */
export function readableDocs(docs: Array<{ name: string; content?: string }> = []): SourceDoc[] {
  return docs
    .map((d) => ({ name: d.name, content: readableText(d.content) }))
    .filter((d) => letterCount(d.content) >= MIN_READABLE_LETTERS);
}

/**
 * Cổng tạo đề: bắt buộc có tài liệu SGK có chữ. Trả về thông báo lỗi (tiếng Việt) hoặc undefined.
 */
export function sourceGateError(docs: Array<{ name: string; content?: string }> = []): string | undefined {
  if (!docs.length) {
    return 'Chưa tải tài liệu SGK của bài học. Bắt buộc tải tài liệu SGK (Word, TXT hoặc PDF có chữ) trước khi tạo đề để mọi câu hỏi có nguồn trích dẫn kiểm được.';
  }
  if (!readableDocs(docs).length) {
    const names = docs.map((d) => d.name).join(', ');
    return `Tài liệu đã tải (${names}) không có chữ đọc được (ảnh chụp/PDF scan). Cần tài liệu SGK có chữ (Word, TXT hoặc PDF có lớp chữ) để app dò được đoạn trích của từng câu.`;
  }
  return undefined;
}

export function normalizeForMatch(text: string): string {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/-\s*\n\s*/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const norm = normalizeForMatch(text);
  return norm ? norm.split(' ') : [];
}

export function quoteWordCount(quote: string | undefined): number {
  return tokenize(quote ?? '').length;
}

interface PreparedCorpus {
  joined: string;
  ids: Int32Array;
  vocab: Map<string, number>;
}

const corpusCache = new Map<string, PreparedCorpus>();
const resultCache = new Map<string, boolean>();

function prepare(content: string): PreparedCorpus {
  const cached = corpusCache.get(content);
  if (cached) return cached;
  const tokens = tokenize(content);
  const vocab = new Map<string, number>();
  const ids = new Int32Array(tokens.length);
  tokens.forEach((t, i) => {
    let id = vocab.get(t);
    if (id === undefined) {
      id = vocab.size;
      vocab.set(t, id);
    }
    ids[i] = id;
  });
  const prepared = { joined: ` ${tokens.join(' ')} `, ids, vocab };
  if (corpusCache.size > 8) corpusCache.clear();
  corpusCache.set(content, prepared);
  return prepared;
}

/** Khoảng cách sửa nhỏ nhất (theo từ) giữa đoạn trích và một đoạn bất kì của văn bản (thuật toán Sellers). */
function bestWindowDistance(quote: number[], corpus: Int32Array): number {
  const m = quote.length;
  let prev = new Int32Array(m + 1);
  let cur = new Int32Array(m + 1);
  for (let i = 0; i <= m; i++) prev[i] = i;
  let best = prev[m];
  for (let j = 1; j <= corpus.length; j++) {
    cur[0] = 0;
    const c = corpus[j - 1];
    for (let i = 1; i <= m; i++) {
      const sub = prev[i - 1] + (quote[i - 1] === c ? 0 : 1);
      const del = prev[i] + 1;
      const ins = cur[i - 1] + 1;
      cur[i] = sub < del ? (sub < ins ? sub : ins) : (del < ins ? del : ins);
    }
    if (cur[m] < best) {
      best = cur[m];
      if (best === 0) return 0;
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  return best;
}

/** Đoạn trích có nằm (gần nguyên văn) trong văn bản không. */
export function quoteFoundIn(quote: string, content: string): boolean {
  const qTokens = tokenize(quote);
  if (!qTokens.length) return false;
  const key = `${content.length}:${content.slice(0, 64)}|${qTokens.join(' ')}`;
  const cached = resultCache.get(key);
  if (cached !== undefined) return cached;
  const corpus = prepare(content);
  let found = corpus.joined.includes(` ${qTokens.join(' ')} `);
  if (!found) {
    const limit = Math.floor(qTokens.length * QUOTE_TOLERANCE);
    // Đoạn trích chứa từ không có trong tài liệu quá giới hạn → chắc chắn không khớp
    const unknown = qTokens.filter((t) => !corpus.vocab.has(t)).length;
    if (limit > 0 && unknown <= limit) {
      const ids = qTokens.map((t) => corpus.vocab.get(t) ?? -1);
      found = bestWindowDistance(ids, corpus.ids) <= limit;
    }
  }
  if (resultCache.size > 2000) resultCache.clear();
  resultCache.set(key, found);
  return found;
}

export interface QuoteCheck {
  ok: boolean;
  reason?: string;
}

/** Dò đoạn trích của một câu trong tài liệu đã tải (theo tệp được ghi nguồn nếu có). */
export function checkQuote(quote: string | undefined, docName: string | undefined, docs: SourceDoc[]): QuoteCheck {
  const words = quoteWordCount(quote);
  if (!quote || !words) return { ok: false, reason: 'chưa có đoạn trích nguyên văn từ SGK' };
  if (words < MIN_QUOTE_WORDS) {
    return { ok: false, reason: `đoạn trích chỉ có ${words} từ (cần ≥ ${MIN_QUOTE_WORDS} từ nguyên văn)` };
  }
  let pool = docs;
  const wanted = normalizeForMatch(docName ?? '');
  if (wanted) {
    const base = (name: string) => normalizeForMatch(name.replace(/\.[^.]+$/, ''));
    pool = docs.filter((d) => {
      const n = base(d.name);
      return n === base(docName ?? '') || n.includes(base(docName ?? '')) || base(docName ?? '').includes(n);
    });
    if (!pool.length) return { ok: false, reason: `tài liệu ghi nguồn "${docName}" không có trong tài liệu đã tải` };
  }
  if (pool.some((d) => quoteFoundIn(quote, d.content))) return { ok: true };
  return {
    ok: false,
    reason: wanted
      ? `không tìm thấy đoạn trích trong tệp "${docName}"`
      : 'không tìm thấy đoạn trích trong tài liệu SGK đã tải',
  };
}
