import React from 'react';
import { ChuDeItem, CauItem, LuatConfig, NangLucItem } from '../types/exam';
import { getUnifiedMatrixSpecData } from '../utils/cv7991Engine';
import {
  buildMatrixTemplateModel, formatMatrixPercent, formatMatrixScore, MATRIX_LEVEL_LABELS, MATRIX_LEVELS, MATRIX_TYPES,
} from '../utils/matrixTemplate';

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

export interface OfficialMatrixTableProps {
  chuDeList?: ChuDeItem[];
  cauList?: CauItem[];
  luat?: LuatConfig;
  className?: string;
  activeCompetencies?: NangLucItem[];
  matrix?: any;
  config?: any;
}

export const OfficialMatrixTable: React.FC<OfficialMatrixTableProps> = ({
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

  const model = buildMatrixTemplateModel(matrixData, cauList, activeLuat, chuDeList, config ? {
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
        <p className="text-sm font-semibold text-slate-700">Chưa có dữ liệu Ma trận Đề kiểm tra</p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Vui lòng tải lên tài liệu học tập ở Bước 1 hoặc chọn cấu trúc tham số để hệ thống tự động sinh Ma trận đề thi.
        </p>
      </div>
    );
  }

  const typeNames: Record<string, string> = {
    NLC: 'Nhiều lựa chọn', DS: 'Đúng – Sai', TLN: 'Trả lời ngắn', TL: 'Tự luận',
  };
  const levelShort = ['B', 'H', 'VD'];
  const bd = 'border border-black';
  const hdBase = `${bd} px-1 py-0.5 font-bold bg-[#D9E2F3]`;
  const hd = `${hdBase} align-middle`;
  const tot = `${bd} px-1 py-0.5 font-bold bg-[#F2F2F2] align-middle`;

  return (
    <div className={`space-y-3 text-xs ${className}`} style={{ fontFamily: '"Times New Roman", Times, serif' }}>
      {/* Tiêu đề theo form chuẩn */}
      <div className="text-center space-y-0.5 text-slate-900">
        <div className="font-bold text-base uppercase tracking-wide">{model.title}</div>
        {config && <div className="text-[12px] whitespace-pre-wrap">{model.infoLine}</div>}
        <div className="text-[12px] italic">{model.frameLine}</div>
      </div>

      {/* Desktop Table View — 19 cột như mẫu */}
      <div className="hidden md:block overflow-x-auto bg-white">
        <table className="w-full text-center border-collapse border border-black text-slate-900 text-[11px] leading-tight">
          <colgroup>
            <col style={{ width: '2.6%' }} />
            <col style={{ width: '9.7%' }} />
            <col style={{ width: '12.2%' }} />
            {Array.from({ length: 6 }).map((_, i) => <col key={`a${i}`} style={{ width: '5.1%' }} />)}
            {Array.from({ length: 3 }).map((_, i) => <col key={`b${i}`} style={{ width: '3.75%' }} />)}
            {Array.from({ length: 3 }).map((_, i) => <col key={`c${i}`} style={{ width: '5.1%' }} />)}
            {Array.from({ length: 4 }).map((_, i) => <col key={`d${i}`} style={{ width: '4.55%' }} />)}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={4} className={`${hdBase} align-bottom`}>TT</th>
              <th rowSpan={4} className={`${hdBase} align-bottom`}>Chủ đề/Chương</th>
              <th rowSpan={4} className={`${hdBase} align-bottom`}>Nội dung/đơn vị kiến thức</th>
              <th colSpan={12} className={hd}>Mức độ đánh giá</th>
              <th colSpan={3} className={hd}>Tổng</th>
              <th rowSpan={4} className={`${hdBase} align-top`}>Tỉ lệ % điểm</th>
            </tr>
            <tr>
              <th colSpan={9} className={hd}>TNKQ</th>
              <th colSpan={3} className={hd}>Tự luận</th>
              <th colSpan={3} rowSpan={2} className={hd} />
            </tr>
            <tr>
              <th colSpan={3} className={`${hd} italic`}>Nhiều lựa chọn</th>
              <th colSpan={3} className={`${hd} italic`}>“Đúng – Sai”<sup>2</sup></th>
              <th colSpan={3} className={`${hd} italic`}>Trả lời ngắn<sup>3</sup></th>
              <th colSpan={3} className={hd} />
            </tr>
            <tr>
              {[0, 1, 2, 3, 4].flatMap((group) => MATRIX_LEVEL_LABELS.map((label) => (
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
                    <td rowSpan={topic.rows.length} className={`${bd} px-1 py-0.5 text-left align-top`}>{topic.chuDeTen}</td>
                  </>
                )}
                <td className={`${bd} px-1 py-0.5 text-left align-middle`}>{row.noiDungTen}</td>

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

                {row.levelScores.map((value, index) => (
                  <td key={`score-${index}`} className={`${bd} px-1 py-0.5 font-bold align-middle`}>{value}</td>
                ))}
                <td className={`${bd} px-1 py-0.5 font-bold align-middle`}>{row.percent}</td>
              </tr>
            )))}

            {/* Tổng số câu */}
            <tr>
              <td colSpan={3} className={`${tot} text-right`}>Tổng số câu</td>
              {MATRIX_TYPES.flatMap((type) => model.typeTotals[type].levelCounts.map((value, index) => (
                <td key={`count-${type}-${index}`} className={tot}>{value}</td>
              )))}
              {model.levelCountTotals.map((value, index) => (
                <td key={`count-level-${index}`} className={tot}>{value}</td>
              ))}
              <td className={`${bd} bg-[#BFBFBF]`} />
            </tr>

            {/* Tổng số điểm */}
            <tr>
              <td colSpan={3} className={`${tot} text-right`}>Tổng số điểm</td>
              {MATRIX_TYPES.map((type) => (
                <td key={`score-${type}`} colSpan={3} className={tot}>
                  {model.typeTotals[type].scoreText}
                  {model.typeTotals[type].scoreNote && <sup>{model.typeTotals[type].scoreNote}</sup>}
                </td>
              ))}
              {model.levelScoreTotals.map((value, index) => (
                <td key={`score-level-${index}`} className={tot}>{value}</td>
              ))}
              <td className={`${bd} bg-[#BFBFBF]`} />
            </tr>

            {/* Tỉ lệ % */}
            <tr>
              <td colSpan={3} className={`${tot} text-right`}>Tỉ lệ %</td>
              {MATRIX_TYPES.map((type) => (
                <td key={`percent-${type}`} colSpan={3} className={tot}>{model.typeTotals[type].percentText}</td>
              ))}
              {model.levelPercentTotals.map((value, index) => (
                <td key={`percent-level-${index}`} className={tot}>{value}</td>
              ))}
              <td className={`${bd} bg-[#BFBFBF]`} />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile Card View — cùng số liệu với bảng (Tổng = điểm theo mức) */}
      <div className="block md:hidden space-y-3 font-sans">
        {model.topics.flatMap((topic) => topic.rows.map((row, rowIndex) => (
          <div key={`${topic.tt}-${rowIndex}`} className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs space-y-2.5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-900 text-[11px] font-black flex items-center justify-center shrink-0">
                  {topic.tt}
                </span>
                <div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tight block">{topic.chuDeTen}</span>
                  <h4 className="text-xs font-bold text-slate-900 leading-snug">{row.noiDungTen}</h4>
                </div>
              </div>
              <span className="text-xs font-black bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md shrink-0">{row.percent}%</span>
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

            <div className="grid grid-cols-3 gap-1.5 text-[11px] text-center pt-1">
              {MATRIX_LEVEL_LABELS.map((label, index) => (
                <div key={label} className="bg-slate-50 border border-slate-200 rounded-lg p-1.5">
                  <span className="block text-[10px] text-slate-500 font-bold uppercase">{label}</span>
                  <span className="font-extrabold text-slate-800">{row.levelScores[index] ? `${row.levelScores[index]} đ` : '–'}</span>
                </div>
              ))}
            </div>
          </div>
        )))}

        <div className="bg-slate-900 text-white rounded-xl p-4 shadow-md space-y-2">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="font-bold text-xs uppercase tracking-wider text-slate-300">Tổng đề kiểm tra</span>
            <span className="font-black text-sm text-emerald-400">{formatMatrixPercent(matrixData.grandTotalScore * 10)}%</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs pt-1">
            {MATRIX_LEVEL_LABELS.map((label, index) => (
              <div key={label} className="bg-slate-800/80 p-2 rounded-lg">
                <span className="text-[10px] text-slate-400 font-bold block">{label}</span>
                <span className="font-black text-white text-sm">{model.levelScoreTotals[index]} đ</span>
                <span className="block text-[10px] text-slate-400">{model.levelCountTotals[index] || 0} câu/ý · {model.levelPercentTotals[index]}%</span>
              </div>
            ))}
          </div>
          <div className="text-[10px] text-slate-400">Tổng số câu/ý: {matrixData.grandTotalCount} · Tổng điểm: {formatMatrixScore(matrixData.grandTotalScore)}</div>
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

export default OfficialMatrixTable;
