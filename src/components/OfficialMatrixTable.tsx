import React from 'react';
import { ChuDeItem, CauItem, LuatConfig, NangLucItem } from '../types/exam';
import { hoSoHtml } from '../utils/hoSoMau';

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
  config,
}) => {
  const activeLuat = luat || config?.luat || DEFAULT_LUAT;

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

  // Đúng bố cục file mẫu: cùng một nguồn với nút tải Word ma trận.
  return (
    <div
      className={`overflow-x-auto bg-white text-black ${className}`}
      style={{ fontFamily: '"Times New Roman", Tinos, serif', fontSize: '11pt', lineHeight: 1.25 }}
      dangerouslySetInnerHTML={{ __html: hoSoHtml('maTran', { chuDeList, cauList, luat: activeLuat, config }) }}
    />
  );
};

export default OfficialMatrixTable;
