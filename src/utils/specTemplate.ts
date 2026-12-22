/**
 * Mô hình trình bày "BẢN ĐẶC TẢ ĐỀ KIỂM TRA ĐỊNH KÌ" theo form chuẩn.
 * Dùng chung cho bảng trên màn hình (OfficialSpecificationTable) và tệp Word (matrixSpecDocx).
 * Số câu, ký hiệu câu và 3 dòng tổng lấy từ mô hình ma trận để hai bảng luôn khớp nhau.
 */
import type { CauItem, ChuDeItem, CognitiveLevel, LuatConfig, QuestionType } from '../types/exam';
import type { UnifiedTableData } from './cv7991Engine';
import {
  buildMatrixTemplateModel, MATRIX_LEVEL_LABELS, MATRIX_LEVELS, MATRIX_TYPES,
  type MatrixTemplateFootnote, type MatrixTemplateHeaderInfo, type MatrixTemplateRow, type MatrixTemplateTypeTotal,
} from './matrixTemplate';

export interface SpecOutcomeGroup {
  /** "Biết" | "Hiểu" | "Vận dụng" (in đậm, có dấu hai chấm khi trình bày). */
  label: string;
  /** Mỗi phần tử là một dòng "– …" (chưa có gạch đầu dòng). */
  items: string[];
}

export interface SpecTemplateRow {
  noiDungTen: string;
  outcomes: SpecOutcomeGroup[];
  cells: MatrixTemplateRow['cells'];
}

export interface SpecTemplateTopic {
  tt: number;
  chuDeId: string;
  chuDeTen: string;
  rows: SpecTemplateRow[];
}

export interface SpecTemplateModel {
  title: string;
  infoLine: string;
  basisLine: string;
  topics: SpecTemplateTopic[];
  typeTotals: Record<QuestionType, MatrixTemplateTypeTotal>;
  footnotes: MatrixTemplateFootnote[];
  writingNote: string;
}

export const SPEC_NOT_ASSESSED = 'Không đánh giá ở nội dung này.';
export const SPEC_MISSING_OUTCOME = '(Chưa gán yêu cầu cần đạt)';

/** Bỏ gạch đầu dòng sẵn có ở đầu YCCĐ để không thành "– – …"; giữ nguyên phần chữ. */
const cleanOutcome = (text: string) => text.replace(/^\s*[-–—•*+]\s*/, '').trim();

export function buildSpecTemplateModel(
  data: UnifiedTableData,
  cauList: CauItem[],
  luat: LuatConfig,
  chuDeList: ChuDeItem[] = [],
  info: MatrixTemplateHeaderInfo = {},
): SpecTemplateModel {
  const matrix = buildMatrixTemplateModel(data, cauList, luat, chuDeList, info);

  let rowIndex = 0;
  const topics: SpecTemplateTopic[] = matrix.topics.map((topic) => ({
    tt: topic.tt,
    chuDeId: topic.chuDeId,
    chuDeTen: topic.chuDeTen,
    rows: topic.rows.map((matrixRow) => {
      const row = data.rows[rowIndex++];
      const outcomes = MATRIX_LEVELS.map((level: CognitiveLevel, index) => {
        const assessed = MATRIX_TYPES.some((type) => row.matrixCells[type][level].count > 0);
        if (!assessed) return { label: MATRIX_LEVEL_LABELS[index], items: [SPEC_NOT_ASSESSED] };
        let list = row.yccdByLevel[level];
        if (!list.length) list = row.yccdList.filter((outcome) => outcome.mucToiDa === level);
        const items = Array.from(new Set(list.map((outcome) => cleanOutcome(outcome.noiDung || '')).filter(Boolean)));
        return { label: MATRIX_LEVEL_LABELS[index], items: items.length ? items : [SPEC_MISSING_OUTCOME] };
      });
      return { noiDungTen: matrixRow.noiDungTen, outcomes, cells: matrixRow.cells };
    }),
  }));

  const typeTotals = matrix.typeTotals;
  const footnotes: MatrixTemplateFootnote[] = [
    { mark: '2', text: `Mỗi câu hỏi gồm ${luat.dsSubItems || 4} ý nhỏ, mỗi ý học sinh phải chọn đúng hoặc sai.` },
    {
      mark: '3',
      text: typeTotals.TLN.used
        ? 'Đối với môn học không sử dụng dạng này thì chuyển toàn bộ số điểm cho dạng “Đúng – Sai”.'
        : 'Đề này không dùng dạng Trả lời ngắn nên toàn bộ điểm của dạng này chuyển cho “Đúng – Sai”.',
    },
  ];
  if (typeTotals.NLC.used) footnotes.push({ mark: '5', text: 'Số điểm và tỉ lệ từng dạng giữ đúng như ma trận đã duyệt.' });

  // "Phần I Câu 1 đến 12; Phần II Câu 1 đến 4; …" theo thứ tự các phần có trong đề.
  const roman = ['I', 'II', 'III', 'IV'];
  const parts: string[] = [];
  MATRIX_TYPES.forEach((type) => {
    const numbers = cauList.filter((item) => item.dang === type).map((item) => item.cauSo || 1);
    if (!numbers.length) return;
    const last = Math.max(...numbers);
    parts.push(`Phần ${roman[parts.length]} ${last > 1 ? `Câu 1 đến ${last}` : 'Câu 1'}`);
  });
  const writingNote = 'Cách ghi: giống ma trận. '
    + `Dòng trên của mỗi ô là số câu${typeTotals.DS.used ? ' (Đúng – Sai tính theo ý)' : ''}; `
    + `dòng dưới là số thứ tự câu trong đề (C = Câu${parts.length ? `; ${parts.join('; ')}` : ''}). Ô trống là 0.`;

  const subject = (info.subject || '').trim();
  return {
    title: 'BẢN ĐẶC TẢ ĐỀ KIỂM TRA ĐỊNH KÌ',
    infoLine: matrix.infoLine,
    basisLine: `Căn cứ: ma trận đề đã duyệt (Công đoạn 1) và yêu cầu cần đạt của chương trình môn ${subject || 'học'}`,
    topics,
    typeTotals,
    footnotes,
    writingNote,
  };
}
