import { createContext, useContext } from 'react';
import { examReleaseError, ReleaseContext } from '../utils/releaseGate';

/** Dữ liệu cổng phát hành của đề đang mở (App cung cấp); mọi nút xuất/in tính lại lỗi tại lúc bấm. */
export const ReleaseGateContext = createContext<ReleaseContext | undefined>(undefined);

export function useReleaseGate() {
  const ctx = useContext(ReleaseGateContext);
  return {
    ctx,
    /** Lỗi chặn xuất/in tại thời điểm gọi (undefined = được xuất). */
    error: () => examReleaseError(ctx),
  };
}
