/*
 * Tự lưu bài đang làm vào IndexedDB của trình duyệt này (không gửi đi đâu): cấu hình, ma trận, đề, hình SGK và tệp gốc.
 * Ảnh và tệp chỉ ghi một lần; mỗi lần lưu sau chỉ ghi phần chữ, nên không chậm khi đề có nhiều hình và nhiều mã.
 */
import type { GradeLevel, GradeTabState, QuestionItem, SgkFigure } from '../types/exam';
import { allCachedFiles, restoreCachedFile } from './memoryManager';

export interface Draft {
  gradeLevel: GradeLevel;
  activeGrade: string;
  activeTabs: string[];
  tabStates: Record<string, GradeTabState>;
  figures: SgkFigure[];
}

const VERSION = 1;
const STORES = ['draft', 'pictures', 'files'] as const;
const keyOf = new WeakMap<SgkFigure, string>();
const stored = { pictures: new Set<string>(), files: new Set<string>() };
let closed = false;

const wait = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
let opening: Promise<IDBDatabase> | undefined;
const open = () => (opening ??= (() => {
  const request = indexedDB.open('ra-de-kiem-tra', 1);
  request.onupgradeneeded = () => STORES.forEach((name) => request.result.createObjectStore(name));
  return wait(request);
})());
const finish = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Trình duyệt không ghi được dữ liệu.'));
});

/** Thay mỗi hình bằng mã, để ảnh dùng chung cho đề gốc và mọi mã đề chỉ lưu một bản. */
function mapQuestions(tab: GradeTabState, change: (q: QuestionItem) => QuestionItem): GradeTabState {
  return {
    ...tab,
    generatedQuestions: tab.generatedQuestions.map(change),
    shuffledCodes: tab.shuffledCodes?.map((code) => ({ ...code, questions: code.questions.map(change) })),
  };
}

export async function saveDraft(draft: Draft): Promise<void> {
  if (closed) return;
  const docs = new Set(Object.values(draft.tabStates).flatMap((tab) => tab.uploadedDocs.map((d) => d.id)));
  const pictures = new Map<string, SgkFigure>();
  const ref = (figure: SgkFigure) => {
    let key = keyOf.get(figure);
    if (!key) { key = crypto.randomUUID(); keyOf.set(figure, key); }
    pictures.set(key, figure);
    return key;
  };
  const slim = (q: QuestionItem) => (q.figure ? { ...q, figure: ref(q.figure) as unknown as SgkFigure } : q);
  const state = {
    ...draft,
    tabStates: Object.fromEntries(Object.entries(draft.tabStates).map(([grade, tab]) => [grade, mapQuestions(tab, slim)])),
    figures: draft.figures.filter((f) => docs.has(f.docId)).map(ref),
  };
  const files = allCachedFiles().filter(([id]) => docs.has(id));

  const tx = (await open()).transaction(STORES, 'readwrite');
  const done = finish(tx);
  tx.objectStore('draft').put({ version: VERSION, state }, 'current');
  const newPictures = [...pictures].filter(([key]) => !stored.pictures.has(key));
  const newFiles = files.filter(([id]) => !stored.files.has(id));
  const oldPictures = [...stored.pictures].filter((key) => !pictures.has(key));
  const oldFiles = [...stored.files].filter((id) => !docs.has(id));
  newPictures.forEach(([key, figure]) => tx.objectStore('pictures').put(figure, key));
  newFiles.forEach(([id, file]) => tx.objectStore('files').put(file, id));
  oldPictures.forEach((key) => tx.objectStore('pictures').delete(key));
  oldFiles.forEach((id) => tx.objectStore('files').delete(id));
  await done;
  newPictures.forEach(([key]) => stored.pictures.add(key));
  newFiles.forEach(([id]) => stored.files.add(id));
  oldPictures.forEach((key) => stored.pictures.delete(key));
  oldFiles.forEach((id) => stored.files.delete(id));
}

export async function loadDraft(): Promise<Draft | undefined> {
  try {
    const tx = (await open()).transaction(STORES, 'readonly');
    const read = async <T,>(name: 'pictures' | 'files') => {
      const store = tx.objectStore(name);
      const [keys, values] = await Promise.all([wait(store.getAllKeys()), wait(store.getAll())]);
      return keys.map((key, i) => [String(key), values[i] as T] as const);
    };
    const [saved, pictures, files] = await Promise.all([
      wait(tx.objectStore('draft').get('current')), read<SgkFigure>('pictures'), read<File>('files'),
    ]);
    pictures.forEach(([key, figure]) => { keyOf.set(figure, key); stored.pictures.add(key); });
    files.forEach(([id, file]) => { restoreCachedFile(id, file); stored.files.add(id); });
    if (saved?.version !== VERSION) return undefined;
    const byKey = new Map(pictures);
    const full = (q: QuestionItem) => (q.figure ? { ...q, figure: byKey.get(q.figure as unknown as string) } : q);
    const state = saved.state;
    if (!state.tabStates?.[state.activeGrade]) return undefined;
    return {
      ...state,
      tabStates: Object.fromEntries(Object.entries(state.tabStates as Draft['tabStates']).map(([grade, tab]) => [grade, mapQuestions(tab, full)])),
      figures: (state.figures as string[]).map((key) => byKey.get(key)).filter(Boolean) as SgkFigure[],
    };
  } catch (error) {
    console.warn('Không đọc được bản tự lưu:', error);
    return undefined;
  }
}

/** Xoá bản lưu, dùng khi chính bản lưu làm app không mở được. Trang phải tải lại sau lệnh này. */
export async function clearDraft(): Promise<void> {
  closed = true;
  const tx = (await open()).transaction(STORES, 'readwrite');
  const done = finish(tx);
  STORES.forEach((name) => tx.objectStore(name).clear());
  await done;
}
