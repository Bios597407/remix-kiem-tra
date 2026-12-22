import React, { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { MaterialChart, MaterialTable, QuestionContext, QuestionItem, QuestionMaterial } from '../types/exam';
import { CONTEXT_LABELS, MIN_IMAGE_SHORT_EDGE } from '../utils/examPrinciples';
import { compressImageFile } from '../utils/materialRender';
import { QuestionMaterialView } from './QuestionMaterialView';

/** Bảng: dòng đầu là tiêu đề cột, các dòng sau là số liệu; cột cách nhau bằng "|". */
export function tableToText(t?: MaterialTable): string {
  if (!t) return '';
  return [t.headers.join(' | '), ...t.rows.map((r) => r.join(' | '))].join('\n');
}
export function textToTable(text: string): MaterialTable | undefined {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return undefined;
  const cells = lines.map((l) => l.split('|').map((c) => c.trim()));
  return { headers: cells[0], rows: cells.slice(1) };
}
/** Đồ thị: mỗi dòng một dãy "Tên dãy: x1;y1 | x2;y2 | …" (số thập phân dùng dấu phẩy hoặc chấm). */
export function chartSeriesToText(c?: MaterialChart): string {
  if (!c) return '';
  return c.series.map((s) => `${s.name}: ${s.points.map(([x, y]) => `${String(x).replace('.', ',')};${String(y).replace('.', ',')}`).join(' | ')}`).join('\n');
}
export function textToChartSeries(text: string): MaterialChart['series'] {
  const num = (v: string) => Number(v.trim().replace(',', '.'));
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const colon = line.indexOf(':');
    const name = colon > 0 ? line.slice(0, colon).trim() : `Dãy ${i + 1}`;
    const body = colon > 0 ? line.slice(colon + 1) : line;
    const points = body.split('|').map((p) => p.split(';')).filter((p) => p.length === 2)
      .map(([x, y]) => [num(x), num(y)] as [number, number])
      .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    return { name, points };
  });
}

const CONTEXTS: QuestionContext[] = ['san_xuat', 'thi_nghiem', 'hien_tuong', 'thuc_te', 'ngu_lieu', 'ly_thuyet'];
const MATERIAL_TYPES: Array<{ id: QuestionMaterial['type'] | ''; label: string }> = [
  { id: '', label: 'Không có học liệu' },
  { id: 'bang', label: 'Bảng số liệu' },
  { id: 'do_thi', label: 'Đồ thị' },
  { id: 'hinh', label: 'Hình SGK (ảnh thật)' },
  { id: 'so_do', label: 'Sơ đồ SGK (ảnh thật)' },
];
const input = 'w-full rounded-lg border border-slate-300 p-2 text-xs';

/** Phần sửa nguồn SGK, bối cảnh, mở rộng, phân hóa và học liệu của câu (6 nguyên tắc). */
export const PrincipleFieldsEditor: React.FC<{
  draft: QuestionItem;
  set: (patch: Partial<QuestionItem>) => void;
}> = ({ draft, set }) => {
  const m = draft.material;
  const [tableText, setTableText] = useState(() => tableToText(m?.table));
  const [seriesText, setSeriesText] = useState(() => chartSeriesToText(m?.chart));
  const [imageError, setImageError] = useState('');
  const source = draft.source ?? { bai: '', trich: '' };
  const setSource = (patch: Partial<NonNullable<QuestionItem['source']>>) => set({ source: { ...source, ...patch } });
  const setMaterial = (patch: Partial<QuestionMaterial> | null) => {
    if (patch === null) return set({ material: undefined });
    set({ material: { type: 'bang', title: '', ...(m ?? {}), ...patch } as QuestionMaterial });
  };

  const onImage = async (file?: File) => {
    setImageError('');
    if (!file) return;
    try {
      const img = await compressImageFile(file);
      if (Math.min(img.width, img.height) < MIN_IMAGE_SHORT_EDGE) {
        setImageError(`Ảnh ${img.width}×${img.height}px quá nhỏ: cạnh ngắn cần ≥ ${MIN_IMAGE_SHORT_EDGE}px để in rõ.`);
      }
      setMaterial({ image: { dataUrl: img.dataUrl, width: img.width, height: img.height, name: file.name } });
    } catch (err) {
      setImageError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <fieldset className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3" data-testid="principle-fields">
      <legend className="px-1 text-xs font-bold text-indigo-900">Nguồn SGK, bối cảnh và học liệu (6 nguyên tắc – chỉ hiện ở bản giáo viên)</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-semibold text-slate-700">Tệp tài liệu
          <input className={input} value={source.taiLieu ?? ''} onChange={(e) => setSource({ taiLieu: e.target.value })} placeholder="tên tệp SGK đã tải" />
        </label>
        <label className="text-[11px] font-semibold text-slate-700">Bài
          <input className={input} value={source.bai} onChange={(e) => setSource({ bai: e.target.value })} placeholder="Bài 5. …" />
        </label>
        <label className="text-[11px] font-semibold text-slate-700">Mục
          <input className={input} value={source.muc ?? ''} onChange={(e) => setSource({ muc: e.target.value })} />
        </label>
        <label className="text-[11px] font-semibold text-slate-700">Hình / hoạt động / thí nghiệm
          <input className={input} value={source.thamChieu ?? ''} onChange={(e) => setSource({ thamChieu: e.target.value })} />
        </label>
      </div>
      <label className="block text-[11px] font-semibold text-slate-700">Đoạn trích nguyên văn từ tài liệu (≥ 8 từ, app tự dò trong tài liệu đã tải)
        <textarea rows={2} className={input} value={source.trich} onChange={(e) => setSource({ trich: e.target.value })} />
      </label>
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-700">
        <label className="flex items-center gap-1.5">Bối cảnh
          <select className="rounded-lg border border-slate-300 p-1.5 text-xs" value={draft.context ?? ''} onChange={(e) => set({ context: (e.target.value || undefined) as QuestionContext | undefined })}>
            <option value="">— chọn —</option>
            {CONTEXTS.map((c) => <option key={c} value={c}>{CONTEXT_LABELS[c]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={!!draft.isExtension} onChange={(e) => set({ isExtension: e.target.checked })} /> Câu mở rộng ngoài SGK
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={!!draft.highDifferentiation} onChange={(e) => set({ highDifferentiation: e.target.checked })} /> Câu vận dụng cao (phân hóa)
        </label>
      </div>
      {draft.highDifferentiation && (
        <label className="block text-[11px] font-semibold text-slate-700">Yêu cầu tư duy của câu phân hóa
          <textarea rows={2} className={input} value={draft.thinkingNote ?? ''} onChange={(e) => set({ thinkingNote: e.target.value })} />
        </label>
      )}

      <div className="space-y-2 border-t border-indigo-200 pt-2">
        <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">Học liệu
          <select
            className="rounded-lg border border-slate-300 p-1.5 text-xs"
            value={m?.type ?? ''}
            onChange={(e) => {
              const type = e.target.value as QuestionMaterial['type'] | '';
              if (!type) setMaterial(null);
              else setMaterial({ type, table: type === 'bang' ? textToTable(tableText) : undefined, chart: type === 'do_thi' ? { xLabel: m?.chart?.xLabel ?? '', yLabel: m?.chart?.yLabel ?? '', series: textToChartSeries(seriesText) } : undefined });
            }}
          >
            {MATERIAL_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        {m && (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-[11px] font-semibold text-slate-700">Tiêu đề học liệu
                <input className={input} value={m.title} onChange={(e) => setMaterial({ title: e.target.value })} />
              </label>
              <label className="text-[11px] font-semibold text-slate-700">Căn cứ (Bảng/Hình/thí nghiệm nào trong SGK)
                <input className={input} value={m.sourceNote ?? ''} onChange={(e) => setMaterial({ sourceNote: e.target.value })} />
              </label>
            </div>
            {m.type === 'bang' && (
              <label className="block text-[11px] font-semibold text-slate-700">Bảng (dòng đầu là tiêu đề cột; cột cách nhau bằng “|”)
                <textarea rows={4} className={`${input} font-mono`} value={tableText} onChange={(e) => { setTableText(e.target.value); setMaterial({ table: textToTable(e.target.value) }); }} />
              </label>
            )}
            {m.type === 'do_thi' && (
              <div className="space-y-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-[11px] font-semibold text-slate-700">Nhãn trục hoành
                    <input className={input} value={m.chart?.xLabel ?? ''} onChange={(e) => setMaterial({ chart: { xLabel: e.target.value, yLabel: m.chart?.yLabel ?? '', series: m.chart?.series ?? [] } })} />
                  </label>
                  <label className="text-[11px] font-semibold text-slate-700">Nhãn trục tung
                    <input className={input} value={m.chart?.yLabel ?? ''} onChange={(e) => setMaterial({ chart: { xLabel: m.chart?.xLabel ?? '', yLabel: e.target.value, series: m.chart?.series ?? [] } })} />
                  </label>
                </div>
                <label className="block text-[11px] font-semibold text-slate-700">Dãy số liệu (mỗi dòng: “Tên: x;y | x;y | …”)
                  <textarea rows={3} className={`${input} font-mono`} value={seriesText} onChange={(e) => { setSeriesText(e.target.value); setMaterial({ chart: { xLabel: m.chart?.xLabel ?? '', yLabel: m.chart?.yLabel ?? '', series: textToChartSeries(e.target.value) } }); }} />
                </label>
              </div>
            )}
            {(m.type === 'hinh' || m.type === 'so_do') && (
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-700">Tên hình trong SGK
                  <input className={input} value={m.figureRef ?? ''} onChange={(e) => setMaterial({ figureRef: e.target.value })} placeholder="Hình 5.2 SGK" />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-50">
                    <ImagePlus className="h-4 w-4" /> Tải ảnh thật (chụp/cắt từ SGK)
                    <input type="file" accept="image/png,image/jpeg" className="sr-only" data-testid="material-image-input" onChange={(e) => onImage(e.target.files?.[0])} />
                  </label>
                  {m.image && (
                    <button type="button" onClick={() => setMaterial({ image: undefined })} className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2 py-1.5 text-xs font-bold text-rose-700 cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" /> Bỏ ảnh
                    </button>
                  )}
                  <span className="text-[11px] text-slate-500">PNG/JPG, cạnh ngắn ≥ {MIN_IMAGE_SHORT_EDGE}px; app tự nén ≤ 450 KB. Không dùng ảnh do AI tạo.</span>
                </div>
                {imageError && <p className="text-[11px] font-semibold text-rose-700">{imageError}</p>}
              </div>
            )}
            <div className="rounded-lg border border-slate-200 bg-white p-2">
              <QuestionMaterialView material={m} teacher />
            </div>
          </>
        )}
      </div>
    </fieldset>
  );
};

export default PrincipleFieldsEditor;
