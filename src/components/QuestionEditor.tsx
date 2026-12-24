import React, { useState } from 'react';
import type { QuestionItem } from '../types/exam';

interface QuestionEditorProps {
  question: QuestionItem;
  notice?: string;
  /** Trả về lời báo lỗi nếu câu chưa dùng được. */
  onSave: (q: QuestionItem) => string | undefined;
  onCancel: () => void;
}

/** Sửa một câu ngay trong đề. Dạng, bài, mức và điểm của câu do ma trận quyết định nên không sửa ở đây. */
export const QuestionEditor: React.FC<QuestionEditorProps> = ({ question, notice, onSave, onCancel }) => {
  const [q, setQ] = useState(question);
  const [error, setError] = useState(notice);
  const at = <T,>(list: T[] | undefined, i: number, patch: Partial<T>) => (list ?? []).map((x, k) => (k === i ? { ...x, ...patch } : x));
  return (
    <form className="edit" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); setError(onSave(q)); }}>
      {error && <p className="warn" role="alert">{error}</p>}
      <label className="fld">{q.essayParts?.length ? 'Dữ kiện chung' : 'Nội dung câu hỏi'}
        <textarea rows={4} autoFocus value={q.question} onChange={(e) => setQ({ ...q, question: e.target.value })} />
        <small>Công thức ghi giữa hai dấu $, ví dụ $x^2$.</small>
      </label>
      {q.type === 'mcq_single' && (
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
          <legend className="hint">Chọn ô tròn ở phương án đúng</legend>
          {['A', 'B', 'C', 'D'].map((letter, i) => (
            <div key={letter} className="row tf" style={{ flexWrap: 'nowrap' }}>
              <label className="chk"><input type="radio" name={`dung-${q.id}`} checked={q.correctAnswer === letter} onChange={() => setQ({ ...q, correctAnswer: letter })} aria-label={`${letter} là đáp án đúng`} /><b>{letter}</b></label>
              <input className="box" aria-label={`Phương án ${letter}`} value={q.options?.[i] ?? ''} onChange={(e) => setQ({ ...q, options: ['A', 'B', 'C', 'D'].map((_, k) => (k === i ? e.target.value : q.options?.[k] ?? '')) })} />
            </div>
          ))}
        </fieldset>
      )}
      {q.type === 'true_false_group' && q.subItems?.map((s, i) => (
        <div key={s.label} className="fld">
          <label className="fld">Ý {s.label}<textarea rows={2} value={s.statement} onChange={(e) => setQ({ ...q, subItems: at(q.subItems, i, { statement: e.target.value }) })} /></label>
          <div className="row tf">
            {[true, false].map((v) => <label key={String(v)} className="chk"><input type="radio" name={`ds-${q.id}-${s.label}`} checked={s.isCorrect === v} onChange={() => setQ({ ...q, subItems: at(q.subItems, i, { isCorrect: v }) })} />{v ? 'Đúng' : 'Sai'}</label>)}
            <input className="box grow" aria-label={`Giải thích ý ${s.label}`} placeholder="Giải thích" value={s.explanation ?? ''} onChange={(e) => setQ({ ...q, subItems: at(q.subItems, i, { explanation: e.target.value }) })} />
          </div>
        </div>
      ))}
      {q.type === 'short_answer' && <label className="fld">Đáp án<input value={String(q.correctAnswer)} onChange={(e) => setQ({ ...q, correctAnswer: e.target.value })} /></label>}
      {q.type === 'essay' && (q.essayParts?.length
        ? q.essayParts.map((p, i) => (
          <div key={p.positionId} className="stack" style={{ gap: 8 }}>
            <label className="fld">Ý {'abcd'[i]}, câu hỏi<textarea rows={2} value={p.question} onChange={(e) => setQ({ ...q, essayParts: at(q.essayParts, i, { question: e.target.value }) })} /></label>
            <label className="fld">Ý {'abcd'[i]}, đáp án và cách chấm<textarea rows={3} value={p.answer} onChange={(e) => setQ({ ...q, essayParts: at(q.essayParts, i, { answer: e.target.value }) })} /></label>
          </div>
        ))
        : q.rubric?.map((r, i) => (
          <label key={i} className="fld">Cách chấm {i + 1} ({String(r.point).replace('.', ',')} điểm)<textarea rows={2} value={r.detail} onChange={(e) => setQ({ ...q, rubric: at(q.rubric, i, { detail: e.target.value }) })} /></label>
        )))}
      {!q.essayParts?.length && <label className="fld">Lời giải<textarea rows={3} value={q.explanation} onChange={(e) => setQ({ ...q, explanation: e.target.value })} /></label>}
      <div className="row"><button type="submit" className="go">Lưu câu</button><button type="button" className="btn" onClick={onCancel}>Bỏ sửa</button></div>
    </form>
  );
};

export default QuestionEditor;
