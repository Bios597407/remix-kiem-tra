import React from 'react';
import { ChuDeItem, CauItem, LuatConfig, NangLucItem } from '../types/exam';
import { getUnifiedMatrixSpecData } from '../utils/cv7991Engine';
import { MATRIX_LEVEL_LABELS, MATRIX_LEVELS, MATRIX_TYPES } from '../utils/matrixTemplate';
import { buildSpecTemplateModel } from '../utils/specTemplate';

const DEFAULT_LUAT: LuatConfig = {
  nlcCount: 12,
  nlcPrice: 0.25,
  dsCount: 4,
  dsSubItems: 4,
  dsPricePerSub: 0.25,
  tlnCount: 0,
  tlnPrice: 0.5,
  tlCount: 3,
  tlUnit: 'cau',
  tlPrice: 1.0,
  bietTarget: 4.0,
  hieuTarget: 3.0,
  vanDungTarget: 3.0,
  tolerance: 0,
};

export interface OfficialSpecificationTableProps {
  chuDeList?: ChuDeItem[];
  cauList?: CauItem[];
  luat?: LuatConfig;
  className?: string;
  activeCompetencies?: NangLucItem[];
  matrix?: any;
  specs?: any;
  config?: any;
}

export const OfficialSpecificationTable: React.FC<OfficialSpecificationTableProps> = ({
  chuDeList = [],
  cauList = [],
  luat,
  className = '',
  activeCompetencies,
  config,
}) => {
  const activeLuat = luat || config?.luat || DEFAULT_LUAT;

  const matrixData = getUnifiedMatrixSpecData(chuDeList, cauList, activeLuat, {
    activeCompetencies,
  });

  const model = buildSpecTemplateModel(matrixData, cauList, activeLuat, chuDeList, config ? {
    subject: config.subject,
    grade: config.grade,
    textbook: config.textbook,
    durationMinutes: config.durationMinutes,
    topicTitle: config.topicTitle,
    totalScore: config.totalScore,
  } : {});

  if (!chuDeList || chuDeList.length === 0 || chuDeList.every((c) => c.noiDung.length === 0)) {
    return (
      <div className={`p-8 text-center bg-slate-50 border-2 border-dashed border-slate-300 rounded-lg space-y-3 ${className}`}>
        <p className="text-sm font-semibold text-slate-700">Chưa có dữ liệu Bản đặc tả Đề kiểm tra</p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Vui lòng tải lên tài liệu học tập ở Bước 1 để hệ thống trích xuất Yêu cầu cần đạt và dựng Bản đặc tả tự động.
        </p>
      </div>
    );
  }

  const typeNames: Record<string, string> = {
    NLC: 'Nhiều lựa chọn', DS: 'Đúng – Sai', TLN: 'Trả lời ngắn', TL: 'Tự luận',
  };
  const levelShort = ['B', 'H', 'VD'];
  const bd = 'border border-black';
  const hd = `${bd} px-1 py-0.5 font-bold bg-[#D9E2F3] align-middle`;
  const tot = `${bd} px-1 py-0.5 font-bold bg-[#F2F2F2] align-middle`;

  const renderOutcomes = (outcomes: typeof model.topics[number]['rows'][number]['outcomes']) => outcomes.map((group) => (
    <div key={group.label}>
      <div className="font-bold">{group.label}:</div>
      {group.items.map((item, index) => (
        <div key={index} className="pl-3 -indent-3 mb-0.5">– {item}</div>
      ))}
    </div>
  ));

  return (
    <div className={`space-y-3 text-xs ${className}`} style={{ fontFamily: '"Times New Roman", Times, serif' }}>
      {/* Tiêu đề theo form chuẩn */}
      <div className="text-center space-y-0.5 text-slate-900">
        <div className="font-bold text-base uppercase tracking-wide">{model.title}</div>
        {config && <div className="text-[12px] whitespace-pre-wrap">{model.infoLine}</div>}
        <div className="text-[12px] italic">{model.basisLine}</div>
      </div>

      {/* Desktop Table View — 16 cột như mẫu */}
      <div className="hidden md:block overflow-x-auto bg-white">
        <table className="w-full text-center border-collapse border border-black text-slate-900 text-[11px] leading-tight">
          <colgroup>
            <col style={{ width: '2.6%' }} />
            <col style={{ width: '8.4%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '29.4%' }} />
            {Array.from({ length: 3 }).map((_, i) => <col key={`a${i}`} style={{ width: '4.2%' }} />)}
            {Array.from({ length: 3 }).map((_, i) => <col key={`b${i}`} style={{ width: '5.2%' }} />)}
            {Array.from({ length: 3 }).map((_, i) => <col key={`c${i}`} style={{ width: '3.2%' }} />)}
            {Array.from({ length: 3 }).map((_, i) => <col key={`d${i}`} style={{ width: '3.6%' }} />)}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={4} className={`${hd.replace('align-middle', 'align-bottom')}`}>TT</th>
              <th rowSpan={4} className={`${hd.replace('align-middle', 'align-bottom')}`}>Chủ đề/Chương</th>
              <th rowSpan={4} className={`${hd.replace('align-middle', 'align-bottom')}`}>Nội dung/đơn vị kiến thức</th>
              <th rowSpan={4} className={`${hd.replace('align-middle', 'align-bottom')}`}>Yêu cầu cần đạt</th>
              <th colSpan={12} className={hd}>Số câu hỏi ở các mức độ đánh giá</th>
            </tr>
            <tr>
              <th colSpan={9} className={hd}>TNKQ</th>
              <th colSpan={3} className={hd}>Tự luận</th>
            </tr>
            <tr>
              <th colSpan={3} className={`${hd} italic`}>Nhiều lựa chọn</th>
              <th colSpan={3} className={`${hd} italic`}>“Đúng – Sai”<sup>2</sup></th>
              <th colSpan={3} className={`${hd} italic`}>Trả lời ngắn<sup>3</sup></th>
              <th colSpan={3} className={hd} />
            </tr>
            <tr>
              {[0, 1, 2, 3].flatMap((group) => MATRIX_LEVEL_LABELS.map((label) => (
                <th key={`${group}-${label}`} className={hd}>{label}</th>
              )))}
            </tr>
          </thead>

          <tbody>
            {model.topics.flatMap((topic) => topic.rows.map((row, rowIndex) => (
              <tr key={`${topic.tt}-${rowIndex}`}>
                {rowIndex === 0 && (
                  <>
                    <td rowSpan={topic.rows.length} className={`${bd} px-1 py-0.5 align-middle`}>{topic.tt}</td>
                    <td rowSpan={topic.rows.length} className={`${bd} px-1 py-0.5 text-left align-middle`}>{topic.chuDeTen}</td>
                  </>
                )}
                <td className={`${bd} px-1 py-0.5 text-left align-middle`}>{row.noiDungTen}</td>
                <td className={`${bd} px-1.5 py-1 text-left align-top text-[10.5px] leading-snug`}>{renderOutcomes(row.outcomes)}</td>

                {MATRIX_TYPES.flatMap((type) => MATRIX_LEVELS.map((level) => {
                  const cell = row.cells[type][level];
                  return (
                    <td key={`${type}-${level}`} className={`${bd} px-0.5 py-0.5 align-middle`}>
                      {cell.count > 0 && (
                        <>
                          <div>{cell.countText}</div>
                          {cell.refLines.map((line) => (
                            <div key={line} className="text-[9px] italic leading-none">{line}</div>
                          ))}
                        </>
                      )}
                    </td>
                  );
                }))}
              </tr>
            )))}

            {/* Tổng số câu */}
            <tr>
              <td colSpan={4} className={`${tot} text-right`}>Tổng số câu</td>
              {MATRIX_TYPES.flatMap((type) => model.typeTotals[type].levelCounts.map((value, index) => (
                <td key={`count-${type}-${index}`} className={tot}>{value}</td>
              )))}
            </tr>

            {/* Tổng số điểm */}
            <tr>
              <td colSpan={4} className={`${tot} text-right`}>Tổng số điểm</td>
              {MATRIX_TYPES.map((type) => (
                <td key={`score-${type}`} colSpan={3} className={tot}>
                  {model.typeTotals[type].scoreText}
                  {model.typeTotals[type].scoreNote && <sup>{model.typeTotals[type].scoreNote}</sup>}
                </td>
              ))}
            </tr>

            {/* Tỉ lệ % */}
            <tr>
              <td colSpan={4} className={`${tot} text-right`}>Tỉ lệ %</td>
              {MATRIX_TYPES.map((type) => (
                <td key={`percent-${type}`} colSpan={3} className={tot}>{model.typeTotals[type].percentText}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile Card View — cùng nội dung với bảng */}
      <div className="block md:hidden space-y-3 font-sans">
        {model.topics.flatMap((topic) => topic.rows.map((row, rowIndex) => (
          <div key={`${topic.tt}-${rowIndex}`} className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs space-y-2.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
              <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-900 text-[11px] font-black flex items-center justify-center shrink-0">
                {topic.tt}
              </span>
              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tight block">{topic.chuDeTen}</span>
                <h4 className="text-xs font-bold text-slate-900 leading-snug">{row.noiDungTen}</h4>
              </div>
            </div>
            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-[11px] leading-relaxed text-slate-800">
              {renderOutcomes(row.outcomes)}
            </div>
            <div className="space-y-1 text-[11px] text-slate-700">
              {MATRIX_TYPES.map((type) => {
                const parts = MATRIX_LEVELS.map((level, index) => {
                  const cell = row.cells[type][level];
                  return cell.count ? `${levelShort[index]} ${cell.count} (${cell.refLines.join('; ')})` : '';
                }).filter(Boolean);
                return parts.length ? (
                  <div key={type}><span className="font-bold">{typeNames[type]}:</span> {parts.join(' · ')}</div>
                ) : null;
              })}
            </div>
          </div>
        )))}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] space-y-1">
          {MATRIX_TYPES.map((type) => (
            <div key={type}>
              <span className="font-bold">{typeNames[type]}:</span>{' '}
              {model.typeTotals[type].used
                ? `${model.typeTotals[type].scoreText} điểm · ${model.typeTotals[type].percentText}%`
                : 'Không dùng'}
            </div>
          ))}
        </div>
      </div>

      {/* Chú thích & cách ghi như mẫu */}
      <div className="text-[11px] leading-snug text-slate-900 space-y-0.5">
        {model.footnotes.map((note) => (
          <div key={note.mark}><sup>{note.mark}</sup> {note.text}</div>
        ))}
        <div className="italic">{model.writingNote}</div>
      </div>
    </div>
  );
};

export default OfficialSpecificationTable;
