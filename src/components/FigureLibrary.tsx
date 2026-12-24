import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SgkFigure, UploadedDocItem } from '../types/exam';
import { addFigure, canReadPages, cropFigure, figureDocs, findFigures, pageCount, renderPage, wordFigures, type Box } from '../services/sgkFigures';
import { resolveApiKey } from '../services/aiGenerator';
import { useToast } from './Toast';

interface FigureLibraryProps {
  docs: UploadedDocItem[];
  figures: SgkFigure[];
  apiKey: string;
  onChange: (update: (figures: SgkFigure[]) => SgkFigure[]) => void;
  onUpload: () => void;
}

const button = 'rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const plain = `${button} border-slate-300 bg-white text-slate-800 hover:bg-slate-50`;
const primary = `${button} border-indigo-700 bg-indigo-700 text-white hover:bg-indigo-800`;
const field = 'rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900';
const MAX_PAGES = 40;

/** Bộ hình SGK: cắt tự động hoặc cắt tay, giáo viên duyệt từng hình trước khi AI được dùng. */
export const FigureLibrary: React.FC<FigureLibraryProps> = ({ docs, figures, apiKey, onChange, onUpload }) => {
  const toast = useToast();
  const sources = useMemo(() => figureDocs(docs), [docs]);
  const [docId, setDocId] = useState('');
  const doc = sources.find((d) => d.id === docId) ?? sources[0];
  const [pages, setPages] = useState(0);
  const [range, setRange] = useState({ from: 1, to: 1 });
  const [busy, setBusy] = useState('');
  const [editor, setEditor] = useState<{ doc: UploadedDocItem; page: number; figure?: SgkFigure }>();

  useEffect(() => {
    let alive = true;
    setPages(0);
    if (doc && canReadPages(doc)) {
      pageCount(doc.id).then((n) => { if (alive) { setPages(n); setRange({ from: 1, to: Math.min(n, MAX_PAGES) }); } })
        .catch((e) => alive && toast.error(`Chưa mở được ${doc.name}: ${e.message}`));
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id]);

  if (!doc) {
    return (
      <section aria-label="Hình trong SGK" className="no-print flex flex-wrap items-center gap-3 rounded-xl border border-indigo-200 bg-white p-4 shadow-2xs">
        <div className="mr-auto">
          <h3 className="text-sm font-black text-slate-900">HÌNH TRONG SGK</h3>
          <p className="text-xs text-slate-700">Tải SGK lên (PDF, ảnh chụp trang sách hoặc Word) để cắt hình đưa vào đề.</p>
        </div>
        <button type="button" className={primary} onClick={onUpload}>Tải SGK để lấy hình</button>
      </section>
    );
  }
  const approved = figures.filter((f) => f.approved).length;
  const patch = (id: string, change: Partial<SgkFigure>) => onChange((list) => list.map((f) => (f.id === id ? { ...f, ...change } : f)));

  const autoCut = async () => {
    try {
      if (!canReadPages(doc)) {
        setBusy('Đang lấy hình trong file Word...');
        const found = await wordFigures(doc);
        onChange((list) => [...list.filter((f) => f.docId !== doc.id), ...found]);
        toast[found.length ? 'success' : 'info'](found.length ? `Đã lấy ${found.length} hình trong ${doc.name}. Hãy xem và duyệt từng hình.` : 'File Word này không có hình dùng được.');
        return;
      }
      const key = resolveApiKey(apiKey);
      if (!key) { toast.error('Cần mã Gemini API để tự tìm hình. Không có mã, Thầy/Cô vẫn cắt tay được bằng nút "Cắt tay".'); return; }
      const from = Math.max(1, Math.min(range.from, pages));
      const to = Math.max(from, Math.min(range.to, pages, from + MAX_PAGES - 1));
      const { figures: found, errors } = await findFigures(doc, from, to, key, setBusy);
      // Cắt lại các trang này: thay hình tự cắt chưa duyệt, giữ hình đã duyệt
      onChange((list) => [...list.filter((f) => f.docId !== doc.id || f.approved || f.page < from || f.page > to), ...found]);
      if (errors.length) toast.error(`Chưa tìm được hình ở ${errors.join('; ')}`);
      if (found.length) toast.success(`Đã cắt ${found.length} hình. Hãy xem và duyệt từng hình.`);
      else if (!errors.length) toast.info('Không thấy hình nào trong các trang đã chọn.');
    } catch (e) {
      toast.error(`Chưa cắt được hình: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy('');
    }
  };

  return (
    <section aria-label="Hình trong SGK" className="no-print space-y-3 rounded-xl border border-indigo-200 bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-black text-slate-900">HÌNH TRONG SGK <span className="font-semibold text-slate-600">({approved} đã duyệt / {figures.length} hình)</span></h3>
        <select aria-label="Tài liệu lấy hình" className={`${field} max-w-[260px]`} value={doc.id} onChange={(e) => setDocId(e.target.value)} disabled={!!busy}>
          {sources.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {pages > 1 && (
          <span className="flex items-center gap-1 text-xs text-slate-700">
            Trang
            <input aria-label="Từ trang" type="number" min={1} max={pages} className={`${field} w-16`} value={range.from} onChange={(e) => setRange({ ...range, from: Number(e.target.value) || 1 })} />
            đến
            <input aria-label="Đến trang" type="number" min={1} max={pages} className={`${field} w-16`} value={range.to} onChange={(e) => setRange({ ...range, to: Number(e.target.value) || 1 })} />
            / {pages}
          </span>
        )}
        <button type="button" className={primary} disabled={!!busy || (canReadPages(doc) && !pages)} onClick={autoCut}>{canReadPages(doc) ? 'Tự cắt hình' : 'Lấy hình trong Word'}</button>
        {pages > 0 && <button type="button" className={plain} disabled={!!busy} onClick={() => setEditor({ doc, page: Math.max(1, Math.min(range.from, pages)) })}>Cắt tay</button>}
        {figures.some((f) => !f.approved) && <button type="button" className={plain} disabled={!!busy} onClick={() => onChange((list) => list.map((f) => (figures.some((x) => x.id === f.id) ? { ...f, approved: true } : f)))}>Duyệt tất cả</button>}
      </div>
      <p role="status" className="text-xs text-slate-700">{busy || (figures.length
        ? 'AI chỉ được ra câu hỏi trên hình đã duyệt. Bỏ hình mờ, cắt lệch hoặc có chữ lộ đáp án.'
        : `Mỗi lượt tự cắt tối đa ${MAX_PAGES} trang. Nên chọn đúng các trang của bài cần kiểm tra.`)}</p>

      {figures.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {figures.map((f) => (
            <li key={f.id} className={`flex flex-col gap-2 rounded-lg border-2 p-2 ${f.approved ? 'border-emerald-600' : 'border-slate-200'}`}>
              <img src={f.dataUrl} alt={f.label || `Hình trang ${f.page}`} className="h-32 w-full bg-slate-50 object-contain" />
              <input aria-label="Tên hình" className={field} value={f.label} placeholder="Số hiệu (vd: Hình 3.2)" onChange={(e) => patch(f.id, { label: e.target.value })} />
              <input aria-label="Chú thích hình" className={field} value={f.caption} placeholder="Chú thích để AI hiểu hình" onChange={(e) => patch(f.id, { caption: e.target.value })} />
              <span className="truncate text-xs text-slate-600" title={f.docName}>{f.page ? `Trang ${f.page} · ` : ''}{f.docName}</span>
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <label className="mr-auto flex items-center gap-1 text-xs font-bold text-slate-900">
                  <input type="checkbox" checked={f.approved} onChange={(e) => patch(f.id, { approved: e.target.checked })} /> Duyệt
                </label>
                {f.page > 0 && <button type="button" className="text-xs font-semibold text-indigo-700 underline cursor-pointer" onClick={() => setEditor({ doc: docs.find((d) => d.id === f.docId)!, page: f.page, figure: f })}>Sửa khung</button>}
                <button type="button" className="text-xs font-semibold text-rose-700 underline cursor-pointer" onClick={() => onChange((list) => list.filter((x) => x.id !== f.id))}>Bỏ</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editor && (
        <CropEditor
          {...editor}
          onClose={() => setEditor(undefined)}
          onSave={async (page, box) => {
            try {
              if (editor.figure) {
                const crop = await cropFigure(editor.doc.id, page, box, false);
                patch(editor.figure.id, { ...crop, page, approved: true });
              } else {
                const figure = await addFigure(editor.doc, page, box);
                onChange((list) => [...list, { ...figure, approved: true }]);
              }
              setEditor(undefined);
            } catch (e) {
              toast.error(`Chưa cắt được hình: ${e instanceof Error ? e.message : String(e)}`);
            }
          }}
        />
      )}
    </section>
  );
};

interface CropEditorProps {
  doc: UploadedDocItem;
  page: number;
  figure?: SgkFigure;
  onClose: () => void;
  onSave: (page: number, box: Box) => void;
}

/** Xem trang sách và kéo chuột (hoặc ngón tay) để vẽ khung hình. */
const CropEditor: React.FC<CropEditorProps> = ({ doc, page: startPage, figure, onClose, onSave }) => {
  const [page, setPage] = useState(startPage);
  const [pages, setPages] = useState(1);
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const [box, setBox] = useState<Box | undefined>(figure?.box);
  const start = useRef<[number, number] | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setImage('');
    setError('');
    Promise.all([pageCount(doc.id), renderPage(doc.id, page, 1600)])
      .then(([n, canvas]) => { if (alive) { setPages(n); setImage(canvas.toDataURL('image/jpeg', 0.9)); } })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [doc.id, page]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.max(0, Math.min(1000, v));
    return [clamp(((e.clientY - r.top) / r.height) * 1000), clamp(((e.clientX - r.left) / r.width) * 1000)];
  };
  const go = (next: number) => { setPage(Math.max(1, Math.min(pages, next))); setBox(undefined); };
  const ready = !!box && box[2] - box[0] >= 15 && box[3] - box[1] >= 15;

  return (
    <div role="dialog" aria-modal="true" aria-label="Cắt hình" className="fixed inset-0 z-50 flex flex-col bg-slate-900/80 p-4">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-2 rounded-t-xl bg-white p-3">
        <strong className="mr-auto text-sm text-slate-900">Kéo chuột để vẽ khung quanh hình</strong>
        {pages > 1 && (
          <span className="flex items-center gap-2 text-xs text-slate-800">
            <button type="button" className={plain} disabled={page <= 1} onClick={() => go(page - 1)}>Trang trước</button>
            {page} / {pages}
            <button type="button" className={plain} disabled={page >= pages} onClick={() => go(page + 1)}>Trang sau</button>
          </span>
        )}
        <button type="button" className={plain} onClick={onClose}>Huỷ</button>
        <button type="button" className={primary} disabled={!ready} onClick={() => box && onSave(page, box)}>Cắt và duyệt hình này</button>
      </div>
      <div className="mx-auto w-full max-w-4xl flex-1 overflow-auto rounded-b-xl bg-slate-200 p-3">
        {error ? <p className="p-6 text-sm text-rose-800">{error}</p> : !image ? <p className="p-6 text-sm text-slate-700">Đang mở trang {page}...</p> : (
          <div
            data-testid="crop-page"
            className="relative mx-auto w-full cursor-crosshair touch-none select-none"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e); setBox(undefined); }}
            onPointerMove={(e) => {
              if (!start.current) return;
              const [y, x] = at(e), [y0, x0] = start.current;
              setBox([Math.min(y, y0), Math.min(x, x0), Math.max(y, y0), Math.max(x, x0)]);
            }}
            onPointerUp={() => { start.current = undefined; }}
          >
            <img src={image} alt={`Trang ${page}`} draggable={false} className="w-full" />
            {box && <div className="pointer-events-none absolute border-2 border-rose-600 bg-rose-500/10" style={{ top: `${box[0] / 10}%`, left: `${box[1] / 10}%`, height: `${(box[2] - box[0]) / 10}%`, width: `${(box[3] - box[1]) / 10}%` }} />}
          </div>
        )}
      </div>
    </div>
  );
};

export default FigureLibrary;
