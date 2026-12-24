import assert from 'node:assert/strict';
import { lessonsFromTopics, lessonsToText, readLessons } from '../utils/lessons';
import { buildManualAssessmentPlan } from '../utils/manualAssessmentPlan';

const luat = { nlcCount: 12, dsCount: 4, dsSubItems: 4, tlnCount: 0, tlCount: 3, tlUnit: 'cau', nlcPrice: 0.25, dsPricePerSub: 0.25, tlnPrice: 0.5, tlPrice: 1 } as any;
let n = 0;
const test = (name: string, fn: () => void) => { fn(); n++; console.log('✓', name); };

const text = {
  topicTitle: 'Bài 11. Quá trình\nBài 12. Dây chuyền',
  chapter: 'Chương III',
  learningOutcomes: '[Bài 11. Quá trình]\nBiết:\n- Nêu được các bước (I.1).\nVận dụng:\n- Lập quy trình.\n\n[Bài 12. Dây chuyền]\n- (Hiểu) Phân biệt dây chuyền cứng và mềm.',
};
test('Đọc được cả hai cách ghi mức, giữ nguyên vị trí câu', () => {
  assert.deepEqual(readLessons(text).lessons, [
    { ten: 'Bài 11. Quá trình', chuong: 'Chương III', yccd: { Biet: ['Nêu được các bước (I.1).'], Hieu: [], VanDung: ['Lập quy trình.'] } },
    { ten: 'Bài 12. Dây chuyền', chuong: 'Chương III', yccd: { Biet: [], Hieu: ['Phân biệt dây chuyền cứng và mềm.'], VanDung: [] } },
  ]);
});
test('Ghi ra rồi đọc lại không mất gì, ma trận dựng ra như cũ', () => {
  const plain = { ...text, learningOutcomes: text.learningOutcomes.replace(' (I.1)', '') };
  const again = lessonsToText(readLessons(plain).lessons);
  assert.deepEqual(readLessons(again).lessons, readLessons(plain).lessons);
  assert.deepEqual(buildManualAssessmentPlan(again, luat), buildManualAssessmentPlan(plain, luat));
});
test('Yêu cầu nằm dưới tên bài không có trong danh sách thì báo, không nuốt mất', () => {
  assert.match(readLessons({ ...text, learningOutcomes: '[Bài 99]\nBiết:\n- Abc' }).problem!, /Bài 99/);
});
test('Một bài thì không cần ghi tên bài', () => {
  assert.equal(readLessons({ topicTitle: 'Bài 5', learningOutcomes: 'Biết:\n- Abc' }).lessons[0].yccd.Biet[0], 'Abc');
});
test('Chưa nhập gì thì danh sách rỗng', () => assert.deepEqual(readLessons({}).lessons, []));
test('Lấy từ ma trận đã có', () => {
  const { topics } = buildManualAssessmentPlan({ ...text, learningOutcomes: text.learningOutcomes.replace(' (I.1)', '') }, luat);
  assert.equal(lessonsFromTopics(topics)[1].yccd.Hieu[0], 'Phân biệt dây chuyền cứng và mềm.');
});
console.log(`${n} bài thử đạt`);
