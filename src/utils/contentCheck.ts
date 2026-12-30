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

/** Chuỗi âm tiết liền nhau dài nhất có trong cả hai câu. */
function sharedRun(a: string, b: string): string[] {
  const list = syllables(a), other = ` ${syllables(b).join(' ')} `;
  let best: string[] = [];
  for (let i = 0; i < list.length; i++) for (let n = best.length + 1; i + n <= list.length && other.includes(` ${list.slice(i, i + n).join(' ')} `); n++) best = list.slice(i, i + n);
  return best;
}
/** Chép gần nguyên một kết luận: đủ phần lớn chữ có nghĩa và có một cụm từ năm âm tiết trở lên giống hệt, mà câu hỏi `ask` chưa nói. */
const tells = (text: string, conclusion: string, ask: string, least: number) => {
  const known = content(ask), need = new Set([...content(conclusion)].filter((w) => !known.has(w)));
  if (need.size < 5 || cover(need, content(text)) < least) return false;
  const run = sharedRun(conclusion, text);
  return run.length >= 5 && !` ${syllables(ask).join(' ')} `.includes(` ${run.join(' ')} `);
};
/** Lời dẫn và các nhận định ĐÚNG: những điều học sinh đọc rồi tin được. Nhận định sai thì không nói giúp ai. */
const trusted = (q: QuestionItem) => { const wrong = new Set((q.subItems ?? []).filter((s) => !s.isCorrect).map((s) => s.label)); return visible(q).filter((v) => !v.part || !wrong.has(v.part as 'a')); };
const essayAsk = (q: QuestionItem) => [q.question, ...(q.essayParts ?? []).map((p) => p.question)].join('\n');
const essayAnswer = (q: QuestionItem) => [...(q.rubric ?? []).map((r) => r.detail), ...(q.essayParts ?? []).flatMap((p) => (p.answer ?? '').split(/\n+/))].filter(Boolean);

export interface Leak { from: string; part: string; to: string; toPart?: string; quote: string; listed?: boolean }
/** Câu `from` nói sẵn đáp án của câu `to`: một câu văn vừa chứa phần riêng của đáp án đúng, vừa nói về đúng điều đang hỏi. */
export function findLeaks(questions: QuestionItem[]): Leak[] {
  const leaks: Leak[] = [];
  const add = (from: QuestionItem, part: string, to: QuestionItem, quote: string, more: Partial<Leak> = {}) => leaks.push({ from: from.planId ?? '', part, to: to.planId ?? '', quote, ...more });
  for (const q of questions) {
    const rest = questions.filter((x) => x !== q);
    if (q.type === 'essay') {
      const ask = essayAsk(q), answer = essayAnswer(q);
      for (const other of rest) {
        const hit = trusted(other).find(({ text }) => answer.some((a) => tells(text, a, ask, 0.45)));
        // Tự luận bắt kể tên mà các tên đó nằm sẵn thành phương án của câu trắc nghiệm
        const names = (other.type === 'mcq_single' ? other.options ?? [] : []).filter((o) => content(o).size >= 2 && has(answer.join('\n'), o) && !has(ask, o));
        if (names.length >= 3) add(other, '', q, names.map((x) => x.replace(/[.;]+$/, '')).join('; '), { listed: true });
        else if (hit) add(other, hit.part, q, hit.text);
      }
      continue;
    }
    if (q.type === 'true_false_group') {
      for (const s of (q.subItems ?? []).filter((x) => x.isCorrect)) {
        const same = sentences(q.question).find((text) => tells(text, s.statement, '', 0.7));
        if (same) add(q, '', q, same, { toPart: s.label });
        for (const other of rest) { const hit = trusted(other).find(({ text }) => tells(text, s.statement, '', 0.7)); if (hit) add(other, hit.part, q, hit.text, { toPart: s.label }); }
      }
      continue;
    }
    if (q.type !== 'mcq_single' && q.type !== 'short_answer') continue;
    const options = q.options ?? [], right = q.type === 'mcq_single' ? options['ABCD'.indexOf(String(q.correctAnswer).trim().toUpperCase())] ?? '' : String(q.correctAnswer);
    const others = content(options.filter((o) => o !== right).join(' ')), stem = content(q.question);
    // Chỉ xét chữ làm nên đáp án: bỏ chữ có trong phương án khác và trong chính câu hỏi
    const key = new Set([...content(right)].filter((w) => !others.has(w) && !stem.has(w)));
    const elsewhere = pairs([...options.filter((o) => o !== right), q.question].join(' . ')), phrase = new Set([...pairs(right)].filter((x) => !elsewhere.has(x)));
    if (key.size < 2) continue;
    for (const other of rest) {
      const believed = trusted(other);
      // Nói về đúng điều đang hỏi: trùng nhiều chữ, hoặc có một cụm dài giống hệt mà không phải tên gọi chung cả đề đều nhắc
      const sameTopic = (text: string, part: string) => { const run = believed.some((v) => v.text === text && v.part === part) ? sharedRun(q.question, text) : []; return run.length >= 6 && !rest.some((x) => x !== other && has(visible(x).map((v) => v.text).join(' . '), run.join(' '))); };
      const hit = visible(other).find(({ text, part }) => { const have = content(text); return cover(key, have) >= 0.7 && cover(phrase, pairs(text)) >= 0.5 && (cover(stem, have) >= 0.35 || sameTopic(text, part)); });
      if (hit) add(other, hit.part, q, hit.text);
    }
  }
  return leaks;
}

/**
 * Câu đã viết có rời khỏi ý được giao không: chữ riêng của ý gần như vắng mặt, trong khi lại khớp hẳn với một ý khác.
 * Chữ nào nhiều ý cùng có ("sản xuất", "tự động") thì nhẹ cân. Câu vận dụng không nhắc lại chữ của ý thì không bị tính là lệch.
 */
export function strayed(idea: string, said: string, others: string[]): string | undefined {
  const all = [idea, ...others].map(content), have = content(said);
  const weight = (w: string) => Math.log((all.length + 1) / all.filter((x) => x.has(w)).length);
  const fit = (need: Set<string>) => { const list = [...need], sum = (x: string[]) => x.reduce((n, w) => n + weight(w), 0); return sum(list) ? sum(list.filter((w) => have.has(w))) / sum(list) : 0; };
  const mine = fit(all[0]), best = others.map((text, i) => ({ text, score: fit(all[i + 1]) })).sort((a, b) => b.score - a.score)[0];
  return all[0].size >= 4 && best && mine < 0.3 && best.score >= Math.max(0.4, mine + 0.15) ? best.text : undefined;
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
/** Câu đang hỏi "... nào ...": khái niệm được gán chữ xếp hạng nằm ở đáp án, không nằm trong câu. */
const asks = (s: string) => / (?:nào|gì) /.test(` ${syllables(s).join(' ')} `);
/** Bài dành chữ "cốt lõi" cho một khái niệm mà câu lại gán chữ đó cho khái niệm khác: học sinh học đúng bài sẽ trả lời khác đáp án. */
export function rankFaults(text: string, lesson: string, answer = ''): string[] {
  const clauses = lesson.split(/[\n.;:]+/);
  return RANKS.flatMap((word) => {
    const owners = clauses.filter((c) => has(c, word)).map((c) => { const at = c.search(/\slà\s/u); return at > 0 && !has(c.slice(0, at), word) ? c.slice(0, at).trim() : ''; });
    if (!owners.length || owners.some((o) => !o)) return [];       // bài không dùng chữ này, hoặc dùng theo cách mã không đọc chắc được
    return sentences(text).filter((s) => has(s, word) && !owners.some((o) => owns(s, o, word) || (asks(s) && (has(answer, o) || (content(answer).size > 1 && has(o, answer)))))).slice(0, 1)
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

/** Câu nói rõ nhiệt luyện trước, gia công tinh (mài) sau: đúng trình tự nghề, AI có báo ngược cũng bỏ qua. */
export function heatFirst(text: string): boolean {
  const fine = '(?:gia công tinh|mài|tiện tinh)';
  return new RegExp(`${HEAT}[^.;]{0,40}?trước(?: khi| rồi)?[^.;]{0,20}?${fine}|${HEAT}[^.;]{0,30}?${NEXT}[^.;]{0,30}?${fine}|${fine}[^.;]{0,40}?sau(?: khi)? ${HEAT}`, 'iu').test(text)
    && orderFault(text) === undefined;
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
