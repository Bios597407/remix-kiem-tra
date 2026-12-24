import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { BankItem, ExamHistoryItem, GradeTabState, QuestionItem } from '../types/exam';
import { SAMPLE_QUESTIONS_CV7991 } from '../data/sampleExamCv7991';
import { bankStore, historyStore } from './libraryStore';

type Tabs = Record<string, GradeTabState>;
const SAMPLE_IDS = new Set(SAMPLE_QUESTIONS_CV7991.map((q) => q.id));
export const newHistoryId = (grade: string) => `de_${Date.now()}_${grade}`;
export const levelOfGrade = (grade: string) => (Number(grade) >= 10 ? 'THPT' : 'THCS') as 'THPT' | 'THCS';
export const isGrade = (value: unknown): value is string => /^([6-9]|1[0-2])$/.test(String(value ?? ''));

const bySaved = (list: ExamHistoryItem[]) => [...list].sort((a, b) => b.timestamp - a.timestamp);
const upsert = <T extends { id: string }>(list: T[], ...items: T[]) => {
  const map = new Map(list.map((x) => [x.id, x]));
  items.forEach((x) => map.set(x.id, x));
  return [...map.values()];
};

function toHistoryItem(id: string, grade: string, tab: GradeTabState, timestamp: number): ExamHistoryItem {
  return {
    id, timestamp, grade, tab,
    dateStr: new Date(timestamp).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }),
    examTitle: tab.examTitle,
    subject: tab.subject,
    gradeLevel: levelOfGrade(grade),
    totalQuestions: tab.generatedQuestions.length,
    totalScore: Math.round(tab.generatedQuestions.reduce((s, q) => s + q.score, 0) * 100) / 100,
    topicTitle: tab.chuDeList.flatMap((c) => c.noiDung.map((n) => n.ten)).join('; '),
  };
}

/** Lịch sử đề (tự cất mỗi đề được tạo, cập nhật khi sửa đề đó) và ngân hàng câu hỏi. */
export function useLibrary(tabs: Tabs, setTabs: Dispatch<SetStateAction<Tabs>>, onError: (message: string) => void) {
  const [history, setHistory] = useState<ExamHistoryItem[]>([]);
  const [bank, setBank] = useState<BankItem[]>([]);
  const known = useRef(history);
  known.current = history;
  const saved = useRef(new Map<string, unknown[]>());
  const guard = (work: Promise<void>, what: string) => work.catch((error) => {
    console.error(what, error);
    onError(`${what}: trình duyệt không cho ghi hoặc đã hết chỗ.`);
    throw error;
  });

  useEffect(() => {
    historyStore.all().then((all) => setHistory((now) => bySaved(upsert(all, ...now)))).catch((e) => console.warn('Không đọc được Lịch sử:', e));
    bankStore.all().then((all) => setBank((now) => upsert(all, ...now))).catch((e) => console.warn('Không đọc được Ngân hàng:', e));
  }, []);

  useEffect(() => {
    const exams = Object.entries(tabs).filter(([, tab]) => tab.generatedQuestions.length);
    // Đề có từ trước khi app biết cất lịch sử; đề mẫu của app thì không cất
    const nameless = exams.filter(([, tab]) => tab.historyId === undefined && !tab.generatedQuestions.every((q) => SAMPLE_IDS.has(q.id)));
    if (nameless.length) {
      setTabs((prev) => ({ ...prev, ...Object.fromEntries(nameless.filter(([g]) => prev[g]).map(([g]) => [g, { ...prev[g], historyId: newHistoryId(g) }])) }));
      return;
    }
    const mark = (tab: GradeTabState) => [tab.generatedQuestions, tab.shuffledCodes, tab.reviews, tab.examTitle];
    const changed = exams.filter(([, tab]) => tab.historyId && !mark(tab).every((x, i) => x === saved.current.get(tab.historyId!)?.[i]));
    if (!changed.length) return;
    const timer = setTimeout(() => {
      const items = changed.map(([grade, tab]) => {
        saved.current.set(tab.historyId!, mark(tab));
        const when = known.current.find((x) => x.id === tab.historyId)?.timestamp ?? (Number(tab.historyId!.split('_')[1]) || Date.now());
        return toHistoryItem(tab.historyId!, grade, tab, when);
      });
      guard(historyStore.put(...items), 'Chưa cất được đề vào Lịch sử').then(() => setHistory((list) => bySaved(upsert(list, ...items))), () => undefined);
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs]);

  /** Đề đang mở mà bị xóa khỏi Lịch sử thì thôi cất (null), không tự hiện lại. */
  const forget = (gone: (id: string) => boolean) => setTabs((prev) => Object.fromEntries(Object.entries(prev)
    .map(([g, tab]) => [g, tab.historyId && gone(tab.historyId) ? { ...tab, historyId: null } : tab])));

  return {
    history,
    bank,
    removeHistory: (id: string) => {
      forget((x) => x === id);
      guard(historyStore.remove(id), 'Chưa xóa được').then(() => setHistory((list) => list.filter((x) => x.id !== id)), () => undefined);
    },
    clearHistory: () => {
      forget(() => true);
      guard(historyStore.clear(), 'Chưa xóa được').then(() => setHistory([]), () => undefined);
    },
    /** Trả về số đề nạp được từ tệp sao lưu. */
    importHistory: async (raw: unknown): Promise<number> => {
      const items = (Array.isArray(raw) ? raw : []).filter((x): x is ExamHistoryItem => typeof x?.id === 'string' && isGrade(x.grade)
        && Array.isArray(x.tab?.generatedQuestions) && x.tab.generatedQuestions.length > 0
        && Array.isArray(x.tab.cauList) && Array.isArray(x.tab.chuDeList) && !!x.tab.luat && typeof x.tab.subject === 'string')
        .map((x) => toHistoryItem(x.id, x.grade, { ...x.tab, grade: x.grade, historyId: x.id }, Number(x.timestamp) || Date.now()));
      if (!items.length) return 0;
      await guard(historyStore.put(...items), 'Chưa nạp được sao lưu');
      setHistory((list) => bySaved(upsert(list, ...items)));
      return items.length;
    },
    saveToBank: async (question: QuestionItem, subject: string, grade: string, id = `cau_${crypto.randomUUID()}`) => {
      const { planId: _, ...rest } = question;
      const item: BankItem = { id, savedAt: Date.now(), subject, grade, question: rest };
      await guard(bankStore.put(item), 'Chưa lưu được câu vào Ngân hàng');
      setBank((list) => upsert(list, item));
    },
    /** Trả về số câu nạp được từ tệp sao lưu; câu trùng mã thì thay bằng câu trong tệp, không nhân đôi. */
    importBank: async (raw: unknown): Promise<number> => {
      const list = Array.isArray(raw) ? raw : Array.isArray((raw as { bank?: unknown })?.bank) ? (raw as { bank: unknown[] }).bank : [];
      const items = (list as Partial<BankItem>[]).filter((x): x is BankItem => typeof x?.id === 'string' && !!x.question && typeof x.question.question === 'string'
        && ['mcq_single', 'true_false_group', 'short_answer', 'essay'].includes(x.question.type) && Number.isFinite(x.question.score)
        && (x.question.type !== 'mcq_single' || Array.isArray(x.question.options)) && (x.question.type !== 'true_false_group' || Array.isArray(x.question.subItems)))
        .map((x) => ({ id: x.id, savedAt: Number(x.savedAt) || Date.now(), subject: String(x.subject ?? ''), grade: String(x.grade ?? ''), question: x.question }));
      if (!items.length) return 0;
      await guard(bankStore.put(...items), 'Chưa nạp được sao lưu');
      setBank((now) => upsert(now, ...items));
      return items.length;
    },
    removeFromBank: (id: string) => {
      guard(bankStore.remove(id), 'Chưa xóa được').then(() => setBank((list) => list.filter((x) => x.id !== id)), () => undefined);
    },
  };
}
