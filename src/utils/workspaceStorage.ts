import { ExamHistoryItem, GradeLevel, GradeTabState } from '../types/exam';
import { migrateLegacyScanDoc } from './sourceMatcher';

/**
 * Lưu/nạp trạng thái làm việc vào localStorage.
 * - Khóa có phiên bản; dữ liệu hỏng hoặc khác phiên bản bị bỏ qua (không làm hỏng app).
 * - KHÔNG chứa khóa API (khóa Gemini lưu riêng ở exam_ai_gemini_key_v2).
 */
export const WORKSPACE_KEY = 'exam_ai_workspace_v1';
export const HISTORY_KEY = 'exam_ai_history_v1';
export const HISTORY_LIMIT = 10;
const VERSION = 1;

export type WorkspaceTab = 'exam' | 'answers' | 'rubric' | 'matrix' | 'spec' | 'study_guide' | 'comparison';
const WORKSPACE_TABS: WorkspaceTab[] = ['exam', 'answers', 'rubric', 'matrix', 'spec', 'study_guide', 'comparison'];
const GRADE_LEVELS: GradeLevel[] = ['THPT', 'THCS', 'primary', 'secondary', 'high'];

export interface SavedWorkspace {
  version: typeof VERSION;
  savedAt: number;
  gradeLevel: GradeLevel;
  activeGrade: string;
  activeTabs: string[];
  workspaceTab: WorkspaceTab;
  tabStates: Record<string, GradeTabState>;
}

/**
 * Ảnh học liệu (dataURL) lặp lại ở đề gốc và mọi mã đề → lưu một bản trong bảng `assets`,
 * chỗ dùng thay bằng dấu tham chiếu (giảm dung lượng localStorage).
 */
const ASSET_MARK = '\u0001asset:';
export function packAssets<T>(value: T): { body: T; assets: string[] } {
  const assets: string[] = [];
  const index = new Map<string, number>();
  const body = JSON.parse(JSON.stringify(value, (_k, v) => {
    if (typeof v === 'string' && v.startsWith('data:image/')) {
      let i = index.get(v);
      if (i === undefined) {
        i = assets.push(v) - 1;
        index.set(v, i);
      }
      return `${ASSET_MARK}${i}`;
    }
    return v;
  })) as T;
  return { body, assets };
}
export function unpackAssets<T>(value: T, assets: unknown): T {
  if (!Array.isArray(assets) || !assets.length) return value;
  return JSON.parse(JSON.stringify(value), (_k, v) => {
    if (typeof v === 'string' && v.startsWith(ASSET_MARK)) {
      const a = assets[Number(v.slice(ASSET_MARK.length))];
      return typeof a === 'string' ? a : '';
    }
    return v;
  }) as T;
}

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isArrayOf = (v: unknown, item: (x: any) => boolean) => Array.isArray(v) && v.every(item);

function isQuestion(q: any): boolean {
  return isObject(q) && typeof q.id === 'string' && typeof q.question === 'string' && typeof q.part === 'string'
    && (q.options === undefined || Array.isArray(q.options))
    && (q.subItems === undefined || isArrayOf(q.subItems, isObject))
    && (q.rubric === undefined || isArrayOf(q.rubric, isObject));
}

/** Kiểm cấu trúc tối thiểu của một tab khối lớp trước khi đưa vào app. */
export function isValidTabState(t: any): t is GradeTabState {
  return isObject(t)
    && typeof t.grade === 'string' && typeof t.subject === 'string' && typeof t.textbook === 'string'
    && typeof t.examTitle === 'string' && typeof t.durationMinutes === 'number'
    && typeof t.examRevision === 'number' && Number.isFinite(t.examRevision)
    && isObject(t.luat) && typeof t.luat.nlcCount === 'number'
    && isArrayOf(t.chuDeList, (c) => isObject(c) && Array.isArray(c.noiDung))
    && isArrayOf(t.cauList, (c) => isObject(c) && typeof c.id === 'string')
    && Array.isArray(t.nangLucList) && isArrayOf(t.uploadedDocs, isObject)
    && isArrayOf(t.generatedQuestions, isQuestion)
    && (t.shuffledCodes === undefined || isArrayOf(t.shuffledCodes, (c) =>
      isObject(c) && typeof c.code === 'string' && isArrayOf(c.questions, isQuestion)));
}

/** Nạp trạng thái đã lưu. `error` có nội dung khi có dữ liệu nhưng không dùng được. */
export function loadWorkspace(): { data?: SavedWorkspace; error?: string } {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(WORKSPACE_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    if (!isObject(data) || data.version !== VERSION) throw new Error('version');
    if (isObject(data.tabStates)) data.tabStates = unpackAssets(data.tabStates, data.assets);
    if (!isObject(data.tabStates) || !Object.keys(data.tabStates).length) throw new Error('tabs');
    for (const [grade, tab] of Object.entries(data.tabStates)) {
      if (!isValidTabState(tab) || tab.grade !== grade) throw new Error(`tab ${grade}`);
      tab.uploadedDocs = tab.uploadedDocs.map(migrateLegacyScanDoc);
    }
    const grades = Object.keys(data.tabStates);
    const activeGrade = grades.includes(data.activeGrade) ? data.activeGrade : grades[0];
    const activeTabs = Array.isArray(data.activeTabs)
      ? data.activeTabs.filter((g: unknown) => typeof g === 'string' && grades.includes(g as string))
      : [];
    return {
      data: {
        version: VERSION,
        savedAt: Number(data.savedAt) || 0,
        gradeLevel: GRADE_LEVELS.includes(data.gradeLevel) ? data.gradeLevel : 'THPT',
        activeGrade,
        activeTabs: activeTabs.includes(activeGrade) ? activeTabs : [activeGrade, ...activeTabs],
        workspaceTab: WORKSPACE_TABS.includes(data.workspaceTab) ? data.workspaceTab : 'matrix',
        tabStates: data.tabStates as Record<string, GradeTabState>,
      },
    };
  } catch {
    return { error: 'Dữ liệu làm việc đã lưu trong trình duyệt bị hỏng hoặc thuộc phiên bản cũ nên đã được bỏ qua. Ứng dụng mở với dữ liệu mặc định.' };
  }
}

const isQuotaError = (e: unknown) =>
  e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);

/**
 * Ghi trạng thái. Vượt dung lượng → thử lại không kèm tài liệu nạp (nội dung tệp vẫn còn trong ô "Ngữ liệu");
 * vẫn không đủ → trả về 'quota' để app báo nhẹ.
 */
export function saveWorkspace(ws: Omit<SavedWorkspace, 'version' | 'savedAt'>): 'ok' | 'trimmed' | 'quota' | 'error' {
  const write = (tabStates: Record<string, GradeTabState>) => {
    const packed = packAssets(tabStates);
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify({
      ...ws, tabStates: packed.body, assets: packed.assets, version: VERSION, savedAt: Date.now(),
    }));
  };
  try {
    write(ws.tabStates);
    return 'ok';
  } catch (e) {
    if (!isQuotaError(e)) return 'error';
  }
  try {
    const slim = Object.fromEntries(Object.entries(ws.tabStates).map(([g, t]) => [g, { ...t, uploadedDocs: [] }]));
    write(slim);
    return 'trimmed';
  } catch {
    return 'quota';
  }
}

export function clearWorkspace(): void {
  try {
    localStorage.removeItem(WORKSPACE_KEY);
  } catch {
    /* bỏ qua */
  }
}

export function loadHistory(): ExamHistoryItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    // Dạng mới { items, assets } (ảnh học liệu tách riêng); dạng cũ là mảng
    if (isObject(parsed) && Array.isArray(parsed.items)) return sanitizeHistory(unpackAssets(parsed.items, parsed.assets));
    return sanitizeHistory(parsed);
  } catch {
    return [];
  }
}

/** Chỉ giữ mục có tabState hợp lệ; mới nhất trước; tối đa HISTORY_LIMIT. */
export function sanitizeHistory(items: unknown): ExamHistoryItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => isObject(it) && typeof it.id === 'string' && isValidTabState(it.tabState))
    .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
    .slice(0, HISTORY_LIMIT) as ExamHistoryItem[];
}

/** Ghi lịch sử; vượt dung lượng thì bỏ dần bản cũ nhất. Trả về danh sách thực sự đã lưu. */
export function saveHistory(items: ExamHistoryItem[]): { saved: ExamHistoryItem[]; dropped: number } {
  let list = items.slice(0, HISTORY_LIMIT);
  while (true) {
    try {
      const packed = packAssets(list);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(packed.assets.length ? { items: packed.body, assets: packed.assets } : list));
      return { saved: list, dropped: items.length - list.length };
    } catch (e) {
      if (!isQuotaError(e) || list.length === 0) return { saved: list, dropped: items.length - list.length };
      list = list.slice(0, -1);
    }
  }
}
