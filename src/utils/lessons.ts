/* Đọc ô nhập tên bài và yêu cầu cần đạt thành từng bài, từng mức; chỉ ra mức nào còn thiếu. */
import { inferMucToiDaFromVerb } from '../services/lessonAnalyzer';
import type { CognitiveLevel } from '../types/exam';
import { LEVELS, LEVEL_NAMES } from './examPlan';

export interface Lesson { ten: string; yccd: Record<CognitiveLevel, string[]> }
export interface LessonText { topicTitle?: string; learningOutcomes?: string }

const lines = (text?: string) => (text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const fold = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi-VN');
const levelOf = (word: string): CognitiveLevel => (/biết/i.test(word) ? 'Biet' : /hiểu/i.test(word) ? 'Hieu' : 'VanDung');
const WORDS = '(Biết|Nhận biết|Hiểu|Thông hiểu|Vận dụng)';

export function readLessons(text: LessonText): { lessons: Lesson[] } {
  const lessons = lines(text.topicTitle).map((ten): Lesson => ({ ten, yccd: { Biet: [], Hieu: [], VanDung: [] } }));
  let current: Lesson | undefined = lessons.length === 1 ? lessons[0] : undefined;
  let level: CognitiveLevel | undefined;
  for (const raw of lines(text.learningOutcomes)) {
    const header = /^\[(.+)\]$/.exec(raw)?.[1].trim();
    if (header) {
      current = lessons.find((l) => fold(l.ten) === fold(header));
      level = undefined;
      continue;
    }
    const content = raw.replace(/^[-–•]\s*/, '');
    const heading = new RegExp(`^${WORDS}:$`, 'i').exec(content);
    if (heading) { level = levelOf(heading[1]); continue; }
    const prefix = new RegExp(`^\\(${WORDS}\\)\\s*`, 'i').exec(content);
    const body = prefix ? content.slice(prefix[0].length).trim() : content;
    if (body && current) current.yccd[prefix ? levelOf(prefix[1]) : level ?? inferMucToiDaFromVerb('', body)].push(body);
  }
  return { lessons };
}

/** Câu chung chung mà bản app trước đây tự điền cho đủ ba mức, không có trong tài liệu nào. */
export const isFiller = (text: string) =>
  /^(Nhận biết và nêu được các (khái niệm, kiến thức cơ bản|nội dung kiến thức trọng tâm) của|Nêu được các nội dung kiến thức trọng tâm của bài|Hiểu và giải thích được bản chất(, ý nghĩa)? kiến thức|Vận dụng kiến thức (của|bài) .+ (để|vào) giải quyết bài tập và|Nội dung YCCĐ$)/u.test(text.trim());

/** Bài nào thiếu mức nào. Câu tự chế không được tính là yêu cầu cần đạt. */
export function lessonGaps(text: LessonText): Array<{ ten: string; missing: string[]; fillers: number }> {
  if (!lines(text.learningOutcomes).length) return [];
  return readLessons(text).lessons.map((l) => ({
    ten: l.ten,
    missing: LEVELS.filter((v) => !l.yccd[v].some((y) => !isFiller(y))).map((v) => LEVEL_NAMES[v]),
    fillers: LEVELS.reduce((n, v) => n + l.yccd[v].filter(isFiller).length, 0),
  })).filter((l) => l.missing.length || l.fillers);
}
