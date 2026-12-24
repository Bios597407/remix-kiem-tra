import React, { useEffect, useMemo, useState } from 'react';
import type { CauItem, ChuDeItem } from '../types/exam';

interface PeriodsBarProps {
  chuDeList: ChuDeItem[];
  cauList: CauItem[];
  hasExam: boolean;
  onApply: (periods: Record<string, number>) => void;
}

const percent = (v: number) => `${String(Math.round(v * 1000) / 10).replace('.', ',')}%`;

/** Số tiết từng bài: căn cứ chia điểm trong ma trận. */
export const PeriodsBar: React.FC<PeriodsBarProps> = ({ chuDeList, cauList, hasExam, onApply }) => {
  const units = useMemo(() => chuDeList.flatMap((c) => c.noiDung), [chuDeList]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => setDraft({}), [chuDeList]);

  const value = (id: string, saved: number) => draft[id] ?? String(saved).replace('.', ',');
  const parsed = units.map((u) => Number(value(u.id, u.trongSo).replace(',', '.')));
  const valid = parsed.every((n) => Number.isFinite(n) && n > 0 && n <= 200);
  const changed = units.some((u, i) => parsed[i] !== u.trongSo);
  const sum = parsed.reduce((a, b) => a + b, 0);
  const total = cauList.reduce((s, c) => s + c.diem, 0);

  return (
    <section aria-label="Số tiết từng bài" className="no-print rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
      <h3 className="font-bold">Số tiết từng bài</h3>
      <p className="mb-2 text-xs text-slate-600">Điểm trong ma trận chia theo số tiết. Sửa số tiết rồi bấm Chia lại.</p>
      <ul className="space-y-1.5">
        {units.map((u, i) => (
          <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="flex min-w-0 flex-1 basis-72 items-center gap-3">
              <input
                inputMode="decimal"
                value={value(u.id, u.trongSo)}
                onChange={(e) => setDraft((d) => ({ ...d, [u.id]: e.target.value }))}
                aria-invalid={!(parsed[i] > 0)}
                className="w-16 shrink-0 rounded border border-slate-300 px-2 py-1.5 text-center tabular-nums aria-invalid:border-red-600"
              />
              <span className="min-w-0">{u.ten}</span>
            </label>
            <span className="text-xs tabular-nums text-slate-600">
              theo số tiết {valid ? percent(parsed[i] / sum) : '–'}; ma trận đang có {total ? percent(cauList.filter((c) => c.noiDungId === u.id).reduce((s, c) => s + c.diem, 0) / total) : '–'}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!changed || !valid}
          onClick={() => onApply(Object.fromEntries(units.map((u, i) => [u.id, parsed[i]])))}
          className="rounded bg-indigo-700 px-3 py-1.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          Chia lại
        </button>
        {!valid && <span className="text-red-700">Số tiết phải là số lớn hơn 0.</span>}
        {valid && changed && hasExam && <span>Chia lại thì đề hiện tại sẽ bị xóa và phải tạo lại.</span>}
      </div>
    </section>
  );
};

export default PeriodsBar;
