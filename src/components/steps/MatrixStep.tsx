import React from 'react';
import type { AuditCheckItem, CauItem, ChuDeItem, ExamConfig, GradeTabState } from '../../types/exam';
import OfficialMatrixTable from '../OfficialMatrixTable';
import { BlurInput, Stamp, Tick } from '../Shell';

const percent = (v: number) => `${String(Math.round(v * 1000) / 10).replace('.', ',')}%`;
const vn = (n: number) => String(n).replace('.', ',');

interface MatrixStepProps {
  config: ExamConfig;
  tab: GradeTabState;
  approved: boolean;
  checks: AuditCheckItem[];
  errors: AuditCheckItem[];
  locked: boolean;
  /** Không có khi giáo viên tự chốt vị trí từng câu. */
  onPeriods?: (periods: Record<string, number>) => void;
  onCau: (list: CauItem[]) => void;
}

export const MatrixStep: React.FC<MatrixStepProps> = ({ config, tab, approved, checks, errors, locked, onPeriods, onCau }) => {
  const units = tab.chuDeList.flatMap((c: ChuDeItem) => c.noiDung);
  const total = tab.cauList.reduce((s, c) => s + c.diem, 0) || 1;
  const setPeriod = (id: string, n: number) => onPeriods?.({ [id]: Math.max(0.5, Math.min(200, Math.round(n * 100) / 100)) });
  const setCau = (i: number, patch: Partial<CauItem>) => onCau(tab.cauList.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <main className="body two">
      <section className="card" aria-label="Số tiết từng bài">
        <h2>{onPeriods ? 'Số tiết từng bài' : 'Phần điểm từng bài'}</h2>
        <p className="hint">{onPeriods ? 'Đổi số tiết, ma trận chia lại ngay.' : 'Vị trí từng câu do Thầy/Cô tự ghi nên không chia theo số tiết.'}</p>
        <ul className="tiet">
          {units.map((u) => {
            const part = tab.cauList.filter((c) => c.noiDungId === u.id).reduce((s, c) => s + c.diem, 0) / total;
            return (
              <li key={u.id}>
                <b style={{ fontWeight: 600, lineHeight: 1.35 }}>{u.ten}</b>
                <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
                  {onPeriods && (
                    <div className="num">
                      <button type="button" disabled={locked || u.trongSo <= 1} aria-label={`Bớt một tiết ${u.ten}`} onClick={() => setPeriod(u.id, u.trongSo - 1)}>–</button>
                      <BlurInput inputMode="decimal" disabled={locked} aria-label={`Số tiết ${u.ten}`} value={vn(u.trongSo)}
                        onCommit={(v) => { const n = Number(v.replace(',', '.')); if (n > 0) setPeriod(u.id, n); }} />
                      <button type="button" disabled={locked} aria-label={`Thêm một tiết ${u.ten}`} onClick={() => setPeriod(u.id, u.trongSo + 1)}>+</button>
                    </div>
                  )}
                  <div style={{ flex: 1, display: 'grid', gap: 4 }}><span style={{ fontSize: '.875rem' }}><b>{percent(part)}</b> số điểm</span><div className="bar"><span style={{ width: percent(part).replace(',', '.') }} /></div></div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="stack">
        {(tab.unsolvableReason || errors.length > 0) && (
          <div className="warn" role="alert">
            <b>Chưa duyệt được ma trận.</b>
            <ul>{tab.unsolvableReason && <li>{tab.unsolvableReason}</li>}{errors.map((c) => <li key={c.id}>{c.ten}: {c.details}</li>)}</ul>
          </div>
        )}
        <section className={`sheet${approved ? ' stamped' : ''}`} aria-label="Ma trận đề kiểm tra">
          {approved && <Stamp date={tab.matrixApprovedAt} />}
          <p className="hint phone" style={{ marginBottom: 8 }}>Kéo ngang để xem hết bảng.</p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Bảng ma trận, kéo ngang được">
            <div style={{ minWidth: 820 }}><OfficialMatrixTable config={config} chuDeList={tab.chuDeList} cauList={tab.cauList} luat={tab.luat} /></div>
          </div>
        </section>
        <section className="card">
          <details>
            <summary>Sửa dạng, mức, điểm từng câu ({tab.cauList.length} câu/ý)</summary>
            <p className="hint" style={{ marginBottom: 8 }}>Sửa ở đây thì ma trận và đặc tả tính lại ngay, phải duyệt lại.</p>
            <div className="scroll">
              <table className="tbl" style={{ minWidth: 640 }}>
                <thead><tr><th>Câu</th><th>Dạng</th><th>Mức</th><th>Điểm</th><th>Yêu cầu</th><th>Nguồn</th></tr></thead>
                <tbody>
                  {tab.cauList.map((c, i) => (
                    <tr key={c.id}>
                      <td><b>{c.id}</b></td>
                      <td><select className="box" aria-label={`Dạng ${c.id}`} disabled={locked} value={c.dang} onChange={(e) => setCau(i, { dang: e.target.value as CauItem['dang'] })}>
                        <option value="NLC">Nhiều lựa chọn</option><option value="DS">Đúng – Sai</option><option value="TLN">Trả lời ngắn</option><option value="TL">Tự luận</option></select></td>
                      <td><select className="box" aria-label={`Mức ${c.id}`} disabled={locked} value={c.muc} onChange={(e) => setCau(i, { muc: e.target.value as CauItem['muc'] })}>
                        <option value="Biet">Biết</option><option value="Hieu">Hiểu</option><option value="VanDung">Vận dụng</option></select></td>
                      <td style={{ width: 84 }}><BlurInput className="box" aria-label={`Điểm ${c.id}`} disabled={locked} inputMode="decimal" value={vn(c.diem)} onCommit={(v) => { const n = Number(v.replace(',', '.')); if (n >= 0) setCau(i, { diem: n }); }} /></td>
                      <td>{c.maYCCD?.join(', ') || '–'}</td>
                      <td><BlurInput className="box" aria-label={`Nguồn ${c.id}`} disabled={locked} value={c.nguon ?? ''} onCommit={(v) => setCau(i, { nguon: v })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>Kết quả kiểm tra ma trận ({checks.filter((c) => c.passed).length}/{checks.length} mục đạt)</summary>
            <ul className="list">
              {checks.map((c) => <li key={c.id} className="mark"><Tick bad={!c.passed} size={18} /><span><b>{c.id}. {c.ten}</b><br />{c.details}<br /><span className="hint">{c.formula}. {c.sourceLabel}.</span></span></li>)}
            </ul>
          </details>
        </section>
      </div>
    </main>
  );
};

export default MatrixStep;
