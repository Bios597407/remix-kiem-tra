/* Yêu cầu cần đạt chỉ lấy từ tài liệu: app không được tự chế, thiếu mức nào phải báo mức đó. */
import assert from 'node:assert/strict';
import { topicsFromAi } from '../services/lessonAnalyzer';
import { isFiller, lessonGaps, readLessons } from '../utils/lessons';

const tests: Record<string, () => void> = {
  'thiếu mức nào thì để trống mức đó, không tự điền'() {
    const [cd] = topicsFromAi({ chuDe: [{ ten: 'Chương III', noiDung: [{ ten: 'Bài 12', yccd: [
      { muc: 'Biết', noiDung: 'Nêu được khái niệm dây chuyền sản xuất tự động' },
      { muc: 'Hiểu', noiDung: 'Phân biệt được dây chuyền cứng và dây chuyền mềm' },
    ] }] }] });
    assert.deepEqual(cd.noiDung[0].yccd.map((y) => [y.mucToiDa, y.noiDung]), [
      ['Biet', 'Nêu được khái niệm dây chuyền sản xuất tự động'],
      ['Hieu', 'Phân biệt được dây chuyền cứng và dây chuyền mềm'],
    ]);
  },
  'AI không đọc được bài nào thì trả danh sách rỗng, không dựng bài theo tên tệp'() {
    assert.deepEqual(topicsFromAi(null), []);
    assert.deepEqual(topicsFromAi({ chuDe: [] }), []);
    assert.deepEqual(topicsFromAi({ chuDe: [{ ten: 'Chương', noiDung: [] }] }), []);
  },
  'yêu cầu rỗng và câu chung chung bị bỏ'() {
    const [cd] = topicsFromAi({ chuDe: [{ ten: 'C', noiDung: [{ ten: 'Bài 5', yccd: [
      { noiDung: '' }, { noiDung: 'Nhận biết và nêu được các khái niệm, kiến thức cơ bản của Bài 5' }, { noiDung: 'Kể tên được các vật liệu cơ khí' },
    ] }] }] });
    assert.deepEqual(cd.noiDung[0].yccd.map((y) => y.noiDung), ['Kể tên được các vật liệu cơ khí']);
  },
  'mã yêu cầu không trùng nhau dù AI ghi trùng'() {
    const nd = (ten: string) => ({ id: 'ND1', ten, yccd: [{ ma: 'ND1.1', noiDung: 'Nêu được a' }, { ma: 'ND1.1', noiDung: 'Nêu được b' }] });
    const units = topicsFromAi({ chuDe: [{ id: 'CD1', ten: 'A', noiDung: [nd('Bài 1')] }, { id: 'CD1', ten: 'B', noiDung: [nd('Bài 2')] }] });
    const all = units.flatMap((c) => c.noiDung);
    assert.equal(new Set(all.map((n) => n.id)).size, 2);
    assert.equal(new Set(all.flatMap((n) => n.yccd.map((y) => y.ma))).size, 4);
  },
  'báo đúng bài và mức còn thiếu'() {
    const text = { topicTitle: 'Bài 11\nBài 12\nBài 13', learningOutcomes: '[Bài 11]\nBiết:\n- Nêu a\nHiểu:\n- Giải thích b\nVận dụng:\n- Lập c\n\n[Bài 12]\n- (Hiểu) Phân biệt d' };
    assert.deepEqual(lessonGaps(text), [
      { ten: 'Bài 12', missing: ['Biết', 'Vận dụng'], fillers: 0 },
      { ten: 'Bài 13', missing: ['Biết', 'Hiểu', 'Vận dụng'], fillers: 0 },
    ]);
  },
  'câu tự chế còn sót trong bài làm cũ bị chỉ ra'() {
    const text = { topicTitle: 'Bài 5', learningOutcomes: 'Biết:\n- Nêu a\nHiểu:\n- Hiểu và giải thích được bản chất, ý nghĩa kiến thức của Bài 5\nVận dụng:\n- Lập b' };
    assert.deepEqual(lessonGaps(text), [{ ten: 'Bài 5', missing: ['Hiểu'], fillers: 1 }]);
    assert.ok(isFiller('Nêu được các nội dung kiến thức trọng tâm của bài X'));
    assert.ok(!isFiller('Vận dụng kiến thức đã học để lập quy trình gia công chi tiết'));
  },
  'chưa nhập gì thì không báo'() { assert.deepEqual(lessonGaps({}), []); assert.deepEqual(readLessons({}).lessons, []); },
};
for (const [name, run] of Object.entries(tests)) { run(); console.log('✓', name); }
console.log(`${Object.keys(tests).length} bài thử đạt`);
