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
  /** Thêm tệp chỉ để lấy hình, không đụng tới ma trận. */
  onAttach: (files: File[]) => void;
}

const MAX_PAGES = 40;

/** Bộ hình SGK: cắt tự động hoặc cắt tay, giáo viên duyệt từng hình trước khi AI được dùng. */
export const FigureLibrary: React.FC<FigureLibraryProps> = ({ docs, figures, apiKey, onChange, onAttach }) => {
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

  const attach = (primary: boolean) => (
    <>
      <input id="tep-lay-hinh" type="file" multiple hidden accept=".pdf,.docx,.png,.jpg,.jpeg,.webp" onChange={(e) => { onAttach([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <button type="button" className={primary ? 'btn' : 'link'} disabled={!!busy} onClick={() => document.getElementById('tep-lay-hinh')?.click()}>{primary ? 'Tải SGK để lấy hình' : 'Thêm tệp khác'}</button>
    </>
  );
  if (!doc) {
    return (
      <section aria-label="Hình trong SGK" className="drop">
        {attach(true)}
        <p className="hint">Chưa có SGK. Tải tệp PDF, Word hoặc ảnh chụp trang sách để cắt hình đưa vào đề.</p>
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
      if (!key) { toast.error('Tự cắt hình cần mã Gemini (mở "Thêm", chọn "Mã Gemini"). Không có mã thì vẫn dùng được nút "Cắt tay".'); return; }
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
    <section aria-label="Hình trong SGK" style={{ marginTop: 18 }}>
      <div className="row">
        {sources.length > 1 ? (
          <select aria-label="Tài liệu lấy hình" className="box" style={{ width: 'auto', maxWidth: 320 }} value={doc.id} onChange={(e) => setDocId(e.target.value)} disabled={!!busy}>
            {sources.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        ) : <b style={{ overflowWrap: 'anywhere' }}>{doc.name}</b>}
        {pages > 1 && (
          <span className="row" style={{ gap: 6 }}>
            trang
            <input aria-label="Từ trang" type="number" min={1} max={pages} className="box" style={{ width: 72 }} value={range.from} onChange={(e) => setRange({ ...range, from: Number(e.target.value) || 1 })} />
            đến
            <input aria-label="Đến trang" type="number" min={1} max={pages} className="box" style={{ width: 72 }} value={range.to} onChange={(e) => setRange({ ...range, to: Number(e.target.value) || 1 })} />
            trong {pages} trang
          </span>
        )}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn" disabled={!!busy || (canReadPages(doc) && !pages)} onClick={autoCut}>{canReadPages(doc) ? 'Tự cắt hình' : 'Lấy hình trong Word'}</button>
        {pages > 0 && <button type="button" className="btn" disabled={!!busy} onClick={() => setEditor({ doc, page: Math.max(1, Math.min(range.from, pages)) })}>Cắt tay</button>}
        {figures.some((f) => !f.approved) && <button type="button" className="btn" disabled={!!busy} onClick={() => onChange((list) => list.map((f) => (figures.some((x) => x.id === f.id) ? { ...f, approved: true } : f)))}>Duyệt tất cả</button>}
        {attach(false)}
      </div>
      <p role="status" className="hint" style={{ marginTop: 10 }}>{busy || (figures.length
        ? `Đã duyệt ${approved} trong ${figures.length} hình. Bỏ hình mờ, cắt lệch hoặc có chữ lộ đáp án.`
        : `Mỗi lượt tự cắt tối đa ${MAX_PAGES} trang. Nên chọn đúng các trang của bài cần kiểm tra.`)}</p>

      {figures.length > 0 && (
        <ul className="figs">
          {figures.map((f) => (
            <li key={f.id} className={f.approved ? 'on' : ''}>
              <img src={f.dataUrl} alt={f.label || `Hình trang ${f.page}`} />
              <input aria-label="Tên hình" className="box" value={f.label} placeholder="Số hiệu (vd: Hình 3.2)" onChange={(e) => patch(f.id, { label: e.target.value })} />
              <input aria-label="Chú thích hình" className="box" value={f.caption} placeholder="Chú thích để AI hiểu hình" onChange={(e) => patch(f.id, { caption: e.target.value })} />
              <div className="row" style={{ marginTop: 'auto', gap: 0 }}>
                <label className="chk" style={{ marginRight: 'auto' }}><input type="checkbox" checked={f.approved} onChange={(e) => patch(f.id, { approved: e.target.checked })} /> Duyệt</label>
                {f.page > 0 && <button type="button" className="link" onClick={() => { const d = docs.find((x) => x.id === f.docId); if (d) setEditor({ doc: d, page: f.page, figure: f }); }}>Sửa khung</button>}
                <button type="button" className="link bad" onClick={() => onChange((list) => list.filter((x) => x.id !== f.id))}>Bỏ</button>
              </div>
              <span className="hint">{f.page ? `Trang ${f.page}` : 'Trong tệp Word'}{sources.length > 1 ? `, ${f.docName}` : ''}</span>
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
    <div role="dialog" aria-modal="true" aria-label="Cắt hình" className="modal" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="row" style={{ background: '#fff', padding: 12, margin: '0 auto', width: 'min(900px, 100%)', borderRadius: '8px 8px 0 0' }}>
        <strong style={{ marginRight: 'auto' }}>Kéo để vẽ khung quanh hình</strong>
        {pages > 1 && (
          <span className="row">
            <button type="button" className="btn" disabled={page <= 1} onClick={() => go(page - 1)}>Trang trước</button>
            {page} / {pages}
            <button type="button" className="btn" disabled={page >= pages} onClick={() => go(page + 1)}>Trang sau</button>
          </span>
        )}
        <button type="button" className="btn" onClick={onClose}>Huỷ</button>
        <button type="button" className="go" disabled={!ready} onClick={() => box && onSave(page, box)}>Cắt và duyệt hình này</button>
      </div>
      <div style={{ background: '#dde2df', padding: 12, margin: '0 auto', width: 'min(900px, 100%)', flex: 1, overflow: 'auto', borderRadius: '0 0 8px 8px' }}>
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
