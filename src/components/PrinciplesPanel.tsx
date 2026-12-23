import React from 'react';
import { CheckCircle2, XCircle, RotateCw, Pencil, ShieldCheck, AlertTriangle, ScanText } from 'lucide-react';
import { PrincipleIssue, PrincipleReport, issueLabel } from '../utils/examPrinciples';
import { normalizeStrict } from '../utils/sourceMatcher';
import { PrincipleReviewState } from '../types/exam';
import { AnswerVerifyReport } from '../utils/answerVerification';
import AnswerVerifySection from './AnswerVerifySection';

interface PrinciplesPanelProps {
  report: PrincipleReport;
  review?: PrincipleReviewState;
  onOpenQuestion?: (questionId: string) => void;
  onConfirmLevel?: (questionId: string) => void;
  onRerunReview?: () => void;
  onReviewChanged?: () => void;
  onOpenOcrPage?: (docId: string, page: number) => void;
  /** Bước "AI giải lại đề" (kiểm đáp án độc lập) — hiển thị cùng bảng, cùng khóa xuất. */
  answerReport?: AnswerVerifyReport;
  answerVerifyState?: PrincipleReviewState;
  onRerunAnswerVerify?: () => void;
  onRerunChangedAnswers?: () => void;
  onConfirmAnswer?: (questionId: string, reason: string) => boolean;
}

/** Tô các từ chỉ có ở một bên (so khớp chặt, giữ dấu) — gợi ý chỗ AI đọc sai dấu. */
function Marked({ text, others }: { text: string; others: Set<string> }) {
  const parts = text.split(/(\s+)/);
  return (
    <>
      {parts.map((w, i) => {
        const key = normalizeStrict(w).replace(/ /g, '');
        const diff = key && !others.has(key);
        return diff ? <mark key={i} className="rounded bg-amber-200 px-0.5 text-amber-950">{w}</mark> : <React.Fragment key={i}>{w}</React.Fragment>;
      })}
    </>
  );
}

const keySet = (text: string) => new Set(text.split(/\s+/).map((w) => normalizeStrict(w).replace(/ /g, '')).filter(Boolean));

/** Đoạn trích của câu đặt cạnh đoạn chữ đọc từ ảnh gần giống nhất (dò không thấy). Không có nút "chấp nhận": chỉ sửa chữ đọc từ ảnh hoặc sửa câu. */
function NearMatchBox({ near, onOpenOcrPage }: { near: NonNullable<PrincipleIssue['nearMatch']>; onOpenOcrPage?: (docId: string, page: number) => void }) {
  const quoteKeys = keySet(near.quote);
  const ocrKeys = keySet(near.text);
  return (
    <div data-testid="near-match" className="mt-1 w-full rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-slate-800 space-y-1">
      <p><span className="font-bold text-slate-700">Đoạn trích của câu:</span> “<Marked text={near.quote} others={ocrKeys} />”</p>
      <p>
        <span className="font-bold text-amber-900">Chữ đọc từ ảnh gần giống nhất — {near.docName}, trang {near.page} (giống ~{Math.round(near.similarity * 100)}%):</span>{' '}
        “<Marked text={near.text} others={quoteKeys} />”
      </p>
      <p className="text-slate-600">
        Nếu sách in đúng như đoạn trích (AI đọc sai dấu/chữ), hãy sửa chữ đọc từ ảnh của trang này cho đúng sách; nếu sách khác, sửa đoạn trích/câu hỏi. App không tự cho đạt.
      </p>
      {near.docId && onOpenOcrPage && (
        <button
          type="button"
          onClick={() => onOpenOcrPage(near.docId!, near.page)}
          className="inline-flex items-center gap-1 rounded border border-sky-400 bg-white px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-50 cursor-pointer"
        >
          <ScanText className="h-3 w-3" /> Mở trang {near.page} để sửa chữ đọc từ ảnh
        </button>
      )}
    </div>
  );
}

/** Bảng "Kiểm định 6 nguyên tắc" — luật cứng: còn mục Không đạt thì mọi đường xuất bị khóa. */
export const PrinciplesPanel: React.FC<PrinciplesPanelProps> = ({
  report, review, onOpenQuestion, onConfirmLevel, onRerunReview, onReviewChanged, onOpenOcrPage,
  answerReport, answerVerifyState, onRerunAnswerVerify, onRerunChangedAnswers, onConfirmAnswer,
}) => {
  const running = review?.status === 'running';
  const pendingReview = report.issues.filter((i) => i.needsReview).length;
  const answerFailed = !!answerReport && !answerReport.passed;
  const allPassed = report.passed && !answerFailed;
  const failedCount = report.results.filter((r) => !r.passed).length;
  return (
    <section
      aria-label="Kiểm định 6 nguyên tắc"
      data-testid="principles-panel"
      className={`no-print rounded-2xl border-2 bg-white p-4 shadow-xs ${allPassed ? 'border-emerald-300' : 'border-rose-300'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
          <ShieldCheck className={`h-4 w-4 ${allPassed ? 'text-emerald-600' : 'text-rose-600'}`} />
          KIỂM ĐỊNH 6 NGUYÊN TẮC RA ĐỀ (luật cứng){answerReport ? ' + AI GIẢI LẠI ĐỀ' : ''}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${allPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
            {allPassed ? 'ĐẠT – được xuất' : [
              failedCount ? `${failedCount}/6 nguyên tắc chưa đạt` : '',
              answerFailed ? 'AI giải lại đề chưa đạt' : '',
            ].filter(Boolean).join(', ') + ' – khóa xuất'}
          </span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
        {onReviewChanged && pendingReview > 0 && (
          <button
            type="button"
            onClick={onReviewChanged}
            disabled={running}
            className="flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
          >
            <RotateCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} />
            Chấm lại các câu đã sửa ({pendingReview})
          </button>
        )}
        {onRerunReview && (
          <button
            type="button"
            onClick={onRerunReview}
            disabled={running}
            className="flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
          >
            <RotateCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} />
            {running ? 'Đang phản biện…' : 'Chạy lại kiểm mức'}
          </button>
        )}
        </div>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {report.results.map((r) => (
          <div
            key={r.id}
            data-principle={r.id}
            data-passed={r.passed ? 'true' : 'false'}
            className={`rounded-xl border p-2.5 text-xs ${r.passed ? 'border-emerald-200 bg-emerald-50/50' : 'border-rose-200 bg-rose-50/60'}`}
          >
            <p className="flex items-start gap-1.5 font-bold text-slate-800">
              {r.passed ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="h-4 w-4 shrink-0 text-rose-600" />}
              <span>{r.id}. {r.title} — <span className={r.passed ? 'text-emerald-700' : 'text-rose-700'}>{r.passed ? 'Đạt' : 'Không đạt'}</span></span>
            </p>
            {r.issues.length > 0 && (
              <ul className="mt-1.5 space-y-1 pl-5">
                {r.issues.slice(0, 12).map((issue, i) => (
                  <li key={i} className={`flex flex-wrap items-center gap-1.5 ${issue.warning ? 'text-amber-800' : 'text-rose-900'}`}>
                    {issue.warning && <AlertTriangle className="h-3 w-3" />}
                    <span>{issueLabel(issue)}{issue.warning ? ' (cảnh báo)' : ''}</span>
                    {issue.questionId && onOpenQuestion && (
                      <button
                        type="button"
                        onClick={() => onOpenQuestion(issue.questionId!)}
                        className="inline-flex items-center gap-0.5 rounded border border-rose-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        <Pencil className="h-2.5 w-2.5" /> Sửa
                      </button>
                    )}
                    {issue.levelMismatch && issue.questionId && onConfirmLevel && (
                      <button
                        type="button"
                        onClick={() => onConfirmLevel(issue.questionId!)}
                        className="inline-flex items-center gap-0.5 rounded border border-emerald-400 bg-white px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                      >
                        Tôi đã kiểm, mức đúng
                      </button>
                    )}
                    {issue.nearMatch && <NearMatchBox near={issue.nearMatch} onOpenOcrPage={onOpenOcrPage} />}
                  </li>
                ))}
                {r.issues.length > 12 && <li className="text-slate-500">… và {r.issues.length - 12} mục khác</li>}
              </ul>
            )}
          </div>
        ))}
      </div>
      {answerReport && (
        <AnswerVerifySection
          report={answerReport}
          state={answerVerifyState}
          onOpenQuestion={onOpenQuestion}
          onRerun={onRerunAnswerVerify}
          onRerunChanged={onRerunChangedAnswers}
          onConfirm={onConfirmAnswer}
        />
      )}
    </section>
  );
};

export default PrinciplesPanel;
