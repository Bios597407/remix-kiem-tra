import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { UploadedDocItem } from '../types/exam';
import { findQuote, type Evidence } from '../services/examReview';
import { canReadPages, pageCount, renderPage } from '../services/sgkFigures';

/** Mở đúng trang SGK làm căn cứ cho câu. Tệp Word không có trang thì hiện đoạn chữ chứa căn cứ. */
export const EvidenceModal: React.FC<{ title: string; evidence: Evidence; docs: UploadedDocItem[]; onClose: () => void }> = ({ title, evidence, docs, onClose }) => {
  const doc = docs.find((d) => d.id === evidence.docId);
  const paged = !!doc && canReadPages(doc);
  const [page, setPage] = useState(evidence.page || 1);
  const [pages, setPages] = useState(0);
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!paged) return;
    let alive = true;
    setImage(''); setError('');
    Promise.all([pageCount(evidence.docId), renderPage(evidence.docId, page, 1600)])
      .then(([n, canvas]) => { if (alive) { setPages(n); setImage(canvas.toDataURL('image/jpeg', 0.88)); } })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [evidence.docId, page, paged]);
  const [top, left, bottom, right] = evidence.box ?? [0, 0, 0, 0];
  const turn = 'rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40';

  return (
    <div role="dialog" aria-modal="true" aria-label={`Căn cứ ${title}`} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b px-5 py-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-800">Căn cứ {title}</h3>
            <p className="truncate text-xs text-slate-600">{evidence.docName}{paged ? `, trang ${page}${pages ? ` / ${pages}` : ''} của tệp` : ''}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {paged && <>
              <button type="button" aria-label="Trang trước" className={turn} disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" aria-label="Trang sau" className={turn} disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></button>
            </>}
            <button type="button" autoFocus aria-label="Đóng" className={turn} onClick={onClose}><X className="h-4 w-4" /></button>
          </div>
        </div>
        <p className="border-b bg-blue-50 px-5 py-2 text-xs text-blue-900">Đoạn AI dẫn: “{evidence.quote}”</p>
        <div className="overflow-auto p-3">
          {!doc ? <p className="p-6 text-center text-sm text-slate-600">Tài liệu này đã được gỡ khỏi bài.</p>
            : !paged ? <p className="whitespace-pre-wrap p-3 text-sm leading-relaxed text-slate-800">{findQuote(doc.content, evidence.quote)?.passage ?? 'Không tìm thấy đoạn này trong tài liệu.'}</p>
              : error ? <p className="p-6 text-center text-sm text-rose-700">{error}</p>
                : !image ? <p className="p-6 text-center text-sm text-slate-600">Đang mở trang...</p>
                  : (
                    <div className="relative mx-auto w-full border border-slate-200">
                      <img src={image} alt={`Trang ${page} của tài liệu`} className="block w-full" />
                      {evidence.box && page === evidence.page && (
                        <i data-testid="evidence-box" className="absolute border-2 border-rose-600 bg-amber-300/25" style={{ top: `${top / 10}%`, left: `${left / 10}%`, height: `${(bottom - top) / 10}%`, width: `${(right - left) / 10}%` }} />
                      )}
                    </div>
                  )}
        </div>
      </div>
    </div>
  );
};

export default EvidenceModal;
