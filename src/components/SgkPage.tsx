import React, { useEffect, useMemo, useState } from 'react';
import type { QuestionItem, UploadedDocItem } from '../types/exam';
import { canReadPages, pageCount, renderPage } from '../services/sgkFigures';

/** Trang tài liệu cạnh câu hỏi. Câu có hình thì mở đúng trang và khoanh hình; câu khác thì giáo viên tự lật. */
export const SgkPage: React.FC<{ docs: UploadedDocItem[]; question?: QuestionItem; label: string }> = ({ docs, question, label }) => {
  const sources = useMemo(() => docs.filter(canReadPages), [docs]);
  const [docId, setDocId] = useState(sources[0]?.id ?? '');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);     // chỉ dùng trên điện thoại
  const figure = question?.figure;
  const known = figure && sources.some((d) => d.id === figure.docId) && figure.page > 0;

  useEffect(() => { if (known) { setDocId(figure.docId); setPage(figure.page); } }, [figure, known]);
  useEffect(() => {
    let alive = true;
    setError('');
    Promise.all([pageCount(docId), renderPage(docId, page, 1400)])
      .then(([n, canvas]) => { if (alive) { setPages(n); setImage(canvas.toDataURL('image/jpeg', 0.85)); } })
      .catch((e) => { if (alive) { setImage(''); setError(e.message); } });
    return () => { alive = false; };
  }, [docId, page]);

  const [top, left, bottom, right] = figure?.box ?? [0, 0, 0, 0];
  return (
    <aside className="card stick" aria-label="Trang tài liệu để đối chiếu">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Trang {page}{pages ? ` / ${pages}` : ''} của tài liệu</h2>
        <button type="button" className="btn phone" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Ẩn trang' : 'Xem trang'}</button>
      </div>
      <p className="hint">{known ? `${label} dùng hình trên trang này.` : `${label} không gắn với hình nào. Lật trang để đối chiếu.`}</p>
      <div className={open ? '' : 'desk'}>
        {sources.length > 1 && (
          <select className="box" aria-label="Chọn tài liệu" style={{ marginTop: 10 }} value={docId} onChange={(e) => { setDocId(e.target.value); setPage(1); }}>
            {sources.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
          <button type="button" className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Trang sau</button>
        </div>
        <div className="pageimg">
          {error ? <p className="hint" style={{ padding: 16 }}>{error}</p> : image ? <img src={image} alt={`Trang ${page} của tài liệu`} /> : <p className="hint" style={{ padding: 16 }}>Đang mở trang...</p>}
          {known && image && page === figure.page && docId === figure.docId && (
            <i style={{ top: `${top / 10}%`, left: `${left / 10}%`, height: `${(bottom - top) / 10}%`, width: `${(right - left) / 10}%` }} />
          )}
        </div>
      </div>
    </aside>
  );
};

export default SgkPage;
