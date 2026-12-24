import React, { useState } from 'react';
import type { ExamConfig, GradeTabState } from '../../types/exam';
import { LEVELS, LEVEL_NAMES, TYPES, yccdItemsAt } from '../../utils/examPlan';
import { codes } from '../../utils/hoSoMau';
import OfficialSpecificationTable from '../OfficialSpecificationTable';
import { Seg, Stamp } from '../Shell';

export const SpecStep: React.FC<{ config: ExamConfig; tab: GradeTabState; approved: boolean }> = ({ config, tab, approved }) => {
  const [view, setView] = useState('list');
  const parts = TYPES.filter((type) => tab.cauList.some((c) => c.dang === type));
  const where = (list: GradeTabState['cauList']) => parts.map((type, i) => {
    const mine = list.filter((c) => c.dang === type);
    return mine.length ? `Phần ${['I', 'II', 'III', 'IV'][i]}: ${codes(type, mine).join('; ')}` : '';
  }).filter(Boolean);
  return (
    <main className={`body${view === 'list' ? ' slim' : ''}`}>
      <section className="sheet" aria-label="Bản đặc tả">
        {approved && <Stamp date={tab.specApprovedAt} />}
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Bản đặc tả</h2>
        <p className="hint" style={{ margin: '2px 0 12px' }}>Mỗi yêu cầu cần đạt được hỏi ở câu nào. Vị trí câu lấy từ ma trận đã duyệt.</p>
        <Seg label="Cách xem" value={view} options={[['list', 'Theo từng bài'], ['print', 'Bản in theo mẫu']]} onChange={setView} />
        {view === 'print' ? (
          <div className="scroll" tabIndex={0} role="region" aria-label="Bản đặc tả theo mẫu, kéo ngang được" style={{ marginTop: 18 }}>
            <div style={{ minWidth: 860 }}><OfficialSpecificationTable config={config} chuDeList={tab.chuDeList} cauList={tab.cauList} luat={tab.luat} /></div>
          </div>
        ) : tab.chuDeList.flatMap((topic) => topic.noiDung).map((unit) => (
          <div key={unit.id} style={{ marginTop: 26 }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, paddingBottom: 10 }}>{unit.ten}</h3>
            {LEVELS.map((level) => {
              const list = tab.cauList.filter((c) => c.noiDungId === unit.id && c.muc === level);
              const items = list.length ? yccdItemsAt(unit, level, list) : [];
              return (
                <div key={level} className="spec">
                  <span><span className={`lv ${level}`}>{LEVEL_NAMES[level]}</span></span>
                  {list.length === 0 ? <p className="hint">Không đánh giá ở nội dung này.</p>
                    : items.length === 0 ? <p style={{ color: 'var(--red)' }}>Chưa nhập yêu cầu cần đạt cho mức này.</p>
                      : <ul>{items.map((y) => <li key={y.ma}>{y.noiDung}</li>)}</ul>}
                  <div style={{ fontWeight: 600 }}>{where(list).map((w) => <p key={w}>{w}</p>)}</div>
                </div>
              );
            })}
          </div>
        ))}
      </section>
    </main>
  );
};

export default SpecStep;
