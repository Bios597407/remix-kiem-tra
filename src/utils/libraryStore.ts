/*
 * Lịch sử đề và ngân hàng câu hỏi, lưu trong IndexedDB của trình duyệt này (không gửi đi đâu).
 * Kho riêng, tách khỏi bản tự lưu: xóa bài đang soạn không đụng tới đề và câu hỏi đã cất.
 */
import type { BankItem, ExamHistoryItem } from '../types/exam';

const wait = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
let opening: Promise<IDBDatabase> | undefined;
const open = () => (opening ??= (() => {
  const request = indexedDB.open('ra-de-kiem-tra-kho', 1);
  request.onupgradeneeded = () => ['history', 'bank'].forEach((name) => request.result.createObjectStore(name, { keyPath: 'id' }));
  return wait(request);
})());

function store<T extends { id: string }>(name: 'history' | 'bank') {
  const write = async (work: (s: IDBObjectStore) => void) => {
    const tx = (await open()).transaction(name, 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Trình duyệt không ghi được dữ liệu.'));
    });
    work(tx.objectStore(name));
    await done;
  };
  return {
    all: async () => wait((await open()).transaction(name, 'readonly').objectStore(name).getAll() as IDBRequest<T[]>),
    put: (...items: T[]) => write((s) => items.forEach((item) => s.put(item))),
    remove: (id: string) => write((s) => { s.delete(id); }),
    clear: () => write((s) => { s.clear(); }),
  };
}

export const historyStore = store<ExamHistoryItem>('history');
export const bankStore = store<BankItem>('bank');
