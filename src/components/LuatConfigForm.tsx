import React from 'react';
import { LuatConfig } from '../types/exam';
import { PRESETS } from '../utils/cv7991Engine';
import { Sliders } from 'lucide-react';
import NumberField from './NumberField';

interface LuatConfigFormProps {
  luat: LuatConfig;
  onChangeLuat: (updated: LuatConfig) => void;
  className?: string;
}

export const LuatConfigForm: React.FC<LuatConfigFormProps> = ({
  luat,
  onChangeLuat,
  className = '',
}) => {
  const handleSelectPreset = (presetKey: string) => {
    if (PRESETS[presetKey]) {
      onChangeLuat({
        ...PRESETS[presetKey].luat,
      });
    }
  };

  return (
    <div className={`space-y-5 bg-slate-50 border border-slate-200 p-4 rounded-xl ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-indigo-600" />
          <h3 className="font-extrabold text-xs uppercase tracking-wider text-slate-800">
            Cấu trúc đề thi (chỉnh sửa được)
          </h3>
        </div>
      </div>

      {/* Preset Selector */}
      <div className="space-y-2">
        <label className="block text-[11px] font-bold text-slate-700">
          Chọn Preset cấu trúc đề mẫu (1-Click):
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {Object.entries(PRESETS).map(([key, p]) => (
            <button
              key={key}
              type="button"
              onClick={() => handleSelectPreset(key)}
              className={`p-2.5 rounded-lg border text-left transition flex flex-col justify-between ${
                luat.presetName === key
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-950 font-bold shadow-xs'
                  : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-xs">{p.label}</span>
                {p.tag && (
                  <span
                    className={`text-[9.5px] px-1.5 py-0.5 rounded font-medium ${
                      p.tag.includes('Phụ lục')
                        ? 'bg-blue-100 text-blue-800 border border-blue-200'
                        : p.tag.includes('Suy từ')
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {p.tag}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Grid of parameters with Source badges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        {/* 1. Multiple Choice NLC */}
        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">1. Nhiều lựa chọn (NLC)</span>
            <span className="text-[9.5px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-semibold">
              Tổ/trường tự chọn
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Số câu:</label>
              <NumberField value={luat.nlcCount} min={0} max={50} step={1}
                onCommit={(nlcCount) => onChangeLuat({ ...luat, nlcCount, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Đơn giá (đ):</label>
              <NumberField value={luat.nlcPrice} min={0.05} max={10} step={0.05}
                onCommit={(nlcPrice) => onChangeLuat({ ...luat, nlcPrice, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
          </div>
          <p className="text-[10px] font-semibold text-blue-700">
            Thành tiền: {(luat.nlcCount * luat.nlcPrice).toFixed(2).replace('.', ',')} điểm
          </p>
        </div>

        {/* 2. True-False DS */}
        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">2. Đúng – Sai (DS)</span>
            <span className="text-[9.5px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-semibold">
              Phụ lục CV 7991
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Số câu lớn:</label>
              <NumberField value={luat.dsCount} min={0} max={20} step={1}
                onCommit={(dsCount) => onChangeLuat({ ...luat, dsCount, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Số ý/câu:</label>
              <NumberField value={luat.dsSubItems || 4} min={1} max={8} step={1}
                onCommit={(dsSubItems) => onChangeLuat({ ...luat, dsSubItems, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Đơn giá/ý:</label>
              <NumberField value={luat.dsPricePerSub} min={0.05} max={10} step={0.05}
                onCommit={(dsPricePerSub) => onChangeLuat({ ...luat, dsPricePerSub, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
          </div>
          <p className="text-[10px] font-semibold text-blue-700">
            Thành tiền: {(luat.dsCount * (luat.dsSubItems || 4) * luat.dsPricePerSub).toFixed(2).replace('.', ',')} điểm
          </p>
        </div>

        {/* 3. Short Answer TLN */}
        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">3. Trả lời ngắn (TLN)</span>
            <span className="text-[9.5px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-semibold">
              Tổ/trường tự chọn
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Số câu:</label>
              <NumberField value={luat.tlnCount} min={0} max={20} step={1}
                onCommit={(tlnCount) => onChangeLuat({ ...luat, tlnCount, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Đơn giá (đ):</label>
              <NumberField value={luat.tlnPrice} min={0.05} max={10} step={0.05}
                onCommit={(tlnPrice) => onChangeLuat({ ...luat, tlnPrice, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
          </div>
          <p className="text-[10px] font-semibold text-blue-700">
            {luat.tlnCount === 0 ? 'Không sử dụng (0,0đ)' : `Thành tiền: ${(luat.tlnCount * luat.tlnPrice).toFixed(2).replace('.', ',')} điểm`}
          </p>
        </div>

        {/* 4. Essay TL */}
        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">4. Tự luận (TL)</span>
            <span className="text-[9.5px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded font-semibold">
              Suy từ mẫu
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Số lượng:</label>
              <NumberField value={luat.tlCount} min={0} max={20} step={1}
                onCommit={(tlCount) => onChangeLuat({ ...luat, tlCount, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Đơn vị:</label>
              <select
                value={luat.tlUnit}
                onChange={(e) => onChangeLuat({ ...luat, tlUnit: e.target.value as 'cau' | 'y', presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-semibold text-slate-900 text-center"
              >
                <option value="cau">câu</option>
                <option value="y">ý</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-500 font-semibold">Đơn giá:</label>
              <NumberField value={luat.tlPrice} min={0.05} max={10} step={0.25}
                onCommit={(tlPrice) => onChangeLuat({ ...luat, tlPrice, presetName: 'custom' })}
                className="w-full border border-slate-300 rounded p-1 font-bold text-slate-900 text-center" />
            </div>
          </div>
          <p className="text-[10px] font-semibold text-blue-700">
            Thành tiền: {(luat.tlCount * luat.tlPrice).toFixed(2).replace('.', ',')} điểm
          </p>
        </div>
      </div>

      {/* Target Cognitive Level Scores */}
      <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-900">
            Mục tiêu Tỉ lệ Điểm theo Mức độ nhận thức (Biết / Hiểu / Vận dụng):
          </span>
          <span className="text-[9.5px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded font-semibold">
            Suy từ mẫu CV 7991
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div>
            <label className="text-[10px] text-slate-500 font-semibold">Biết (đ):</label>
            <NumberField value={luat.bietTarget} min={0} max={10} step={0.5}
              onCommit={(bietTarget) => onChangeLuat({ ...luat, bietTarget, presetName: 'custom' })}
              className="w-full border border-slate-300 rounded p-1 text-center font-bold text-blue-900" />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 font-semibold">Hiểu (đ):</label>
            <NumberField value={luat.hieuTarget} min={0} max={10} step={0.5}
              onCommit={(hieuTarget) => onChangeLuat({ ...luat, hieuTarget, presetName: 'custom' })}
              className="w-full border border-slate-300 rounded p-1 text-center font-bold text-blue-900" />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 font-semibold">Vận dụng (đ):</label>
            <NumberField value={luat.vanDungTarget} min={0} max={10} step={0.5}
              onCommit={(vanDungTarget) => onChangeLuat({ ...luat, vanDungTarget, presetName: 'custom' })}
              className="w-full border border-slate-300 rounded p-1 text-center font-bold text-blue-900" />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 font-semibold">Dung sai (±đ):</label>
            <NumberField value={luat.tolerance} min={0} max={1} step={0.05}
              onCommit={(tolerance) => onChangeLuat({ ...luat, tolerance, presetName: 'custom' })}
              className="w-full border border-slate-300 rounded p-1 text-center font-bold text-slate-700" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default LuatConfigForm;
