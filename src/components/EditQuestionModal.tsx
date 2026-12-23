import React, { useMemo, useState } from 'react';
import { X, Check, AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { figureGroupKey, figureLabel, questionsMissingFigure } from '../utils/figureShare';
import { QuestionItem, SubStatement, RubricStep } from '../types/exam';
import MathToolbar from './MathToolbar';
import PrincipleFieldsEditor from './PrincipleFieldsEditor';
import {
  checkCalcLine, isUnitlessConfirmed, rubricLineFingerprint, rubricLineIssues, splitRubricLine, tfExplanationIssue,
} from '../utils/answerKeyRules';
import { rubricGroups } from '../utils/essayAssessment';

const LETTERS = ['A', 'B', 'C', 'D'] as const;
const SUB_LABELS: SubStatement['label'][] = ['a', 'b', 'c', 'd'];

type QuestionKind = 'mcq' | 'tf' | 'short' | 'essay';

export function questionKind(q: QuestionItem): QuestionKind {
  if (q.type === 'true_false_group' || q.part === 'part2') return 'tf';
  if (q.type === 'short_answer' || q.part === 'part3') return 'short';
  if (q.type === 'essay' || q.part === 'part4') return 'essay';
  return 'mcq';
}

const KIND_LABEL: Record<QuestionKind, string> = {
  mcq: 'Phần I – Trắc nghiệm nhiều phương án',
  tf: 'Phần II – Đúng/Sai',
  short: 'Trả lời ngắn (không thuộc mẫu 3 phần)',
  essay: 'Phần III – Tự luận',
};

const cents = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100);
const fmt = (n: number) => (cents(n) / 100).toLocaleString('vi-VN');

interface EditQuestionModalProps {
  question: QuestionItem;
  /** Nhãn câu đang sửa, ví dụ "Câu 3 – Phần I (đề gốc)". */
  title: string;
  /** Số ý Đúng/Sai theo cấu hình (để nhắc giáo viên). */
  trueFalseItems?: number;
  /** Ghi chú hiển thị đầu hộp thoại (vd: đang sửa từ một mã đề đã trộn). */
  note?: string;
  /** Nhãn tương ứng ở mã đề đang xem (labels[i] = nhãn của phương án/ý gốc thứ i), khi khác đề gốc. */
  shownLabels?: { code: string; labels: string[] };
  /** Kiểm hợp lệ bằng cùng luật khóa xuất; trả về danh sách lỗi (rỗng = hợp lệ). */
  validate: (draft: QuestionItem) => string[];
  onClose: () => void;
  onSave: (updated: QuestionItem, opts?: { shareFigure?: boolean }) => void;
  /** Các câu của đề: để gắn cùng ảnh cho mọi câu tham chiếu cùng hình (vd Hình 11.2) còn thiếu ảnh. */
  sameFigureCandidates?: QuestionItem[];
}

const OPTION_PREFIX = /^\s*(?:[A-D][.:)]\s*)+/u;
/** Tự luận gắn ý theo đặc tả: nhãn ý (a, b…) và phần dẫn (phần trước khối "a) …\nb) …" ở cuối). */
export interface EssayLink { labels: string[]; stem: string }

/**
 * Cắt đúng khối đuôi do applyEssayPlan dựng (`${nhãn}) ${essayParts[i].question}` nối "\n"),
 * nên ý nhiều dòng vẫn tách đúng. Không khớp khối → không tách (undefined), giữ nguyên nội dung.
 */
export function essayLinkOf(q: QuestionItem): EssayLink | undefined {
  const parts = q.essayParts ?? [];
  // Mỗi ý có thể gồm nhiều dòng barem liền nhau cùng nhãn (mẫu: 0,25 điểm/dòng)
  const groups = Array.isArray(q.rubric) ? rubricGroups(q.rubric) : [];
  if (!parts.length || groups.length !== parts.length) return undefined;
  const labels = groups.map((g) => g.step);
  if (labels.some((y) => !/^[a-zđ]$/iu.test(y))) return undefined;
  const block = labels.map((y, i) => `${y}) ${(parts[i]?.question ?? '').trim()}`).join('\n');
  const text = (q.question ?? '').trimEnd();
  if (text === block) return { labels, stem: '' };
  if (text.endsWith(`\n${block}`)) return { labels, stem: text.slice(0, text.length - block.length - 1) };
  return undefined;
}

/**
 * Chuẩn hóa bản nháp trước khi lưu: cắt khoảng trắng, chuẩn chữ cái đáp án.
 * Phương án hiển thị không kèm "A. "; nếu đề gốc ghi kèm tiền tố thì lưu lại đúng kiểu đó.
 */
export function normalizeDraft(
  draft: QuestionItem,
  kind: QuestionKind,
  keepPrefix: boolean,
  link?: EssayLink,
  partTexts: string[] = [],
  original?: QuestionItem
): QuestionItem {
  const next: QuestionItem = { ...draft, question: draft.question.trim() };
  if (kind === 'mcq') {
    next.options = LETTERS.map((letter, i) => {
      const text = (draft.options?.[i] ?? '').replace(OPTION_PREFIX, '').trim();
      return keepPrefix && text ? `${letter}. ${text}` : text;
    });
    const letter = String(draft.correctAnswer ?? '').trim().toUpperCase();
    next.correctAnswer = (LETTERS as readonly string[]).includes(letter) ? letter : '';
  } else if (kind === 'tf') {
    next.subItems = (draft.subItems ?? []).map((sub, i) => ({
      ...sub,
      label: SUB_LABELS[i],
      statement: sub.statement.trim(),
    }));
  } else if (kind === 'short') {
    next.correctAnswer = String(draft.correctAnswer ?? '').trim();
  } else if (kind === 'essay') {
    next.rubric = (draft.rubric ?? []).map((step) => ({ ...step, detail: step.detail.trim() }));
    if (link && original) {
      // Ghép lại nội dung câu = phần dẫn + các dòng "a) …"; đồng bộ essayParts; giữ nhãn và điểm ý theo đặc tả
      const texts = link.labels.map((_, i) => (partTexts[i] ?? '').trim());
      next.question = [next.question, ...link.labels.map((y, i) => `${y}) ${texts[i]}`)].filter(Boolean).join('\n');
      next.essayParts = (original.essayParts ?? []).map((part, i) => ({ ...part, question: texts[i] }));
      // Nhãn và điểm từng dòng không sửa tay được ở chế độ gắn ý (chỉ "Tách dòng" giữ nguyên tổng của ý)
      next.rubric = next.rubric.map((step) => {
        const y = (step.step ?? '').trim();
        if (!link.labels.includes(y)) return step;
        const body = step.detail.replace(/^\s*[a-zđ]\)\s*/iu, '');
        return { ...step, detail: `${y}) ${body}` };
      });
    }
  }
  return next;
}

export const EditQuestionModal: React.FC<EditQuestionModalProps> = ({
  question,
  title,
  trueFalseItems,
  note,
  shownLabels,
  validate,
  onClose,
  onSave,
  sameFigureCandidates,
}) => {
  const kind = questionKind(question);
  const keepPrefix = kind === 'mcq' && (question.options ?? []).some((o) => OPTION_PREFIX.test(o ?? ''));
  const [link] = useState(() => (kind === 'essay' ? essayLinkOf(question) : undefined));
  const [splitNote, setSplitNote] = useState('');
  const [partTexts, setPartTexts] = useState<string[]>(() => (question.essayParts ?? []).map((p) => p.question ?? ''));
  const [draft, setDraft] = useState<QuestionItem>(() => ({
    ...question,
    question: link ? link.stem : question.question,
    options: kind === 'mcq'
      ? LETTERS.map((_, i) => (question.options?.[i] ?? '').replace(OPTION_PREFIX, ''))
      : question.options,
    subItems: question.subItems?.map((sub) => ({ ...sub })),
    rubric: question.rubric?.map((step) => ({ ...step })),
    correctAnswer: question.correctAnswer ?? '',
  }));

  const normalized = useMemo(
    () => normalizeDraft(draft, kind, keepPrefix, link, partTexts, question),
    [draft, kind, keepPrefix, link, partTexts, question]
  );
  const shownBadge = (i: number) => (shownLabels?.labels[i] ? (
    <span
      className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900"
      title={`Ở Mã ${shownLabels.code} đang xem, mục này mang nhãn ${shownLabels.labels[i]}`}
    >
      Mã {shownLabels.code}: {shownLabels.labels[i]}
    </span>
  ) : null);
  const errors = useMemo(() => validate(normalized), [normalized, validate]);
  const draftLineIssues = useMemo(
    () => (kind === 'essay' ? rubricLineIssues({ ...question, rubric: draft.rubric }) : []),
    [kind, question, draft.rubric]
  );


  const set = (patch: Partial<QuestionItem>) => setDraft((prev) => ({ ...prev, ...patch }));

  const setOption = (idx: number, value: string) => {
    const options = [...(draft.options ?? [])];
    options[idx] = value;
    set({ options });
  };

  const setSub = (idx: number, patch: Partial<SubStatement>) => {
    const subItems = [...(draft.subItems ?? [])];
    subItems[idx] = { ...subItems[idx], ...patch };
    set({ subItems });
  };

  const addSub = () => {
    const subItems = [...(draft.subItems ?? [])];
    if (subItems.length >= 4) return;
    const label = SUB_LABELS[subItems.length];
    subItems.push({ id: `${question.id}_${label}_${Date.now().toString(36)}`, label, statement: '' });
    set({ subItems });
  };

  const removeSub = (idx: number) => set({ subItems: (draft.subItems ?? []).filter((_, i) => i !== idx) });

  const setStep = (idx: number, patch: Partial<RubricStep>) => {
    const rubric = [...(draft.rubric ?? [])];
    rubric[idx] = { ...rubric[idx], ...patch };
    set({ rubric });
  };

  const addStep = () => {
    const rubric = [...(draft.rubric ?? [])];
    rubric.push({ step: `Bước ${rubric.length + 1}`, point: 0.25, detail: '' });
    set({ rubric });
  };

  // Câu tự luận luôn cần ≥ 1 bước barem
  const removeStep = (idx: number) => {
    if ((draft.rubric?.length ?? 0) <= 1) return;
    set({ rubric: (draft.rubric ?? []).filter((_, i) => i !== idx) });
  };
  /** Tách dòng k×0,25 điểm thành k dòng 0,25 khi nội dung tự có đủ vế; không đủ → để giáo viên sửa (không bịa). */
  const splitStep = (idx: number) => {
    const rubric = [...(draft.rubric ?? [])];
    const pieces = splitRubricLine(rubric[idx]);
    if (!pieces) {
      setSplitNote(`Dòng ${idx + 1} không đủ vế để tách tự động (cần các ý ngăn bằng dấu ";" hoặc xuống dòng). Hãy sửa nội dung và điểm từng dòng.`);
      return;
    }
    rubric.splice(idx, 1, ...pieces);
    setSplitNote('');
    set({ rubric });
  };
  const toggleUnitless = (idx: number, on: boolean) =>
    setStep(idx, { unitlessConfirmed: on ? rubricLineFingerprint(draft.rubric?.[idx]?.detail) : undefined });
  const parsePoint = (value: string) => {
    const n = parseFloat(value.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  const rubricTotal = (draft.rubric ?? []).reduce((sum, step) => sum + cents(step.point), 0) / 100;
  const rubricMismatch = kind === 'essay' && (draft.rubric?.length ?? 0) > 0 && cents(rubricTotal) !== cents(question.score);

  // Ảnh vừa gắn cho câu có hình SGK → đề nghị gắn cùng ảnh cho các câu khác cùng hình chưa có ảnh
  const sameFigure = draft.material?.image?.dataUrl && draft.material.image.dataUrl !== question.material?.image?.dataUrl
    ? questionsMissingFigure(sameFigureCandidates ?? [], figureGroupKey(draft.material), question.id) : [];
  const [shareFigure, setShareFigure] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(normalized, { shareFigure: shareFigure && sameFigure.length > 0 });
  };

  const selectedLetter = String(draft.correctAnswer ?? '').trim().toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-question-title"
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-start justify-between border-b px-6 py-4">
          <div>
            <h3 id="edit-question-title" className="font-bold text-slate-800 text-lg">Sửa {title}</h3>
            <p className="text-xs text-slate-500">
              {KIND_LABEL[kind]} • Mức độ: {question.level || '—'} • Điểm: {fmt(question.score || 0)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {note && (
            <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">{note}</p>
          )}

          {/* Nội dung câu */}
          <div>
            <label htmlFor="edit-q-text" className="block text-xs font-semibold text-slate-700 mb-1">
              {link ? 'Phần dẫn của câu (các ý a), b)… sửa ở bên dưới)' : 'Nội dung câu hỏi (hỗ trợ LaTeX $...$)'}
            </label>
            <div className="mb-1.5">
              <MathToolbar onInsert={(snippet) => set({ question: `${draft.question} ${snippet}` })} />
            </div>
            <textarea
              id="edit-q-text"
              rows={kind === 'essay' ? 5 : 3}
              value={draft.question}
              onChange={(e) => set({ question: e.target.value })}
              className="w-full rounded-lg border border-slate-300 p-2 text-xs font-medium"
            />
          </div>

          {/* Tự luận gắn ý theo đặc tả: sửa riêng nội dung từng ý */}
          {link && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-700 mb-1">Các ý của câu (theo bản đặc tả)</legend>
              {link.labels.map((y, i) => (
                <div key={y + i} className="flex items-start gap-2">
                  <span className="w-6 pt-2 font-bold text-xs text-blue-700 text-center">{y})</span>
                  <textarea
                    rows={Math.max(1, (partTexts[i] ?? '').split('\n').length)}
                    aria-label={`Nội dung ý ${y}`}
                    value={partTexts[i] ?? ''}
                    onChange={(e) => setPartTexts((prev) => prev.map((t, j) => (j === i ? e.target.value : t)))}
                    className={`flex-1 rounded-lg border p-2 text-xs ${
                      (partTexts[i] ?? '').trim() ? 'border-slate-300' : 'border-rose-400 bg-rose-50'
                    }`}
                  />
                </div>
              ))}
            </fieldset>
          )}

          {/* Phần I: 4 phương án + đáp án */}
          {kind === 'mcq' && (
            <fieldset className="space-y-2">
              <legend className="block text-xs font-semibold text-slate-700 mb-1">
                4 phương án — chọn đáp án đúng
              </legend>
              {LETTERS.map((letter, idx) => (
                <div key={letter} className="flex items-center gap-2">
                  <span className="w-6 font-bold text-xs text-slate-700 text-center">{letter}.</span>
                  {shownBadge(idx)}
                  <input
                    type="text"
                    aria-label={`Phương án ${letter}`}
                    value={draft.options?.[idx] ?? ''}
                    onChange={(e) => setOption(idx, e.target.value)}
                    className={`flex-1 rounded-lg border p-2 text-xs ${
                      (draft.options?.[idx] ?? '').trim() ? 'border-slate-300' : 'border-rose-400 bg-rose-50'
                    }`}
                  />
                  <label
                    className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs cursor-pointer border ${
                      selectedLetter === letter
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                        : 'border-transparent text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="edit-correct-option"
                      aria-label={`Đáp án đúng ${letter}`}
                      checked={selectedLetter === letter}
                      onChange={() => set({ correctAnswer: letter })}
                    />
                    <span className="font-semibold">Đúng</span>
                  </label>
                </div>
              ))}
            </fieldset>
          )}

          {/* Phần II: các ý Đúng/Sai */}
          {kind === 'tf' && (
            <fieldset className="space-y-2">
              <div className="flex items-center justify-between">
                <legend className="text-xs font-semibold text-slate-700">
                  Các ý Đúng/Sai{trueFalseItems ? ` (cấu hình: ${trueFalseItems} ý)` : ''}
                </legend>
                {(draft.subItems?.length ?? 0) < 4 && (
                  <button
                    type="button"
                    onClick={addSub}
                    className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-semibold"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm ý</span>
                  </button>
                )}
              </div>
              {(draft.subItems ?? []).map((sub, idx) => {
                const explanationIssue = tfExplanationIssue([draft.passage, draft.question].filter(Boolean).join(' '), sub);
                return (
                <div key={sub.id || idx} className="space-y-1">
                <div
                  className={`flex items-center gap-2 rounded-lg border p-2.5 ${
                    typeof sub.isCorrect === 'boolean' ? 'border-slate-200 bg-slate-50' : 'border-rose-300 bg-rose-50'
                  }`}
                >
                  <span className="font-bold text-xs text-blue-700">{SUB_LABELS[idx]})</span>
                  {shownBadge(idx)}
                  <input
                    type="text"
                    aria-label={`Nội dung ý ${SUB_LABELS[idx]}`}
                    value={sub.statement}
                    onChange={(e) => setSub(idx, { statement: e.target.value })}
                    className="flex-1 rounded border border-slate-300 p-1.5 text-xs bg-white"
                  />
                  <label className="flex items-center gap-1 text-xs text-emerald-700 font-semibold cursor-pointer">
                    <input
                      type="radio"
                      name={`edit-sub-${idx}`}
                      aria-label={`Ý ${SUB_LABELS[idx]} Đúng`}
                      checked={sub.isCorrect === true}
                      onChange={() => setSub(idx, { isCorrect: true })}
                    />
                    <span>Đ</span>
                  </label>
                  <label className="flex items-center gap-1 text-xs text-rose-700 font-semibold cursor-pointer">
                    <input
                      type="radio"
                      name={`edit-sub-${idx}`}
                      aria-label={`Ý ${SUB_LABELS[idx]} Sai`}
                      checked={sub.isCorrect === false}
                      onChange={() => setSub(idx, { isCorrect: false })}
                    />
                    <span>S</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeSub(idx)}
                    aria-label={`Xóa ý ${SUB_LABELS[idx]}`}
                    className="p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <textarea
                  rows={2}
                  aria-label={`Giải thích ý ${SUB_LABELS[idx]}`}
                  placeholder="Hướng dẫn giải thích ngắn gọn (bắt buộc; ý có số liệu ghi phép tính, vd: W = m.g.h = 50.10.3,2 = 1600 J)"
                  value={sub.explanation ?? ''}
                  onChange={(e) => setSub(idx, { explanation: e.target.value })}
                  className={`ml-6 w-[calc(100%-1.5rem)] rounded border p-1.5 text-xs ${explanationIssue ? 'border-rose-400 bg-rose-50' : 'border-slate-300'}`}
                />
                {explanationIssue && (
                  <p className="ml-6 text-[11px] font-semibold text-rose-700">Ý {SUB_LABELS[idx]}: {explanationIssue}</p>
                )}
                </div>
                );
              })}
            </fieldset>
          )}

          {/* Phần III: đáp án ngắn */}
          {kind === 'short' && (
            <div>
              <label htmlFor="edit-short-answer" className="block text-xs font-semibold text-slate-700 mb-1">
                Đáp án (kết quả ngắn / số)
              </label>
              <input
                id="edit-short-answer"
                type="text"
                value={String(draft.correctAnswer ?? '')}
                onChange={(e) => set({ correctAnswer: e.target.value })}
                className={`w-full rounded-lg border p-2 text-xs font-bold text-emerald-800 ${
                  String(draft.correctAnswer ?? '').trim() ? 'border-slate-300' : 'border-rose-400 bg-rose-50'
                }`}
              />
            </div>
          )}

          {/* Phần III (Tự luận): barem */}
          {kind === 'essay' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Hướng dẫn chấm (barem)</span>
                {!link && (
                  <button
                    type="button"
                    onClick={addStep}
                    className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-semibold"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm bước</span>
                  </button>
                )}
              </div>
              {(draft.rubric ?? []).map((step, idx) => {
                const calc = checkCalcLine(step.detail);
                // Lý do khóa của chính dòng này (cùng luật với cổng xuất): điểm, công thức, thay số, kết quả, đơn vị
                const lineMessages = draftLineIssues.filter((i) => i.index === idx).map((i) => i.message.replace(/^dòng \d+ /u, ''));
                const needsUnit = calc.isCalc && calc.result && !calc.unit;
                const splittable = cents(step.point) > 25 && cents(step.point) % 25 === 0;
                return (
                <div key={idx} className="space-y-1">
                <div className="flex items-start gap-2">
                  <input
                    type="text"
                    aria-label={`Tên bước ${idx + 1}`}
                    value={step.step}
                    readOnly={!!link}
                    onChange={(e) => setStep(idx, { step: e.target.value })}
                    className={`w-20 rounded border border-slate-300 p-1.5 text-xs text-center font-bold ${link ? 'bg-slate-100' : ''}`}
                  />
                  <textarea
                    rows={2}
                    aria-label={`Nội dung bước ${idx + 1}`}
                    value={step.detail}
                    onChange={(e) => setStep(idx, { detail: e.target.value })}
                    className="flex-1 rounded border border-slate-300 p-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    aria-label={`Điểm bước ${idx + 1}`}
                    value={Number.isFinite(step.point) ? step.point : 0}
                    readOnly={!!link}
                    onChange={(e) => setStep(idx, { point: parsePoint(e.target.value) })}
                    className={`w-20 rounded border border-slate-300 p-1.5 text-xs text-center font-bold text-blue-700 ${link ? 'bg-slate-100' : ''}`}
                  />
                  {!link && (draft.rubric?.length ?? 0) > 1 ? (
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      aria-label={`Xóa bước ${idx + 1}`}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="w-[26px]" aria-hidden="true" />
                  )}
                </div>
                {(splittable || needsUnit || lineMessages.length > 0) && (
                  <div className="ml-[5.5rem] flex flex-wrap items-center gap-2 text-[11px]">
                    {lineMessages.length > 0 && (
                      <span role="alert" className="font-semibold text-rose-700">Dòng {idx + 1} bị khóa: {lineMessages.join('; ')}.</span>
                    )}
                    {splittable && (
                      <button
                        type="button"
                        onClick={() => splitStep(idx)}
                        className="rounded border border-blue-300 bg-white px-2 py-0.5 font-bold text-blue-700 hover:bg-blue-50"
                      >
                        Tách dòng
                      </button>
                    )}
                    {needsUnit && (
                      <label className="flex items-center gap-1 font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={isUnitlessConfirmed(step)}
                          onChange={(e) => toggleUnitless(idx, e.target.checked)}
                        />
                        <span>Kết quả dòng {idx + 1} là đại lượng không có đơn vị (tôi đã kiểm)</span>
                      </label>
                    )}
                  </div>
                )}
                </div>
                );
              })}
              {splitNote && <p className="text-[11px] font-semibold text-amber-800">{splitNote}</p>}
              <p className={`text-xs font-semibold ${rubricMismatch ? 'text-rose-700' : 'text-slate-600'}`}>
                Tổng barem: {fmt(rubricTotal)} / {fmt(question.score || 0)} điểm
                {rubricMismatch && ' — tổng barem khác điểm câu, nút xuất đề sẽ bị khóa.'}
              </p>
              {question.essayParts?.length && !link ? (
                <p className="text-[11px] font-semibold text-amber-800">
                  Nội dung câu không còn đúng khối “a) …, b) …” dựng từ bản đặc tả nên không tách được từng ý; hãy sửa trực tiếp trong nội dung câu (hoặc tạo lại câu).
                </p>
              ) : null}
              {question.essayParts?.length && link ? (
                <p className="text-[11px] text-slate-500">
                  Câu này gắn với các ý trong bản đặc tả: nhãn và điểm từng ý giữ cố định; nội dung ý sửa ở mục “Các ý của câu”.
                </p>
              ) : null}
            </div>
          )}

          <PrincipleFieldsEditor draft={draft} set={set} />

          {/* Lời giải */}
          <div>
            <label htmlFor="edit-q-explanation" className="block text-xs font-semibold text-slate-700 mb-1">
              Hướng dẫn giải / lời giải (không bắt buộc)
            </label>
            <textarea
              id="edit-q-explanation"
              rows={2}
              value={draft.explanation ?? ''}
              onChange={(e) => set({ explanation: e.target.value })}
              className="w-full rounded-lg border border-slate-300 p-2 text-xs"
            />
          </div>

          {/* Kết quả kiểm tra */}
          {errors.length > 0 ? (
            <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 space-y-1">
              <p className="font-bold flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" />
                Câu này còn thiếu/sai:
              </p>
              <ul className="list-disc pl-5">
                {errors.map((error) => <li key={error}>{error}</li>)}
              </ul>
              <p>Có thể lưu tạm, nhưng mọi nút xuất đề vẫn bị khóa cho đến khi sửa xong.</p>
            </div>
          ) : (
            <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              Câu này đã đủ đáp án hợp lệ và đạt 6 nguyên tắc ở mức câu.
            </p>
          )}

          {sameFigure.length > 0 && (
            <label data-testid="share-figure" className="flex items-start gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-900">
              <input type="checkbox" className="mt-0.5" checked={shareFigure} onChange={(e) => setShareFigure(e.target.checked)} />
              <span>
                Gắn cho mọi câu cùng {figureLabel(draft.material)} ({sameFigure.length} câu khác chưa có ảnh) — dùng chung ảnh này;
                khi xuất Word hình chỉ in một lần ở câu đầu tiên, các câu sau ghi "Xem {figureLabel(draft.material)} ở Câu …".
              </span>
            </label>
          )}

          <div className="border-t pt-4 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              className={`px-5 py-2 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 ${
                errors.length ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <Check className="h-4 w-4" />
              <span>{errors.length ? 'Lưu (còn thiếu, vẫn khóa xuất)' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditQuestionModal;
