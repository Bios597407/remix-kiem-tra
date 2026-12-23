import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScanText, X, RotateCcw, Image as ImageIcon, AlertTriangle, CheckCircle2, Sparkles, ShieldCheck, Ban } from 'lucide-react';
import type { OcrPage, UploadedDocItem } from '../types/exam';
import { ocrPageSource, scanPageBlocking } from '../utils/sourceMatcher';
import { getCachedFile } from '../utils/memoryManager';
import { pagePreviewUrl, rereadPageWithAi } from '../utils/ocr';
import { resolveApiKey } from '../services/aiGenerator';

interface OcrReviewModalProps {
  doc: UploadedDocItem;
  /** Trang cần mở sẵn (cuộn tới, mở ảnh gốc). */
  initialPage?: number;
  onSave: (pages: OcrPage[]) => void;
  onClose: () => void;
}

const sameText = (a: string, b: string) => a.trim() === b.trim();

/**
 * Khung "Xem & soát chữ đọc từ ảnh": chữ của tài liệu do AI đọc trang (Gemini).
 * MỌI trang BẮT BUỘC giáo viên so với ảnh gốc và bấm "Tôi đã soát trang này" — chưa soát thì tài liệu chưa dùng để tạo đề.
 * Trang AI lỗi: đọc lại bằng AI, tự gõ/dán chữ rồi soát, hoặc "Bỏ trang này". Dữ liệu cũ (bản đọc trước đây, không qua AI)
 * cũng phải soát hoặc đọc lại bằng AI. App dò đoạn trích của câu hỏi trên chữ đã soát (luật dò không đổi).
 */
export const OcrReviewModal: React.FC<OcrReviewModalProps> = ({ doc, initialPage, onSave, onClose }) => {
  const original = doc.ocr?.pages ?? [];
  const [items, setItems] = useState<OcrPage[]>(() => original.map((p) => ({ ...p })));
  const [previews, setPreviews] = useState<Record<number, string | 'loading' | 'error'>>({});
  const [rereading, setRereading] = useState<Record<number, 'loading' | string>>({});
  const refs = useRef<Record<number, HTMLDivElement | null>>({});
  const abortRef = useRef<AbortController | null>(null);
  const file = getCachedFile(doc.id);
  const apiKey = resolveApiKey();

  const update = (pageNo: number, patch: Partial<OcrPage>) =>
    setItems((list) => list.map((p) => (p.page === pageNo ? { ...p, ...patch } : p)));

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

  const reread = async (pageNo: number) => {
    if (!file || !apiKey) return;
    abortRef.current ??= new AbortController();
    setRereading((r) => ({ ...r, [pageNo]: 'loading' }));
    try {
      const page = await rereadPageWithAi(file, pageNo, apiKey, abortRef.current.signal);
      if (page.error) {
        // Giữ chữ giáo viên có thể đã dán; chỉ ghi lí do lỗi mới
        update(pageNo, { error: page.error, reviewed: false });
        setRereading((r) => ({ ...r, [pageNo]: `AI đọc lại lỗi: ${page.error}` }));
        return;
      }
      update(pageNo, { text: page.text, rawText: page.rawText, confidence: 0, source: 'ai', reviewed: false, error: undefined, skipped: false });
      setRereading((r) => { const { [pageNo]: _, ...rest } = r; return rest; });
      void showPreview(pageNo);
    } catch (e) {
      if (abortRef.current?.signal.aborted) return;
      setRereading((r) => ({ ...r, [pageNo]: `AI đọc lại lỗi: ${e instanceof Error ? e.message.slice(0, 140) : String(e)}` }));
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
    abortRef.current?.abort();
    Object.values(previews).forEach((u) => { if (typeof u === 'string' && u.startsWith('blob:')) URL.revokeObjectURL(u); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changed = useMemo(
    () => items.some((p, i) => JSON.stringify(p) !== JSON.stringify(original[i])),
    [items, original],
  );
  const blocking = items.filter(scanPageBlocking);
  const legacyPages = items.filter((p) => ocrPageSource(p) !== 'ai');
  const errorPages = items.filter((p) => p.error && !p.skipped && !p.text.trim());
  /** Trang có thể đánh dấu soát (không bỏ, không phải trang lỗi chưa có chữ). */
  const canReview = (p: OcrPage) => !p.skipped && !(p.error && !p.text.trim());
  const reviewable = items.filter((p) => !p.reviewed && canReview(p));

  const save = () => {
    onSave(items.map((p) => ({ ...p, edited: !sameText(p.text, p.rawText) })));
  };

  const reviewAll = () => {
    if (!reviewable.length) return;
    const ok = window.confirm(
      `Xác nhận thầy cô đã so TOÀN BỘ chữ của ${reviewable.length} trang (${reviewable.map((p) => p.page).join(', ')}) với ảnh gốc/sách và sửa chỗ sai?\n`
      + 'Chữ đã soát là căn cứ trích dẫn của đề — AI có thể đọc sai hoặc thêm chữ không có trong sách.'
      + (errorPages.length ? `\nTrang AI đọc lỗi chưa có chữ (${errorPages.map((p) => p.page).join(', ')}) KHÔNG được đánh dấu: đọc lại, dán chữ hoặc bỏ trang.` : ''),
    );
    if (ok) setItems((list) => list.map((p) => (canReview(p) ? { ...p, reviewed: true } : p)));
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Xem và soát chữ đọc từ ảnh">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl" data-testid="ocr-review-modal">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
              <ScanText className="h-4 w-4 text-sky-600" /> Xem & soát chữ đọc từ ảnh — <span className="truncate">{doc.name}</span>
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
              Nguồn chữ: <strong>AI đọc trang (Gemini)</strong> — AI chép từng trang từ ảnh, kể cả chữ trong sơ đồ (dòng "[Sơ đồ – Hình …]") và bảng.
              AI có thể đọc sai hoặc thêm chữ không có trong sách: thầy cô <strong>PHẢI so từng trang với ảnh gốc</strong>, sửa cho đúng nguyên văn SGK
              rồi bấm <strong>"Tôi đã soát trang này"</strong>. Chưa soát hết thì chưa tạo đề được. Chữ đã soát là căn cứ dò đoạn trích của từng câu (luật dò vẫn chặt).
              {errorPages.length > 0 && ` Trang ${errorPages.map((p) => p.page).join(', ')}: AI đọc lỗi, chưa có chữ — bấm "Đọc lại trang này bằng AI", tự gõ/dán chữ trang đó rồi soát, hoặc "Bỏ trang này".`}
              {legacyPages.length > 0 && ` Trang ${legacyPages.map((p) => p.page).join(', ')}: chữ cũ (bản đọc trước đây, không qua AI, có thể sai nhiều) — phải soát kĩ hoặc đọc lại bằng AI.`}
              {doc.ocr?.truncated && ` Tệp có ${doc.ocr.totalPages} trang — chỉ đọc ${items.length} trang.`}
            </p>
            {blocking.length > 0 && (
              <p data-testid="ocr-unreviewed-warning" className="mt-1.5 flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-800">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Còn {blocking.length} trang chưa soát / lỗi chưa có chữ: trang {blocking.map((p) => p.page).join(', ')}.
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Đóng">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {items.map((p) => {
            const isAi = ocrPageSource(p) === 'ai';
            const failed = !!p.error && !p.text.trim();
            const edited = !sameText(p.text, p.rawText);
            const preview = previews[p.page];
            const rr = rereading[p.page];
            // Phải mở ảnh gốc (khi còn tệp) rồi mới bấm "Tôi đã soát" được; trang lỗi phải có chữ; trang đã bỏ thì không
            const previewSeen = !file || (!!preview && preview !== 'loading');
            const markable = previewSeen && canReview(p);
            const tone = p.skipped ? 'border-slate-300 bg-slate-100/70'
              : failed ? 'border-rose-400 bg-rose-50'
                : p.reviewed ? 'border-emerald-300 bg-emerald-50/40'
                  : !isAi ? 'border-amber-400 bg-amber-50/60' : 'border-rose-300 bg-rose-50/40';
            return (
              <div
                key={p.page}
                ref={(el) => { refs.current[p.page] = el; }}
                data-ocr-page={p.page}
                data-source={isAi ? 'ai' : 'legacy'}
                data-reviewed={p.reviewed ? 'true' : 'false'}
                data-error={failed ? 'true' : 'false'}
                data-skipped={p.skipped ? 'true' : 'false'}
                className={`rounded-xl border p-3 ${tone} ${initialPage === p.page ? 'ring-2 ring-sky-400' : ''}`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="flex flex-wrap items-center gap-1.5 font-bold text-slate-800">
                    Trang {p.page}
                    {isAi ? (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 font-black text-violet-900">AI đọc trang (Gemini) — giáo viên PHẢI so với ảnh gốc</span>
                    ) : (
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 font-black text-amber-900">chữ cũ (không qua AI) — phải soát hoặc đọc lại bằng AI</span>
                    )}
                    {p.skipped ? (
                      <span className="flex items-center gap-0.5 text-slate-600"><Ban className="h-3 w-3" /> đã bỏ trang này (không dùng chữ)</span>
                    ) : failed ? (
                      <span className="flex items-center gap-0.5 text-rose-800"><AlertTriangle className="h-3 w-3" /> AI đọc lỗi — chưa có chữ</span>
                    ) : p.reviewed ? (
                      <span className="flex items-center gap-0.5 text-emerald-700"><ShieldCheck className="h-3 w-3" /> đã soát</span>
                    ) : (
                      <span className="flex items-center gap-0.5 text-rose-800"><AlertTriangle className="h-3 w-3" /> chưa soát</span>
                    )}
                    {edited && !p.skipped && <span className="flex items-center gap-0.5 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> giáo viên đã sửa</span>}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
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
                    {file && apiKey && (
                      <button
                        type="button"
                        data-testid="ocr-reread-ai"
                        onClick={() => void reread(p.page)}
                        disabled={rr === 'loading'}
                        title="Gửi ảnh trang này cho AI chép lại nguyên văn (thay chữ hiện tại; trang mới cần soát lại)"
                        className="inline-flex items-center gap-0.5 rounded border border-violet-300 bg-white px-1.5 py-0.5 font-bold text-violet-800 hover:bg-violet-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" /> {rr === 'loading' ? 'AI đang đọc lại…' : 'Đọc lại trang này bằng AI'}
                      </button>
                    )}
                    {edited && !p.skipped && p.rawText && (
                      <button
                        type="button"
                        onClick={() => update(p.page, { text: p.rawText })}
                        className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" /> Khôi phục chữ AI đọc
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="ocr-skip-page"
                      onClick={() => update(p.page, { skipped: !p.skipped, reviewed: p.skipped ? false : p.reviewed })}
                      title={p.skipped ? 'Dùng lại chữ của trang này (phải soát)' : 'Trang không cần chữ (trang trống, chỉ có ảnh…): bỏ khỏi tài liệu, không chặn tạo đề'}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Ban className="h-3 w-3" /> {p.skipped ? 'Dùng lại trang này' : 'Bỏ trang này'}
                    </button>
                    {!p.skipped && (
                      <label
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-black ${p.reviewed ? 'border-emerald-400 bg-emerald-50 text-emerald-800' : 'border-rose-400 bg-white text-rose-800'} ${markable || p.reviewed ? 'cursor-pointer' : 'opacity-60'}`}
                        title={markable ? 'Đánh dấu đã so chữ trang này với ảnh gốc/sách'
                          : failed ? 'Trang AI đọc lỗi: đọc lại bằng AI hoặc dán chữ trước khi soát'
                            : 'Bấm "Xem ảnh gốc" và so chữ trước khi đánh dấu đã soát'}
                      >
                        <input
                          type="checkbox"
                          data-testid="ocr-page-reviewed"
                          checked={!!p.reviewed}
                          disabled={!markable && !p.reviewed}
                          onChange={(e) => update(p.page, { reviewed: e.target.checked })}
                        />
                        Tôi đã soát trang này
                      </label>
                    )}
                  </span>
                </div>
                {p.error && (
                  <p data-testid="ocr-page-error" className="mb-1.5 text-[11px] font-semibold text-rose-800">
                    {p.error}{failed ? ' Thầy cô bấm "Đọc lại trang này bằng AI", tự gõ/dán chữ trang này vào ô dưới rồi soát, hoặc "Bỏ trang này".' : ' (Thầy cô đã nhập chữ cho trang này.)'}
                  </p>
                )}
                {rr && rr !== 'loading' && <p className="mb-1.5 text-[10px] text-rose-700">{rr}</p>}
                <div className={preview ? 'grid gap-2 md:grid-cols-2' : ''}>
                  {preview && (
                    <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200 bg-white">
                      {preview === 'loading' ? <p className="p-3 text-[11px] text-slate-500">Đang dựng ảnh trang…</p>
                        : preview === 'error' ? <p className="p-3 text-[11px] text-rose-700">Không dựng được ảnh trang này — so với sách giấy.</p>
                          : <img src={preview} alt={`Ảnh gốc trang ${p.page}`} className="w-full" />}
                    </div>
                  )}
                  <textarea
                    value={p.text}
                    disabled={!!p.skipped}
                    placeholder={failed ? 'AI chưa đọc được trang này — gõ hoặc dán nguyên văn chữ của trang vào đây.' : undefined}
                    onChange={(e) => update(p.page, { text: e.target.value })}
                    rows={Math.min(18, Math.max(6, p.text.split('\n').length + 1))}
                    spellCheck={false}
                    aria-label={`Chữ trang ${p.page}`}
                    className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[12px] leading-relaxed text-slate-800 focus:border-sky-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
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

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 p-3">
          {reviewable.length > 0 && (
            <button
              type="button"
              data-testid="ocr-review-all"
              onClick={reviewAll}
              className="mr-auto rounded-xl border border-emerald-400 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
            >
              Đã soát tất cả ({reviewable.length} trang)
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
            Đóng
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!changed}
            className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-40 cursor-pointer"
          >
            Lưu chữ & trạng thái soát
          </button>
        </div>
      </div>
    </div>
  );
};

export default OcrReviewModal;
