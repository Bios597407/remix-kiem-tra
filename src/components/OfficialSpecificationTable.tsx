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
  config,
}) => {
  const activeLuat = luat || config?.luat || DEFAULT_LUAT;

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

  // Đúng bố cục file mẫu: cùng một nguồn với nút tải Word bản đặc tả.
  return (
    <div
      className={`overflow-x-auto bg-white text-black ${className}`}
      style={{ fontFamily: '"Times New Roman", Tinos, serif', fontSize: '11pt', lineHeight: 1.25 }}
      dangerouslySetInnerHTML={{ __html: hoSoHtml('dacTa', { chuDeList, cauList, luat: activeLuat, config }) }}
    />
  );
};

export default OfficialSpecificationTable;
