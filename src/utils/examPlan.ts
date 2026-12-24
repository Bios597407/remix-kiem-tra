/*
 * Ràng buộc đề với ma trận. Mỗi câu trong ma trận là một vị trí (NLC1, DS2, TLN1, TL3…);
 * đề chỉ hợp lệ khi mỗi vị trí có đúng một câu, đúng dạng, nội dung, mức độ và điểm.
 */
import type { CauItem, ChuDeItem, CognitiveLevel, NoiDungItem, QuestionItem, QuestionType, YccdItem } from '../types/exam';
import { applyEssayPlan, balanceRubric } from './essayAssessment';

export const LEVELS: CognitiveLevel[] = ['Biet', 'Hieu', 'VanDung'];
export const LEVEL_NAMES: Record<CognitiveLevel, string> = { Biet: 'Biết', Hieu: 'Hiểu', VanDung: 'Vận dụng' };
export const TYPES: QuestionType[] = ['NLC', 'DS', 'TLN', 'TL'];
export const TYPE_NAMES: Record<QuestionType, string> = { NLC: 'nhiều lựa chọn', DS: 'Đúng – Sai', TLN: 'trả lời ngắn', TL: 'tự luận' };
const PART = { NLC: 'part1', DS: 'part2', TLN: 'part3', TL: 'part4' } as const;
const QTYPE = { NLC: 'mcq_single', DS: 'true_false_group', TLN: 'short_answer', TL: 'essay' } as const;
const cents = (n: number) => Math.round((Number(n) || 0) * 100);

export interface ExamSlot { key: string; type: QuestionType; number: number; items: CauItem[]; score: number }

export const slotLabel = (slot: ExamSlot) => `Câu ${slot.number} phần ${TYPE_NAMES[slot.type]}`;

export function examSlots(cauList: CauItem[] = []): ExamSlot[] {
  const map = new Map<string, ExamSlot>();
  for (const c of cauList) {
    const number = c.cauSo || 1;
    const key = `${c.dang}${number}`;
    const slot = map.get(key) ?? { key, type: c.dang, number, items: [], score: 0 };
    slot.items.push(c);
    slot.score = (cents(slot.score) + cents(c.diem)) / 100;
    map.set(key, slot);
  }
  return [...map.values()]
    .map((s) => ({ ...s, items: [...s.items].sort((a, b) => (a.y ?? '').localeCompare(b.y ?? '')) }))
    .sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.number - b.number);
}

/**
 * YCCĐ của một nội dung ở một mức: các YCCĐ giáo viên xếp đúng mức đó. Có câu ở mức này mà không có
 * YCCĐ cùng mức thì lấy YCCĐ (mức gần nhất) mà các câu đó đang đo. Đặc tả và đề dùng chung hàm này.
 */
export function yccdItemsAt(nd: NoiDungItem | undefined, level: CognitiveLevel, questions: CauItem[]): YccdItem[] {
  if (!nd) return [];
  const own = nd.yccd.filter((y) => y.mucToiDa === level);
  if (own.length) return own;
  const used = nd.yccd.filter((y) => questions.some((q) => q.maYCCD?.includes(y.ma)));
  const nearest = Math.min(...used.map((y) => LEVELS.indexOf(y.mucToiDa)));
  return used.filter((y) => LEVELS.indexOf(y.mucToiDa) === nearest);
}

const findNoiDung = (chuDeList: ChuDeItem[], id: string) => chuDeList.flatMap((c) => c.noiDung).find((n) => n.id === id);

/** Các bài mà một câu hỏi tới; câu Đúng – Sai cuối của file mẫu ghép hai bài. */
const slotTopics = (chuDeList: ChuDeItem[], slot: ExamSlot) =>
  [...new Set(slot.items.map((c) => c.noiDungId))].map((id) => findNoiDung(chuDeList, id)?.ten).filter((x): x is string => !!x);

/** Bảng vị trí câu gửi cho AI: ghi rõ nội dung, mức, điểm và nguyên văn YCCĐ của từng câu/ý. */
export function planPrompt(slots: ExamSlot[], cauList: CauItem[], chuDeList: ChuDeItem[]): string {
  const describe = (c: CauItem) => {
    const nd = findNoiDung(chuDeList, c.noiDungId);
    const same = cauList.filter((x) => x.noiDungId === c.noiDungId && x.muc === c.muc);
    const yccd = yccdItemsAt(nd, c.muc, same).map((y) => y.noiDung.trim().replace(/[.;]$/, '')).join('; ');
    return `Nội dung "${nd?.ten ?? c.noiDungId}"; Mức ${LEVEL_NAMES[c.muc]}; YCCĐ: ${yccd || 'chưa có'}`;
  };
  return TYPES.filter((type) => slots.some((s) => s.type === type)).map((type) => {
    const list = slots.filter((s) => s.type === type);
    return `* Dạng ${TYPE_NAMES[type]} ("part": "${PART[type]}", "type": "${QTYPE[type]}") – ${list.length} câu:\n` + list.map((s) =>
      s.items.length > 1 || type === 'DS'
        ? `  - positionId "${s.key}" (${s.score} điểm), một bối cảnh chung${slotTopics(chuDeList, s).length > 1 ? ' (câu ghép hai bài: một tình huống nối được cả hai, ý nào đo đúng bài ghi ở ý đó)' : ''}:\n` + s.items.map((c, i) => `      ý ${c.y ?? 'abcd'[i]}: ${describe(c)}`).join('\n')
        : `  - positionId "${s.key}" (${s.score} điểm): ${describe(s.items[0])}`).join('\n');
  }).join('\n');
}

/** Gắn một câu vào vị trí ma trận: dạng, nội dung, mức, điểm lấy từ ma trận. Ném lỗi nếu câu chưa dùng được. */
export function bindToSlot(question: QuestionItem, slot: ExamSlot, chuDeList: ChuDeItem[]): QuestionItem {
  const fail = (why: string): never => { throw new Error(`${slotLabel(slot)}: ${why}`); };
  const main = [...slot.items].sort((a, b) => LEVELS.indexOf(b.muc) - LEVELS.indexOf(a.muc))[0];
  const q: QuestionItem = {
    ...question,
    planId: slot.key,
    part: PART[slot.type],
    type: QTYPE[slot.type],
    level: LEVEL_NAMES[main.muc],
    topic: slotTopics(chuDeList, slot).join('; ') || question.topic,
    score: slot.score,
  };
  if (!q.question?.trim() && !(slot.type === 'TL' && q.essayParts?.length)) fail('chưa có nội dung câu hỏi');
  if (slot.type === 'NLC') {
    const options = (q.options ?? []).map((o) => o.replace(/^\s*(?:[A-D][.:)]\s*)+/u, '').trim());
    if (options.length !== 4 || options.some((o) => !o) || new Set(options).size !== 4) fail('cần đủ 4 phương án khác nhau');
    const answer = /^\s*([A-D])(?![\p{L}\d])/iu.exec(String(q.correctAnswer))?.[1].toUpperCase();
    if (!answer) fail('chưa có đáp án A, B, C hoặc D');
    q.options = options;
    q.correctAnswer = answer!;
  }
  if (slot.type === 'DS') {
    const subs = q.subItems ?? [];
    if (subs.length !== slot.items.length || subs.some((s) => !s.statement?.trim())) fail(`cần đủ ${slot.items.length} ý`);
    q.subItems = subs.map((s, i) => ({ ...s, label: 'abcd'[i] as 'a', level: LEVEL_NAMES[slot.items[i].muc] }));
    q.correctAnswer = q.subItems.map((s) => `${s.label}: ${s.isCorrect ? 'Đ' : 'S'}`).join(', ');
  }
  if (slot.type === 'TLN' && !String(q.correctAnswer ?? '').trim()) fail('chưa có đáp án');
  if (slot.type === 'TL') {
    if (slot.items.some((c) => c.y)) applyEssayPlan([q], [slot.items]);
    else {
      if (!q.rubric?.length || q.rubric.some((r) => !r.detail?.trim())) fail('chưa có hướng dẫn chấm');
      if (q.rubric!.reduce((s, r) => s + cents(r.point), 0) !== cents(slot.score) || q.rubric!.some((r) => !(r.point > 0))) balanceRubric(q);
    }
  }
  return q;
}

/** So đề với ma trận. Trả về lời báo lệch, hoặc undefined nếu khớp hoàn toàn. */
export function examPlanError(questions: QuestionItem[], cauList: CauItem[], chuDeList: ChuDeItem[]): string | undefined {
  const problems: string[] = [];
  const slots = examSlots(cauList);
  for (const type of TYPES) {
    const need = slots.filter((s) => s.type === type).length;
    const have = questions.filter((q) => q.part === PART[type]).length;
    if (need !== have) problems.push(`phần ${TYPE_NAMES[type]} cần ${need} câu, đề có ${have}`);
  }
  if (!problems.length) {
    for (const slot of slots) {
      const found = questions.filter((q) => q.planId === slot.key);
      if (found.length !== 1) { problems.push(`${slotLabel(slot)} ${found.length ? 'bị trùng' : 'chưa có trong đề'}`); continue; }
      const q = found[0];
      if (q.part !== PART[slot.type]) problems.push(`${slotLabel(slot)} sai dạng`);
      const topics = slotTopics(chuDeList, slot);
      if (q.topic !== topics.join('; ') && q.topic !== topics[0]) problems.push(`${slotLabel(slot)} sai nội dung`);
      if (cents(q.score) !== cents(slot.score)) problems.push(`${slotLabel(slot)} sai điểm`);
      const levels = (slot.type === 'DS' ? (q.subItems ?? []).map((s) => s.level) : [q.level]).sort().join();
      const planned = slot.type === 'DS'
        ? slot.items.map((c) => LEVEL_NAMES[c.muc])
        : [LEVEL_NAMES[[...slot.items].sort((a, b) => LEVELS.indexOf(b.muc) - LEVELS.indexOf(a.muc))[0].muc]];
      if (levels !== planned.sort().join()) problems.push(`${slotLabel(slot)} sai mức độ`);
    }
  }
  if (!problems.length) return undefined;
  const more = problems.length > 4 ? `; và ${problems.length - 4} chỗ khác` : '';
  return `Đề chưa khớp ma trận: ${problems.slice(0, 4).join('; ')}${more}.`;
}
