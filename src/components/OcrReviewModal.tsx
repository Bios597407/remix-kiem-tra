import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScanText, X, RotateCcw, Image as ImageIcon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { OcrPage, UploadedDocItem } from '../types/exam';
import { OCR_LOW_CONFIDENCE } from '../utils/sourceMatcher';
import { getCachedFile } from '../utils/memoryManager';
import { pagePreviewUrl } from '../utils/ocr';

interface OcrReviewModalProps {
  doc: UploadedDocItem;
  /** Trang cần mở sẵn (cuộn tới, mở ảnh gốc). */
  initialPage?: number;
  onSave: (pages: OcrPage[]) => void;
  onClose: () => void;
}

/**
 * Khung "Xem & sửa chữ đọc từ ảnh": chữ của tài liệu do máy đọc (OCR cục bộ), giáo viên soát theo từng trang.
 * App dò đoạn trích của câu hỏi trên chữ đã sửa (luật dò không đổi).
 */
export const OcrReviewModal: React.FC<OcrReviewModalProps> = ({ doc, initialPage, onSave, onClose }) => {
  const pages = doc.ocr?.pages ?? [];
  const [drafts, setDrafts] = useState<Record<number, string>>(() => Object.fromEntries(pages.map((p) => [p.page, p.text])));
  const [previews, setPreviews] = useState<Record<number, string | 'loading' | 'error'>>({});
  const refs = useRef<Record<number, HTMLDivElement | null>>({});
  const file = getCachedFile(doc.id);

  const showPreview = async (pageNo: number) => {
    if (!file || previews[pageNo]) return;
    setPreviews((p) => ({ ...p, [pageNo]: 'loading' }));
    try {
      const url = await pagePreviewUrl(file, pageNo);
      setPreviews((p) => ({ ...p, [pageNo]: url }));
    } catch {
      setPreviews((p) => ({ ...p, [pageNo]: 'error' }));
    }
  };

  useEffect(() => {
    if (!initialPage) return;
    const el = refs.current[initialPage];
    el?.scrollIntoView({ block: 'start' });
    el?.querySelector('textarea')?.focus();
    void showPreview(initialPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPage]);

  useEffect(() => () => {
    Object.values(previews).forEach((u) => { if (typeof u === 'string' && u.startsWith('blob:')) URL.revokeObjectURL(u); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changed = useMemo(() => pages.some((p) => (drafts[p.page] ?? p.text) !== p.text), [pages, drafts]);

  const save = () => {
    onSave(pages.map((p) => {
      const text = drafts[p.page] ?? p.text;
      return { ...p, text, edited: text.trim() !== p.rawText.trim() };
    }));
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Xem và sửa chữ đọc từ ảnh">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl" data-testid="ocr-review-modal">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <ScanText className="h-4 w-4 text-sky-600" /> Xem & sửa chữ đọc từ ảnh — <span className="truncate">{doc.name}</span>
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
              Nguồn chữ: <strong>OCR</strong> — máy đọc chữ ngay trên trình duyệt (tesseract.js, tiếng Việt), không dùng AI. Máy có thể đọc sai dấu
              (vd. "chi" → "chỉ"). Hãy so với sách và sửa đúng nguyên văn SGK; app dò đoạn trích của từng câu trên chữ đã sửa, luật dò vẫn chặt.
              {doc.ocr?.truncated && ` Tệp có ${doc.ocr.totalPages} trang — chỉ đọc ${pages.length} trang.`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Đóng">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {pages.map((p) => {
            const draft = drafts[p.page] ?? p.text;
            const low = p.confidence < OCR_LOW_CONFIDENCE;
            const edited = draft.trim() !== p.rawText.trim();
            const preview = previews[p.page];
            return (
              <div
                key={p.page}
                ref={(el) => { refs.current[p.page] = el; }}
                data-ocr-page={p.page}
                data-low-confidence={low ? 'true' : 'false'}
                className={`rounded-xl border p-3 ${low && !edited ? 'border-amber-400 bg-amber-50' : edited ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/60'} ${initialPage === p.page ? 'ring-2 ring-sky-400' : ''}`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="flex flex-wrap items-center gap-1.5 font-bold text-slate-800">
                    Trang {p.page}
                    <span className={`rounded-full px-2 py-0.5 font-black ${low ? 'bg-amber-200 text-amber-900' : 'bg-slate-200 text-slate-700'}`}>
                      độ tin cậy {p.confidence}%
                    </span>
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 font-bold text-sky-800">nguồn: OCR</span>
                    {low && !edited && (
                      <span className="flex items-center gap-0.5 text-amber-800"><AlertTriangle className="h-3 w-3" /> độ tin cậy thấp — cần xem lại</span>
                    )}
                    {edited && <span className="flex items-center gap-0.5 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> giáo viên đã sửa</span>}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {file && (
                      <button
                        type="button"
                        onClick={() => void showPreview(p.page)}
                        disabled={!!preview}
                        className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                      >
                        <ImageIcon className="h-3 w-3" /> Xem ảnh gốc
                      </button>
                    )}
                    {edited && (
                      <button
                        type="button"
                        onClick={() => setDrafts((d) => ({ ...d, [p.page]: p.rawText }))}
                        className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" /> Khôi phục chữ OCR gốc
                      </button>
                    )}
                  </span>
                </div>
                <div className={preview ? 'grid gap-2 md:grid-cols-2' : ''}>
                  {preview && (
                    <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200 bg-white">
                      {preview === 'loading' ? <p className="p-3 text-[11px] text-slate-500">Đang dựng ảnh trang…</p>
                        : preview === 'error' ? <p className="p-3 text-[11px] text-rose-700">Không dựng được ảnh trang này.</p>
                          : <img src={preview} alt={`Ảnh gốc trang ${p.page}`} className="w-full" />}
                    </div>
                  )}
                  <textarea
                    value={draft}
                    onChange={(e) => setDrafts((d) => ({ ...d, [p.page]: e.target.value }))}
                    rows={Math.min(18, Math.max(6, draft.split('\n').length + 1))}
                    spellCheck={false}
                    aria-label={`Chữ OCR trang ${p.page}`}
                    className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[12px] leading-relaxed text-slate-800 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
            );
          })}
          {!file && (
            <p className="text-[11px] text-slate-500">
              Ảnh gốc không còn trong phiên làm việc (đã tải lại trang) — so với sách giấy hoặc tải lại tệp nếu cần xem ảnh.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 p-3">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
            Đóng
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!changed}
            className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-40 cursor-pointer"
          >
            Lưu chữ đã sửa
          </button>
        </div>
      </div>
    </div>
  );
};

export default OcrReviewModal;
