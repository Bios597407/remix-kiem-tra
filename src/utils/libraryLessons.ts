/* Bài chọn trong Thư viện GDPT 2018 thành nội dung một khối lớp: ma trận và ba ô nhập khớp nhau. */
import type { CurriculumTopic } from '../data/curriculumStandards';
import type { ChuDeItem, GradeTabState } from '../types/exam';

const LEVEL_OF = [['know', 'Biet', 'Biết'], ['understand', 'Hieu', 'Hiểu'], ['apply', 'VanDung', 'Vận dụng']] as const;

export function lessonsFromLibrary(topics: CurriculumTopic[], previous: Pick<GradeTabState, 'chuDeList' | 'topicTitle' | 'chapter' | 'learningOutcomes'>) {
  const known = new Set(previous.chuDeList.flatMap((c) => c.noiDung.map((n) => n.ten)));
  const fresh = topics.filter((t) => !known.has(t.topicTitle));
  const stamp = Date.now();
  const added: ChuDeItem[] = fresh.map((t, i) => ({
    id: `CD_${stamp}_${i}`,
    ten: t.chapter || `Chủ đề ${i + 1}`,
    noiDung: [{
      id: `ND_${stamp}_${i}`, ten: t.topicTitle, trongSo: 1,
      yccd: LEVEL_OF.flatMap(([key, muc]) => t.outcomes[key].map((noiDung) => ({ noiDung, mucToiDa: muc }))).map((y, k) => ({ ma: `ND_${stamp}_${i}.${k + 1}`, ...y })),
    }],
  }));
  const join = (before: string | undefined, lines: string[], gap = '\n') => [before?.trim(), ...lines].filter(Boolean).join(gap);
  const chapter = join(previous.chapter, fresh.map((t) => t.chapter || 'Chương I'));
  return {
    count: fresh.length,
    fields: {
      chuDeList: [...previous.chuDeList, ...added],
      topicTitle: join(previous.topicTitle, fresh.map((t) => t.topicTitle)),
      chapter, knowledgeScope: chapter,
      learningOutcomes: join(previous.learningOutcomes, fresh.map((t) =>
        [`[${t.topicTitle}]`, ...LEVEL_OF.flatMap(([key, , name]) => t.outcomes[key].map((y) => `- (${name}) ${y}`))].join('\n')), '\n\n'),
    },
  };
}
