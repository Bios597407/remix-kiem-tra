import React from 'react';
import { ImageOff } from 'lucide-react';
import { MaterialChart, QuestionMaterial, QuestionItem } from '../types/exam';
import { CHART_DASHES, CHART_MARKERS, chartGeometry, formatTick } from '../utils/materialRender';
import { CONTEXT_LABELS } from '../utils/examPrinciples';

const PREFIX: Record<QuestionMaterial['type'], string> = { bang: 'Bảng', do_thi: 'Đồ thị', hinh: 'Hình', so_do: 'Sơ đồ' };

function Marker({ kind, x, y }: { kind: (typeof CHART_MARKERS)[number]; x: number; y: number }) {
  if (kind === 'circle') return <circle cx={x} cy={y} r={3} fill="#000" />;
  if (kind === 'square') return <rect x={x - 3} y={y - 3} width={6} height={6} fill="#000" />;
  if (kind === 'triangle') return <polygon points={`${x},${y - 3.5} ${x + 3.5},${y + 3} ${x - 3.5},${y + 3}`} fill="#000" />;
  return <polygon points={`${x},${y - 4} ${x + 4},${y} ${x},${y + 4} ${x - 4},${y}`} fill="#000" />;
}

export const ChartSvg: React.FC<{ chart: MaterialChart; title?: string }> = ({ chart, title }) => {
  const g = chartGeometry(chart);
  return (
    <svg
      viewBox={`0 0 ${g.width} ${g.height}`}
      role="img"
      aria-label={title ? `Đồ thị: ${title}` : 'Đồ thị'}
      className="w-full max-w-[520px] h-auto bg-white"
      style={{ fontFamily: '"Times New Roman", serif' }}
    >
      {g.yTicks.map((t) => (
        <g key={`y${t}`}>
          <line x1={g.left} x2={g.right} y1={g.y(t)} y2={g.y(t)} stroke="#d4d4d4" strokeWidth={0.6} />
          <text x={g.left - 6} y={g.y(t)} textAnchor="end" dominantBaseline="middle" fontSize={11}>{formatTick(t)}</text>
        </g>
      ))}
      {g.xTicks.map((t) => (
        <text key={`x${t}`} x={g.x(t)} y={g.bottom + 15} textAnchor="middle" fontSize={11}>{formatTick(t)}</text>
      ))}
      <polyline points={`${g.left},${g.top - 6} ${g.left},${g.bottom} ${g.right + 6},${g.bottom}`} fill="none" stroke="#000" strokeWidth={1.2} />
      <text x={(g.left + g.right) / 2} y={g.height - 8} textAnchor="middle" fontSize={12}>{chart.xLabel}</text>
      <text x={14} y={(g.top + g.bottom) / 2} textAnchor="middle" fontSize={12} transform={`rotate(-90 14 ${(g.top + g.bottom) / 2})`}>{chart.yLabel}</text>
      {chart.series.map((s, i) => (
        <g key={s.name + i}>
          <polyline
            points={s.points.map(([x, y]) => `${g.x(x)},${g.y(y)}`).join(' ')}
            fill="none"
            stroke="#000"
            strokeWidth={1.6}
            strokeDasharray={CHART_DASHES[i % CHART_DASHES.length].join(' ') || undefined}
          />
          {s.points.map(([x, y], j) => <Marker key={j} kind={CHART_MARKERS[i % CHART_MARKERS.length]} x={g.x(x)} y={g.y(y)} />)}
          {chart.series.length > 1 && (
            <g>
              <line x1={g.left + 8 + i * 130} x2={g.left + 32 + i * 130} y1={14} y2={14} stroke="#000" strokeWidth={1.6}
                strokeDasharray={CHART_DASHES[i % CHART_DASHES.length].join(' ') || undefined} />
              <Marker kind={CHART_MARKERS[i % CHART_MARKERS.length]} x={g.left + 20 + i * 130} y={14} />
              <text x={g.left + 38 + i * 130} y={14} dominantBaseline="middle" fontSize={11}>{s.name}</text>
            </g>
          )}
        </g>
      ))}
    </svg>
  );
};

/** Học liệu của câu: bảng thật, đồ thị SVG, ảnh hình SGK do giáo viên gắn. */
export const QuestionMaterialView: React.FC<{ material?: QuestionMaterial; teacher?: boolean }> = ({ material, teacher }) => {
  if (!material) return null;
  const caption = `${PREFIX[material.type]}${material.title ? `: ${material.title}` : ''}`;
  return (
    <figure className="my-2 flex flex-col items-center gap-1" data-material={material.type}>
      {material.type === 'bang' && material.table && (
        <table className="border-collapse text-xs font-exam">
          <thead>
            <tr>{material.table.headers.map((h, i) => <th key={i} className="border border-slate-800 px-2 py-1 font-bold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {material.table.rows.map((r, i) => (
              <tr key={i}>{material.table!.headers.map((_, j) => <td key={j} className="border border-slate-800 px-2 py-1 text-center">{r[j] ?? ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
      {material.type === 'do_thi' && material.chart && <ChartSvg chart={material.chart} title={material.title} />}
      {(material.type === 'hinh' || material.type === 'so_do') && (
        material.image?.dataUrl ? (
          <>
            <img src={material.image.dataUrl} alt={material.title || material.figureRef || 'Hình SGK'} className="max-w-full max-h-80 object-contain" />
            {/cắt tự động/.test(material.image.name ?? '') && (
              <span data-testid="auto-cropped" className="no-print text-[11px] font-semibold text-amber-800">Ảnh {material.image.name?.replace(/^.*?\(|\)$/g, '')}</span>
            )}
          </>
        ) : (
          <div className="no-print flex items-center gap-2 rounded-lg border-2 border-dashed border-rose-400 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            <ImageOff className="h-4 w-4" />
            <span>Chưa gắn ảnh {material.figureRef || 'hình SGK'} — mở “Sửa” để tải ảnh thật lên</span>
          </div>
        )
      )}
      <figcaption className="text-xs italic font-semibold">{caption}</figcaption>
      {teacher && material.sourceNote && (
        <span className="no-print text-[11px] text-slate-500 italic">Căn cứ: {material.sourceNote}</span>
      )}
    </figure>
  );
};

/** Dòng nguồn SGK / bối cảnh / nhãn mở rộng — chỉ hiện trên giao diện giáo viên, không in ra đề học sinh. */
export const QuestionSourceNote: React.FC<{ question: QuestionItem }> = ({ question: q }) => {
  const s = q.source;
  return (
    <div className="no-print mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-sans text-slate-600" data-teacher-only>
      {q.isExtension && <span className="rounded bg-violet-100 px-1.5 py-0.5 font-bold text-violet-800">Mở rộng</span>}
      {q.highDifferentiation && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">Vận dụng cao</span>}
      {q.context && <span className="rounded bg-slate-100 px-1.5 py-0.5">{CONTEXT_LABELS[q.context]}</span>}
      <span className="truncate max-w-full" title={s?.trich}>
        Nguồn: {s ? [s.taiLieu, s.bai, s.muc, s.thamChieu].filter(Boolean).join(' – ') : <em className="text-rose-700">chưa có</em>}
        {s?.trich && <> · “{s.trich.length > 90 ? `${s.trich.slice(0, 90)}…` : s.trich}”</>}
      </span>
    </div>
  );
};

export default QuestionMaterialView;
