/* Xưởng bản vẽ: số ghi trên hình đúng với nét vẽ, câu nào cũng một đáp án đúng, mỗi mã đề một bộ số. */
import assert from 'node:assert/strict';
import { KINDS, asksFor, newSpec, paramError, paramsFor, pickStatements, writeQuestion } from '../utils/drawings';

const tests: Record<string, () => void> = {
  'kích thước ghi trên hình bằng đúng độ dài nét vẽ, không nét nào ra ngoài tờ'() {
    for (const k of KINDS) for (let s = 1; s <= 30; s++) {
      const sheet = k.draw(newSpec(k.id, [k.asks[0].id], s).params);
      sheet.dims.forEach((d) => assert.ok(Math.abs(Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) / sheet.scale - Number(d.label.replace('Ø', '').replace(',', '.'))) < 1e-6, `${k.id} ${d.label}`));
      sheet.marks.forEach((m) => (m.t === 'line' ? [[m.x1, m.y1], [m.x2, m.y2]] : [[m.x, m.y]]).forEach(([x, y]) => assert.ok(x >= 0 && y >= 0 && x <= sheet.width && y <= sheet.height, k.id)));
      assert.ok(sheet.width <= 125 && sheet.height <= 100, `${k.id} quá khổ: ${sheet.width} × ${sheet.height}`);
    }
  },
  'mọi câu hỏi: bốn phương án khác nhau, đáp án nằm trong phương án'() {
    for (const k of KINDS) for (const a of k.asks) for (let s = 1; s <= 30; s++) {
      const { written } = writeQuestion(newSpec(k.id, [a.id], s), 'NLC', s % 4);
      assert.equal(new Set(written.options).size, 4, `${k.id}/${a.id}`);
      assert.match(written.correctAnswer, /^[ABCD]$/);
    }
  },
  'bốn mã đề có bốn bộ số khác nhau, làm lại ra y như cũ'() {
    for (const k of KINDS) for (const a of k.asks) {
      const spec = newSpec(k.id, [a.id], 7), all = [0, 1, 2, 3].map((i) => JSON.stringify(paramsFor(spec, i)));
      assert.equal(new Set(all).size, 4, `${k.id}/${a.id}`);
      assert.deepEqual([0, 1, 2, 3].map((i) => JSON.stringify(paramsFor(spec, i))), all);
      assert.deepEqual(paramsFor(spec, 0), spec.params);
    }
  },
  'mức nào của câu Đúng – Sai trong ma trận mẫu cũng đủ ý, không cả câu một phía'() {
    for (const k of KINDS) for (const lv of [['Biet', 'Biet', 'Hieu', 'Hieu'], ['Biet', 'Hieu', 'VanDung', 'VanDung']] as const) {
      const ids = pickStatements(k, [...lv], 5)!;
      assert.equal(new Set(ids).size, 4);
      for (let i = 0; i < 4; i++) assert.equal(new Set(writeQuestion(newSpec(k.id, ids, 5), 'DS', i).written.subItems!.map((x) => x.isCorrect)).size, 2);
    }
  },
  'dạng trả lời ngắn chỉ hỏi được ra một con số'() {
    for (const k of KINDS) for (const m of ['Biet', 'Hieu', 'VanDung'] as const) for (const a of asksFor(k, m, 'TLN'))
      assert.match(writeQuestion(newSpec(k.id, [a.id], 3), 'TLN').written.correctAnswer, /^\d[\d ]*(,\d+)?$/);
  },
  'bộ số sai thì báo rõ, không vẽ hình vô lí'() {
    const [truc] = KINDS, p = newSpec('truc', ['dai'], 1).params;
    assert.match(paramError(truc, { ...p, d2: p.d1 })!, /Đoạn giữa/);
    assert.match(paramError(truc, { ...p, L: NaN })!, /lớn hơn 0/);
    assert.match(paramError(truc, { ...p, L: 9000 })!, /nên trong khoảng/);
  },
};
for (const [name, run] of Object.entries(tests)) { run(); console.log('✓', name); }
console.log(`${Object.keys(tests).length} bài thử đạt`);
