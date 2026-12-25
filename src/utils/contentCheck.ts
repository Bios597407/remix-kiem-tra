/*
 * Dò lỗi nội dung bằng mã, không hỏi AI: câu này nói sẵn đáp án câu kia, dùng sai chữ xếp hạng ("cốt lõi"...) so với bài,
 * đạt kích thước tinh rồi mới nhiệt luyện. Chạy tức thì, không tốn lượt gọi, và cho kết quả như nhau mỗi lần.
 */
import type { QuestionItem } from '../types/exam';

const STOP = new Set(('và của là các những một trong để được có cho với khi này đó nào sau đây theo từ ở tại bằng như hoặc hay về do nhờ đã đang sẽ thì mà ra vào trên dưới đến hơn cần gì vì nên rất nhất '
  + 'phương pháp').split(/\s+/));
export const syllables = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi-VN').replace(/kĩ(?!\p{L})/gu, 'kỹ').replace(/lí(?!\p{L})/gu, 'lý').match(/[\p{L}\d]+/gu) ?? [];
export const content = (s: string) => new Set(syllables(s).filter((w) => !STOP.has(w)));
const pairs = (s: string) => { const w = syllables(s); return new Set(w.slice(1).map((x, i) => `${w[i]} ${x}`)); };
const cover = (need: Set<string>, have: Set<string>) => (need.size ? [...need].filter((w) => have.has(w)).length / need.size : 0);
/** Tách câu; dấu chấm trong số (6.000.000) không phải hết câu. */
export const sentences = (s: string) => s.split(/\n+|(?<=[.?!;])\s+/).map((x) => x.trim()).filter(Boolean);

/** Phần chữ học sinh đọc được mà dùng làm gợi ý được: lời dẫn và nhận định. Phương án trả lời thì không khẳng định điều gì. */
const visible = (q: QuestionItem): Array<{ part: string; text: string }> => [
  ...sentences([q.passage, q.question].filter(Boolean).join('\n')).map((text) => ({ part: '', text })),
  ...(q.subItems ?? []).flatMap((s) => sentences(s.statement).map((text) => ({ part: s.label, text }))),
];

export interface Leak { from: string; part: string; to: string; quote: string }
/** Câu `from` nói sẵn đáp án của câu `to`: một câu văn vừa chứa phần riêng của đáp án đúng, vừa nói về đúng điều đang hỏi. */
export function findLeaks(questions: QuestionItem[]): Leak[] {
  const leaks: Leak[] = [];
  for (const q of questions) {
    if (q.type !== 'mcq_single' && q.type !== 'short_answer') continue;
    const options = q.options ?? [], right = q.type === 'mcq_single' ? options['ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase())] ?? '' : String(q.correctAnswer);
    const others = content(options.filter((o) => o !== right).join(' ')), stem = content(q.question);
    // Chỉ xét chữ làm nên đáp án: bỏ chữ có trong phương án khác và trong chính câu hỏi
    const key = new Set([...content(right)].filter((w) => !others.has(w) && !stem.has(w)));
    const elsewhere = pairs([...options.filter((o) => o !== right), q.question].join(' . ')), phrase = new Set([...pairs(right)].filter((x) => !elsewhere.has(x)));
    if (key.size < 2) continue;
    for (const other of questions) {
      if (other === q) continue;
      const hit = visible(other).find(({ text }) => { const have = content(text); return cover(key, have) >= 0.7 && cover(phrase, pairs(text)) >= 0.5 && cover(stem, have) >= 0.35; });
      if (hit) leaks.push({ from: other.planId ?? '', part: hit.part, to: q.planId ?? '', quote: hit.text });
    }
  }
  return leaks;
}

const RANKS = ['cốt lõi', 'nền tảng', 'chủ đạo', 'then chốt', 'quan trọng nhất'];
const has = (text: string, phrase: string) => ` ${syllables(text).join(' ')} `.includes(` ${syllables(phrase).join(' ')} `);
/** Câu có gán đúng chữ xếp hạng cho khái niệm này không: "X ... là ... cốt lõi", "vai trò cốt lõi của X" hoặc "cốt lõi là X". Chỉ cùng xuất hiện thì chưa đủ. */
const owns = (text: string, owner: string, word: string) => {
  const said = ` ${syllables(text).join(' ')} `, who = ` ${syllables(owner).join(' ')} `, rank = ` ${syllables(word).join(' ')} `;
  const at = said.indexOf(rank), before = said.lastIndexOf(who, at), after = said.indexOf(who, at);
  if (before >= 0) return true;
  return after >= 0 && / (?:là|của) /.test(said.slice(at, after + 1)) && syllables(said.slice(at + rank.length - 1, after)).length <= 5;
};
/** Bài dành chữ "cốt lõi" cho một khái niệm mà câu lại gán chữ đó cho khái niệm khác: học sinh học đúng bài sẽ trả lời khác đáp án. */
export function rankFaults(text: string, lesson: string): string[] {
  const clauses = lesson.split(/[\n.;:]+/);
  return RANKS.flatMap((word) => {
    const owners = clauses.filter((c) => has(c, word)).map((c) => { const at = c.search(/\slà\s/u); return at > 0 && !has(c.slice(0, at), word) ? c.slice(0, at).trim() : ''; });
    if (!owners.length || owners.some((o) => !o)) return [];       // bài không dùng chữ này, hoặc dùng theo cách mã không đọc chắc được
    return sentences(text).filter((s) => has(s, word) && !owners.some((o) => owns(s, o, word))).slice(0, 1)
      .map(() => `Bài dùng chữ "${word}" cho "${owners[0]}", ở đây lại dùng chữ đó cho điều khác. Nên bỏ chữ "${word}" hoặc gọi đúng như bài`);
  });
}

const FINE = String.raw`(?:dung sai|cấp chính xác|độ nhám|\bRa\b)[^.;]{0,40}?\d|±\s*0?[.,]?\d`;
const HEAT = String.raw`(?:nhiệt luyện|đem tôi|tôi (?:cứng|cải thiện|và ram|thể tích|cao tần)|thấm (?:carbon|cacbon|nitơ))`;
const NEXT = String.raw`(?:sau đó|tiếp theo|rồi(?: mới)?|xong)`;
/** Đạt kích thước tinh rồi mới nhiệt luyện, không thấy gia công tinh lại. Nhiệt luyện làm biến dạng nên kích thước đó không giữ được. */
export function orderFault(text: string): string | undefined {
  const flow = new RegExp(`(?:${FINE})[\\s\\S]{0,60}?(?:${NEXT})[\\s\\S]{0,40}?${HEAT}([\\s\\S]*)$`, 'iu').exec(text);
  if (!flow || /\bmài|gia công tinh|tiện tinh|đánh bóng/iu.test(flow[1])) return undefined;
  return 'Đạt kích thước tinh rồi mới nhiệt luyện là ngược trình tự, vì nhiệt luyện làm chi tiết biến dạng. Nên nhiệt luyện trước, sau đó mài tinh để đạt kích thước';
}

/** Đoạn của tài liệu nói đúng nội dung này dù câu chữ hơi khác. Chỉ nhận khi gần như mọi chữ có nghĩa đều nằm trong một đoạn ngắn. */
export function nearPassage(lesson: string, quote: string): string | undefined {
  const need = content(quote);
  if (need.size < 4) return undefined;
  let best = '', score = 0;
  for (const line of lesson.split(/\n+/)) {
    const list = sentences(line);
    for (let i = 0; i < list.length; i++) for (let n = 1; n <= 3 && i + n <= list.length; n++) {
      const passage = list.slice(i, i + n).join(' '), have = content(passage);
      if (need.has('không') !== have.has('không') && n === 1) continue;
      const now = cover(need, have) - n * 0.01;
      if (now > score) { best = passage; score = now; }
    }
  }
  return score >= 0.78 ? best : undefined;
}
