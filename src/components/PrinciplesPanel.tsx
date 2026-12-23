import React from 'react';
import { CheckCircle2, XCircle, RotateCw, Pencil, ShieldCheck, AlertTriangle, ScanText, ImagePlus, Wand2 } from 'lucide-react';
import { PrincipleReport, issueLabel, groupMissingFigureIssues, PrincipleIssue } from '../utils/examPrinciples';
import { PrincipleReviewState } from '../types/exam';
import { AnswerVerifyReport } from '../utils/answerVerification';
import AnswerVerifySection from './AnswerVerifySection';

interface PrinciplesPanelProps {
  /** Tự sửa đề bằng AI: "Tự cắt hình từ SGK" (P3) và "Viết lại câu lệch mức" (P6). */
  autoFix?: { busy?: 'figure' | 'level'; onAutoFigures: () => void; onRewriteLevels: () => void };
  /** Gắn một ảnh cho mọi câu cùng hình (khóa hình) còn thiếu ảnh. */
  onAttachFigure?: (figureKey: string, file: File) => void | Promise<void>;
  report: PrincipleReport;
  review?: PrincipleReviewState;
  onOpenQuestion?: (questionId: string) => void;
  onConfirmLevel?: (questionId: string) => void;
  onRerunReview?: () => void;
  onReviewChanged?: () => void;
  /** Bước "AI giải lại đề" (kiểm đáp án độc lập) — hiển thị cùng bảng, cùng khóa xuất. */
  answerReport?: AnswerVerifyReport;
  answerVerifyState?: PrincipleReviewState;
  onRerunAnswerVerify?: () => void;
  onRerunChangedAnswers?: () => void;
  onConfirmAnswer?: (questionId: string, reason: string) => boolean;
}

const PART_ROMAN: Record<string, string> = { part1: 'I', part2: 'II', part3: 'III', part4: 'IV' };

/** Câu trích từ tệp ảnh/PDF scan: app không dò tự động, không khóa — giáo viên đối chiếu bằng mắt với tệp gốc. */
function ScanQuotesBox({ items, onOpenQuestion }: { items: NonNullable<PrincipleReport['scanQuotes']>; onOpenQuestion?: (questionId: string) => void }) {
  return (
    <div data-testid="scan-quotes" className="mt-3 rounded-xl border border-sky-300 bg-sky-50/60 p-2.5 text-xs text-slate-800">
      <p className="flex items-center gap-1.5 font-bold text-sky-900">
        <ScanText className="h-4 w-4 shrink-0" />
        Trích dẫn từ tệp scan — giáo viên đối chiếu bằng mắt ({items.length} câu)
      </p>
      <p className="mt-0.5 text-[11px] text-slate-600">AI tự đọc tệp ảnh/PDF scan khi ra đề; app không dò tự động các đoạn trích này. Thầy cô mở tệp gốc, so từng đoạn với sách.</p>
      <ul className="mt-1.5 space-y-1 pl-1">
        {items.map((it) => (
          <li key={it.questionId} className="flex flex-wrap items-start gap-1.5">
            <span className="font-bold whitespace-nowrap">Câu {it.number} (Phần {it.roman ?? PART_ROMAN[it.part] ?? 'I'}):</span>
            <span className="min-w-0 flex-1">“{it.quote}” <span className="text-slate-500">— {it.docName}</span></span>
            {onOpenQuestion && (
              <button
                type="button"
                onClick={() => onOpenQuestion(it.questionId)}
                className="inline-flex items-center gap-0.5 rounded border border-sky-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-50 cursor-pointer"
              >
                <Pencil className="h-2.5 w-2.5" /> Sửa
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Bảng "Kiểm định 6 nguyên tắc" — luật cứng: còn mục Không đạt thì mọi đường xuất bị khóa. */
export const PrinciplesPanel: React.FC<PrinciplesPanelProps> = ({
  report, review, onOpenQuestion, onConfirmLevel, onRerunReview, onReviewChanged, onAttachFigure, autoFix,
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
            {autoFix && !r.passed && (r.id === 'P3' || (r.id === 'P6' && r.issues.some((x) => x.levelMismatch))) && (
              <button
                type="button"
                data-testid={r.id === 'P3' ? 'auto-figures' : 'rewrite-levels'}
                disabled={!!autoFix.busy}
                onClick={r.id === 'P3' ? autoFix.onAutoFigures : autoFix.onRewriteLevels}
                className="mt-1.5 ml-5 inline-flex items-center gap-1 rounded-lg border border-indigo-400 bg-white px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50 cursor-pointer"
                title={r.id === 'P3'
                  ? 'AI tìm các hình có số hiệu trong tệp SGK đã tải, viết lại 1 câu ở mỗi cụm 3 câu chưa có hình thành câu dùng hình thật, rồi cắt ảnh hình gắn vào câu'
                  : 'AI viết lại các câu bị phản biện chấm lệch mức so với ma trận (câu đã đạt không đụng), rồi chấm lại mức'}
              >
                <Wand2 className={`h-3 w-3 ${autoFix.busy && ((autoFix.busy === 'figure') === (r.id === 'P3')) ? 'animate-pulse' : ''}`} />
                {r.id === 'P3'
                  ? (autoFix.busy === 'figure' ? 'Đang tìm và cắt hình từ SGK…' : 'Tự cắt hình từ SGK')
                  : (autoFix.busy === 'level' ? 'Đang viết lại câu lệch mức…' : 'Viết lại câu lệch mức')}
              </button>
            )}
            {r.issues.length > 0 && (
              <ul className="mt-1.5 space-y-1 pl-5">
                {(() => {
                  const rows = groupMissingFigureIssues(r.issues);
                  const renderIssue = (issue: PrincipleIssue, i: number | string) => (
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
                  </li>
                  );
                  return (
                    <>
                      {rows.slice(0, 12).map((row, i) => (row.kind === 'issue' ? renderIssue(row.issue, i) : (
                        <li key={`fig-${row.key}`} data-testid="figure-group" data-figure-key={row.key} className="flex flex-wrap items-center gap-1.5 text-rose-900">
                          <span>
                            <strong>{row.label}</strong> — {row.issues.length} câu chưa gắn ảnh thật
                            {' '}({row.issues.map((x) => `Câu ${x.number} Phần ${x.roman ?? PART_ROMAN[x.part ?? 'part1'] ?? 'I'}`).join('; ')})
                          </span>
                          {onAttachFigure && (
                            <label className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-indigo-400 bg-white px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 hover:bg-indigo-50">
                              <ImagePlus className="h-2.5 w-2.5" /> Gắn một lần cho {row.issues.length} câu
                              <input
                                type="file"
                                accept="image/png,image/jpeg"
                                className="sr-only"
                                data-testid="figure-attach-input"
                                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onAttachFigure(row.key, f); }}
                              />
                            </label>
                          )}
                        </li>
                      )))}
                      {rows.length > 12 && <li className="text-slate-500">… và {rows.length - 12} mục khác</li>}
                    </>
                  );
                })()}
              </ul>
            )}
          </div>
        ))}
      </div>
      {!!report.scanQuotes?.length && <ScanQuotesBox items={report.scanQuotes} onOpenQuestion={onOpenQuestion} />}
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
