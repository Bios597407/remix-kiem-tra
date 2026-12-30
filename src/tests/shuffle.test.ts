/* Trộn mã: đáp án từng mã phải cân bằng, không theo quy luật, mỗi mã một dãy khác nhau, và phương án đúng không bao giờ bị lạc. */
import assert from 'node:assert/strict';
import { generateShuffledCodes } from '../utils/examShuffler';
import type { QuestionItem } from '../types/exam';

const mcq = (i: number, key: string, extra: Partial<QuestionItem> = {}): QuestionItem => ({
  id: `q${i}`, planId: `NLC${i}`, part: 'part1', type: 'mcq_single', question: `Câu số ${i}?`, correctAnswer: key,
  options: ['ABCD'.indexOf(key), 0, 1, 2].map(() => '').map((_, k) => ('ABCD'[k] === key ? `đúng ${i}` : `sai ${i}.${k}`)), explanation: `Phương án ${key} đúng vì lí do ${i}.`, ...extra,
} as QuestionItem);
const keyOf = (qs: QuestionItem[]) => qs.map((q) => String(q.correctAnswer)).join('');
const spread = (key: string) => { const n = [...'ABCD'].map((l) => key.split(l).length - 1); return Math.max(...n) - Math.min(...n); };
const cyclic = (key: string) => key.length >= 8 && [...key].every((c, i) => i < 4 || c === key[i - 4]);
const random = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const right = (qs: QuestionItem[]) => qs.every((q) => q.options!['ABCD'.indexOf(String(q.correctAnswer))].startsWith('đúng') && q.options!.filter((o) => o.startsWith('đúng')).length === 1);

const trials = (options: Parameters<typeof generateShuffledCodes>[1], check: (codes: ReturnType<typeof generateShuffledCodes>, base: QuestionItem[], n: number) => void) => {
  const next = random(7);
  for (let t = 0; t < 500; t++) { const n = 4 + (t % 21), base = Array.from({ length: n }, (_, i) => mcq(i + 1, 'ABCD'[Math.floor(next() * 4)])); check(generateShuffledCodes(base, options), base, n); }
};
const tests: Record<string, () => void> = {
  'mặc định: mã trộn nào cũng cân bằng, không lặp vòng ABCD, không quá 3 câu liền cùng đáp án'() {
    trials({ variantCount: 4 }, (codes, _, n) => codes.slice(1).forEach((c) => {
      const key = keyOf(c.questions);
      assert.ok(spread(key) <= 1, `${n} câu: ${key}`); assert.ok(!cyclic(key), key); assert.doesNotMatch(key, /(.)\1\1\1/, key); assert.ok(right(c.questions));
    }));
  },
  'các mã trong một đề có dãy đáp án khác nhau'() {
    trials({ variantCount: 8, balancePart1Answers: true }, (codes, _, n) => { if (n >= 8) assert.equal(new Set(codes.map((c) => keyOf(c.questions))).size, 8, codes.map((c) => keyOf(c.questions)).join(' ')); });
  },
  'mặc định giữ nguyên mã gốc'() { trials({ variantCount: 2 }, (codes, base) => assert.deepEqual(codes[0].questions, base)); },
  'bật cân bằng: mã gốc lệch thì được chỉnh, mã gốc đã cân thì giữ nguyên'() {
    trials({ variantCount: 2, balancePart1Answers: true }, (codes, base) => {
      const key = keyOf(codes[0].questions); assert.ok(spread(key) <= 1, key); assert.ok(right(codes[0].questions));
      if (spread(keyOf(base)) <= 1) assert.deepEqual(codes[0].questions, base);
    });
  },
  'câu có phương án "tất cả" không bị đảo, các câu khác bù cho cân'() {
    const base = [...Array.from({ length: 3 }, (_, i) => mcq(i + 1, 'D', { options: ['x', 'y', 'z', 'đúng: tất cả đều được'] })), ...Array.from({ length: 9 }, (_, i) => mcq(i + 4, 'A'))];
    for (const c of generateShuffledCodes(base, { variantCount: 6 }).slice(1)) {
      assert.ok(spread(keyOf(c.questions)) <= 1); assert.ok(c.questions.filter((q) => q.options![3].includes('tất cả')).length === 3);
    }
  },
  'bảng đáp án nhanh khớp câu, và trộn lại lần nữa ra đúng như cũ'() {
    const base = [...'ABCDDCBAACBD'].map((k, i) => mcq(i + 1, k)), a = generateShuffledCodes(base, { variantCount: 4 }), b = generateShuffledCodes(base, { variantCount: 4 });
    assert.deepEqual(a, b);
    a.forEach((c) => assert.deepEqual(c.quickAnswers.map((x) => x.answer), c.questions.map((q) => q.correctAnswer)));
  },
  'lời giải có nhắc chữ cái phương án thì đổi theo'() {
    const base = [...'ABCDDCBAACBD'].map((k, i) => mcq(i + 1, k));
    generateShuffledCodes(base, { variantCount: 4 }).forEach((c) => c.questions.forEach((q) => assert.match(q.explanation, new RegExp(`Phương án ${q.correctAnswer} đúng`))));
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) { try { run(); console.log('ĐẠT ', name); } catch (e: any) { bad++; console.log('HỎNG', name, '\n    ', e.message.slice(0, 300)); } }
if (bad) process.exit(1);
