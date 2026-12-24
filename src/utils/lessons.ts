/* Danh sách bài và yêu cầu cần đạt: đổi qua lại giữa chữ trong ô nhập (nguồn để dựng ma trận) và dạng từng bài để sửa. */
import { inferMucToiDaFromVerb } from '../services/lessonAnalyzer';
import type { ChuDeItem, CognitiveLevel } from '../types/exam';
import { LEVELS, LEVEL_NAMES } from './examPlan';

export interface Lesson { ten: string; chuong: string; yccd: Record<CognitiveLevel, string[]> }
export interface LessonText { topicTitle?: string; chapter?: string; learningOutcomes?: string }

const lines = (text?: string) => (text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const same = (a: string, b: string) => a.normalize('NFC').toLocaleLowerCase('vi-VN') === b.normalize('NFC').toLocaleLowerCase('vi-VN');
const levelOf = (word: string): CognitiveLevel => (/biết/i.test(word) ? 'Biet' : /hiểu/i.test(word) ? 'Hieu' : 'VanDung');
const WORDS = '(Biết|Nhận biết|Hiểu|Thông hiểu|Vận dụng)';
export const emptyLesson = (chuong = ''): Lesson => ({ ten: '', chuong, yccd: { Biet: [], Hieu: [], VanDung: [] } });

export function readLessons(text: LessonText): { lessons: Lesson[]; problem?: string } {
  const chapters = lines(text.chapter);
  const lessons = lines(text.topicTitle).map((ten, i) => ({ ...emptyLesson(chapters[i] ?? chapters[0] ?? ''), ten }));
  let current: Lesson | undefined = lessons.length === 1 ? lessons[0] : undefined;
  let level: CognitiveLevel | undefined;
  let problem: string | undefined;
  for (const raw of lines(text.learningOutcomes)) {
    const header = /^\[(.+)\]$/.exec(raw)?.[1].trim();
    if (header) {
      current = lessons.find((l) => same(l.ten, header));
      level = undefined;
      if (!current) problem ??= `Có yêu cầu cần đạt ghi cho “${header}” nhưng danh sách bài không có bài này.`;
      continue;
    }
    const content = raw.replace(/^[-–•]\s*/, '');
    const heading = new RegExp(`^${WORDS}:$`, 'i').exec(content);
    if (heading) { level = levelOf(heading[1]); continue; }
    const prefix = new RegExp(`^\\(${WORDS}\\)\\s*`, 'i').exec(content);
    const body = prefix ? content.slice(prefix[0].length).trim() : content;
    if (!body) continue;
    if (!current) { problem ??= 'Có yêu cầu cần đạt chưa ghi thuộc bài nào.'; continue; }
    current.yccd[prefix ? levelOf(prefix[1]) : level ?? inferMucToiDaFromVerb('', body)].push(body);
  }
  return { lessons, problem };
}

export const lessonsFromTopics = (topics: ChuDeItem[]): Lesson[] => topics.flatMap((topic) => topic.noiDung.map((unit) => {
  const lesson = { ...emptyLesson(topic.ten), ten: unit.ten };
  unit.yccd.forEach((y) => lesson.yccd[y.mucToiDa].push(y.noiDung.replace(/\[\?\]\s*/g, '').trim()));
  return lesson;
}));

/** Yêu cầu do app tự điền cho đủ ba mức khi tài liệu không có: giáo viên phải thay bằng yêu cầu thật. */
export const isFiller = (text: string) => /^(Nhận biết và nêu được các khái niệm, kiến thức cơ bản của|Hiểu và giải thích được bản chất, ý nghĩa kiến thức của|Vận dụng kiến thức của .+ để giải quyết bài tập và tình huống)/.test(text);

export const lessonsToText = (lessons: Lesson[]): Required<LessonText> => ({
  topicTitle: lessons.map((l) => l.ten).join('\n'),
  chapter: lessons.map((l) => l.chuong || 'Phạm vi kiểm tra').join('\n'),
  learningOutcomes: lessons.map((l) => [`[${l.ten}]`, ...LEVELS.filter((v) => l.yccd[v].length)
    .flatMap((v) => [`${LEVEL_NAMES[v]}:`, ...l.yccd[v].map((y) => `- ${y}`)])].join('\n')).join('\n\n'),
});
