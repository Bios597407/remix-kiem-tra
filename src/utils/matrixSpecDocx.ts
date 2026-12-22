import {
  AlignmentType, BorderStyle, Document, Packer, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow,
  TextRun, VerticalAlignTable as VerticalAlign, WidthType,
} from 'docx';
import type { CauItem, ChuDeItem, ExamConfig, LuatConfig } from '../types/exam';
import { getUnifiedMatrixSpecData } from './cv7991Engine';
import { buildSpecTemplateModel, type SpecTemplateModel, type SpecTemplateRow } from './specTemplate';
import {
  buildMatrixTemplateModel, MATRIX_LEVEL_LABELS, MATRIX_LEVELS, MATRIX_TYPES, type MatrixTemplateModel,
} from './matrixTemplate';

/* ------------------------------------------------------------------ */
/* A. Ma trận theo form chuẩn (A4 ngang, 19 cột, Times New Roman)       */
/* ------------------------------------------------------------------ */

/** Lưới cột (twip) theo mẫu: TT | Chủ đề | Nội dung | NLC×3 | ĐS×3 | TLN×3 | TL×3 | Tổng×3 | Tỉ lệ. */
const MATRIX_GRID = [400, 1500, 1888, 790, 790, 790, 790, 790, 790, 580, 580, 580, 790, 790, 790, 700, 700, 700, 700];
const MATRIX_WIDTH = MATRIX_GRID.reduce((sum, width) => sum + width, 0);
const HEADER_FILL = 'D9E2F3';
const TOTAL_FILL = 'F2F2F2';
const BLANK_FILL = 'BFBFBF';
const CELL_MARGINS = { top: 40, bottom: 40, left: 50, right: 50 };
const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const cellBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

type RunSpec = { text: string; bold?: boolean; italics?: boolean; size?: number; superScript?: boolean };
type ParaSpec = {
  runs: RunSpec[];
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  spacing?: { before?: number; after?: number };
  indent?: { left?: number; hanging?: number };
};
type CellBorder = { style: (typeof BorderStyle)[keyof typeof BorderStyle]; size: number; color: string };
type CellBorders = { top: CellBorder; bottom: CellBorder; left: CellBorder; right: CellBorder };
type CellOptions = {
  span?: number; rowSpan?: number; fill?: string;
  /** null = không ghi căn dọc (ô Yêu cầu cần đạt của mẫu đặc tả). */
  valign?: (typeof VerticalAlign)[keyof typeof VerticalAlign] | null;
  borders?: CellBorders;
};

function gridCell(grid: number[], start: number, paragraphs: ParaSpec[], options: CellOptions = {}) {
  const width = grid.slice(start, start + (options.span || 1)).reduce((sum, value) => sum + value, 0);
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    columnSpan: options.span && options.span > 1 ? options.span : undefined,
    rowSpan: options.rowSpan && options.rowSpan > 1 ? options.rowSpan : undefined,
    shading: options.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: options.fill } : undefined,
    margins: CELL_MARGINS,
    borders: options.borders || cellBorders,
    verticalAlign: options.valign === null ? undefined : options.valign || VerticalAlign.CENTER,
    children: (paragraphs.length ? paragraphs : [{ runs: [] }]).map((paragraph) => new Paragraph({
      alignment: paragraph.align === undefined ? AlignmentType.CENTER : paragraph.align,
      spacing: paragraph.spacing,
      indent: paragraph.indent,
      children: paragraph.runs.map((run) => new TextRun({
        text: run.text, bold: run.bold, italics: run.italics, size: run.size || 18, superScript: run.superScript,
      })),
    })),
  });
}

const matrixCell = (start: number, paragraphs: ParaSpec[], options: Omit<CellOptions, 'borders'> = {}) =>
  gridCell(MATRIX_GRID, start, paragraphs, options);

const boldPara = (text: string, align?: ParaSpec['align']): ParaSpec => ({ runs: text ? [{ text, bold: true }] : [], align });
const plainPara = (text: string, align?: ParaSpec['align']): ParaSpec => ({ runs: text ? [{ text }] : [], align });

function buildTemplateMatrixTable(model: MatrixTemplateModel) {
  const header = (start: number, paragraphs: ParaSpec[], options: Parameters<typeof matrixCell>[2] = {}) =>
    matrixCell(start, paragraphs, { fill: HEADER_FILL, ...options });
  const typeHeading = (text: string, note?: string): ParaSpec => ({
    runs: [{ text, bold: true, italics: true }, ...(note ? [{ text: note, bold: true, italics: true, superScript: true }] : [])],
  });

  const headerRows = [
    new TableRow({ tableHeader: true, children: [
      header(0, [boldPara('TT')], { rowSpan: 4, valign: VerticalAlign.BOTTOM }),
      header(1, [boldPara('Chủ đề/Chương')], { rowSpan: 4, valign: VerticalAlign.BOTTOM }),
      header(2, [boldPara('Nội dung/đơn vị kiến thức')], { rowSpan: 4, valign: VerticalAlign.BOTTOM }),
      header(3, [boldPara('Mức độ đánh giá')], { span: 12 }),
      header(15, [boldPara('Tổng')], { span: 3 }),
      header(18, [boldPara('Tỉ lệ % điểm')], { rowSpan: 4, valign: VerticalAlign.TOP }),
    ] }),
    new TableRow({ tableHeader: true, children: [
      header(3, [boldPara('TNKQ')], { span: 9 }),
      header(12, [boldPara('Tự luận')], { span: 3 }),
      header(15, [], { span: 3, rowSpan: 2 }),
    ] }),
    new TableRow({ tableHeader: true, children: [
      header(3, [typeHeading('Nhiều lựa chọn')], { span: 3 }),
      header(6, [typeHeading('“Đúng – Sai”', '2')], { span: 3 }),
      header(9, [typeHeading('Trả lời ngắn', '3')], { span: 3 }),
      header(12, [], { span: 3 }),
    ] }),
    new TableRow({ tableHeader: true, children: [
      ...[0, 1, 2, 3, 4].flatMap((group) => MATRIX_LEVEL_LABELS.map((label, index) => header(3 + group * 3 + index, [boldPara(label)]))),
    ] }),
  ];

  const contentRows = model.topics.flatMap((topic) => topic.rows.map((row, rowIndex) => {
    const first = rowIndex === 0;
    const span = topic.rows.length;
    const dataCells = MATRIX_TYPES.flatMap((type, typeIndex) => MATRIX_LEVELS.map((level, levelIndex) => {
      const value = row.cells[type][level];
      const start = 3 + typeIndex * 3 + levelIndex;
      if (!value.count) return matrixCell(start, []);
      return matrixCell(start, [
        plainPara(value.countText),
        ...value.refLines.map((line) => ({ runs: [{ text: line, italics: true, size: 14 }] })),
      ]);
    }));
    return new TableRow({ cantSplit: true, children: [
      ...(first ? [
        matrixCell(0, [plainPara(String(topic.tt))], { rowSpan: span }),
        matrixCell(1, [plainPara(topic.chuDeTen, AlignmentType.LEFT)], { rowSpan: span, valign: VerticalAlign.TOP }),
      ] : []),
      matrixCell(2, [plainPara(row.noiDungTen, AlignmentType.LEFT)]),
      ...dataCells,
      ...row.levelScores.map((value, index) => matrixCell(15 + index, [boldPara(value)])),
      matrixCell(18, [boldPara(row.percent)]),
    ] });
  }));

  const totalLabel = (text: string) => matrixCell(0, [boldPara(text, AlignmentType.RIGHT)], { span: 3, fill: TOTAL_FILL });
  const blankTail = () => matrixCell(18, [], { fill: BLANK_FILL });
  const countRow = new TableRow({ cantSplit: true, children: [
    totalLabel('Tổng số câu'),
    ...MATRIX_TYPES.flatMap((type, typeIndex) => model.typeTotals[type].levelCounts.map((value, index) =>
      matrixCell(3 + typeIndex * 3 + index, [boldPara(value)], { fill: TOTAL_FILL }))),
    ...model.levelCountTotals.map((value, index) => matrixCell(15 + index, [boldPara(value)], { fill: TOTAL_FILL })),
    blankTail(),
  ] });
  const scoreRow = new TableRow({ cantSplit: true, children: [
    totalLabel('Tổng số điểm'),
    ...MATRIX_TYPES.map((type, typeIndex) => {
      const total = model.typeTotals[type];
      return matrixCell(3 + typeIndex * 3, [{
        runs: [{ text: total.scoreText, bold: true }, ...(total.scoreNote ? [{ text: total.scoreNote, bold: true, superScript: true }] : [])],
      }], { span: 3, fill: TOTAL_FILL });
    }),
    ...model.levelScoreTotals.map((value, index) => matrixCell(15 + index, [boldPara(value)], { fill: TOTAL_FILL })),
    blankTail(),
  ] });
  const percentRow = new TableRow({ cantSplit: true, children: [
    totalLabel('Tỉ lệ %'),
    ...MATRIX_TYPES.map((type, typeIndex) => matrixCell(3 + typeIndex * 3, [boldPara(model.typeTotals[type].percentText)], { span: 3, fill: TOTAL_FILL })),
    ...model.levelPercentTotals.map((value, index) => matrixCell(15 + index, [boldPara(value)], { fill: TOTAL_FILL })),
    blankTail(),
  ] });

  return new Table({
    width: { size: MATRIX_WIDTH, type: WidthType.DXA },
    columnWidths: MATRIX_GRID,
    margins: { left: 10, right: 10 },
    borders: {
      top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder, insideHorizontal: thinBorder, insideVertical: thinBorder,
    },
    rows: [...headerRows, ...contentRows, countRow, scoreRow, percentRow],
  });
}

function buildTemplateMatrixSection(model: MatrixTemplateModel) {
  const centered = (text: string, run: Omit<RunSpec, 'text'>, after = 30) =>
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after }, children: [new TextRun({ text, ...run })] });
  return [
    centered(model.title, { bold: true, size: 28 }),
    centered(model.infoLine, { size: 20 }),
    centered(model.frameLine, { italics: true, size: 20 }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [] }),
    buildTemplateMatrixTable(model),
    ...model.footnotes.map((note, index) => new Paragraph({
      spacing: { before: index === 0 ? 100 : 0, after: 20 },
      children: [
        new TextRun({ text: note.mark, size: 18, superScript: true }),
        new TextRun({ text: ` ${note.text}`, size: 18 }),
      ],
    })),
    new Paragraph({ spacing: { after: 20 }, children: [new TextRun({ text: model.writingNote, italics: true, size: 18 })] }),
  ];
}

/* ------------------------------------------------------------------ */
/* B. Bản đặc tả theo form chuẩn (16 cột, cùng khổ giấy với ma trận)    */
/* ------------------------------------------------------------------ */

/** Lưới cột (twip) theo mẫu: TT | Chủ đề | Nội dung | Yêu cầu cần đạt | NLC×3 | ĐS×3 | TLN×3 | TL×3. */
const SPEC_GRID = [400, 1300, 1700, 4538, 650, 650, 650, 800, 800, 800, 500, 500, 500, 550, 550, 550];
const SPEC_WIDTH = SPEC_GRID.reduce((sum, width) => sum + width, 0);
const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
/** Mẫu "gộp" ô bằng cách ẩn viền trên/dưới (không dùng vMerge). */
const openBorders = (top: boolean, bottom: boolean): CellBorders => ({
  top: top ? noBorder : thinBorder, bottom: bottom ? noBorder : thinBorder, left: thinBorder, right: thinBorder,
});

function buildTemplateSpecTable(model: SpecTemplateModel) {
  const cell = (start: number, paragraphs: ParaSpec[], options: CellOptions = {}) => gridCell(SPEC_GRID, start, paragraphs, options);
  const header = (start: number, paragraphs: ParaSpec[], options: CellOptions = {}) => cell(start, paragraphs, { fill: HEADER_FILL, ...options });
  const typeHeading = (text: string, note?: string): ParaSpec => ({
    runs: [{ text, bold: true, italics: true }, ...(note ? [{ text: note, bold: true, italics: true, superScript: true }] : [])],
  });
  // 4 cột đầu: nhãn ở hàng tiêu đề cuối, các hàng trên để trống và ẩn viền ngang như mẫu.
  const leadHeaders = (row: number) => ['TT', 'Chủ đề/Chương', 'Nội dung/đơn vị kiến thức', 'Yêu cầu cần đạt'].map((label, index) =>
    header(index, row === 3 ? [boldPara(label)] : [], { borders: openBorders(row > 0, row < 3) }));

  const headerRows = [
    new TableRow({ tableHeader: true, children: [
      ...leadHeaders(0),
      header(4, [boldPara('Số câu hỏi ở các mức độ đánh giá')], { span: 12 }),
    ] }),
    new TableRow({ tableHeader: true, children: [
      ...leadHeaders(1),
      header(4, [boldPara('TNKQ')], { span: 9 }),
      header(13, [boldPara('Tự luận')], { span: 3 }),
    ] }),
    new TableRow({ tableHeader: true, children: [
      ...leadHeaders(2),
      header(4, [typeHeading('Nhiều lựa chọn')], { span: 3 }),
      header(7, [typeHeading('“Đúng – Sai”', '2')], { span: 3 }),
      header(10, [typeHeading('Trả lời ngắn', '3')], { span: 3 }),
      header(13, [], { span: 3, borders: openBorders(true, true) }),
    ] }),
    new TableRow({ tableHeader: true, children: [
      ...leadHeaders(3),
      ...[0, 1, 2, 3].flatMap((group) => MATRIX_LEVEL_LABELS.map((label, index) => header(4 + group * 3 + index, [boldPara(label)]))),
    ] }),
  ];

  const outcomeParas = (row: SpecTemplateRow): ParaSpec[] => row.outcomes.flatMap((group) => [
    { runs: [{ text: `${group.label}:`, bold: true, size: 16 }], align: AlignmentType.LEFT, spacing: { after: 20 } },
    ...group.items.map((item) => ({
      runs: [{ text: `– ${item}`, size: 16 }], align: AlignmentType.LEFT,
      indent: { left: 160, hanging: 160 }, spacing: { after: 30 },
    })),
  ]);

  const contentRows = model.topics.flatMap((topic) => topic.rows.map((row, rowIndex) => {
    const first = rowIndex === 0;
    const last = rowIndex === topic.rows.length - 1;
    const leadBorders = openBorders(!first, !last);
    const dataCells = MATRIX_TYPES.flatMap((type, typeIndex) => MATRIX_LEVELS.map((level, levelIndex) => {
      const value = row.cells[type][level];
      const start = 4 + typeIndex * 3 + levelIndex;
      if (!value.count) return cell(start, []);
      return cell(start, [
        plainPara(value.countText),
        ...value.refLines.map((line) => ({ runs: [{ text: line, italics: true, size: 14 }] })),
      ]);
    }));
    return new TableRow({ cantSplit: true, children: [
      cell(0, [plainPara(first ? String(topic.tt) : '')], { borders: leadBorders }),
      cell(1, [plainPara(first ? topic.chuDeTen : '', AlignmentType.LEFT)], { borders: leadBorders }),
      cell(2, [plainPara(row.noiDungTen, AlignmentType.LEFT)]),
      cell(3, outcomeParas(row), { valign: null }),
      ...dataCells,
    ] });
  }));

  const totalLabel = (text: string) => cell(0, [boldPara(text, AlignmentType.RIGHT)], { span: 4, fill: TOTAL_FILL });
  const countRow = new TableRow({ children: [
    totalLabel('Tổng số câu'),
    ...MATRIX_TYPES.flatMap((type, typeIndex) => model.typeTotals[type].levelCounts.map((value, index) =>
      cell(4 + typeIndex * 3 + index, [boldPara(value)], { fill: TOTAL_FILL }))),
  ] });
  const scoreRow = new TableRow({ children: [
    totalLabel('Tổng số điểm'),
    ...MATRIX_TYPES.map((type, typeIndex) => {
      const total = model.typeTotals[type];
      return cell(4 + typeIndex * 3, [{
        runs: [{ text: total.scoreText, bold: true }, ...(total.scoreNote ? [{ text: total.scoreNote, bold: true, superScript: true }] : [])],
      }], { span: 3, fill: TOTAL_FILL });
    }),
  ] });
  const percentRow = new TableRow({ children: [
    totalLabel('Tỉ lệ %'),
    ...MATRIX_TYPES.map((type, typeIndex) => cell(4 + typeIndex * 3, [boldPara(model.typeTotals[type].percentText)], { span: 3, fill: TOTAL_FILL })),
  ] });

  return new Table({
    width: { size: SPEC_WIDTH, type: WidthType.DXA },
    columnWidths: SPEC_GRID,
    margins: { left: 10, right: 10 },
    borders: {
      top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder, insideHorizontal: thinBorder, insideVertical: thinBorder,
    },
    rows: [...headerRows, ...contentRows, countRow, scoreRow, percentRow],
  });
}

function buildTemplateSpecSection(model: SpecTemplateModel) {
  const centered = (text: string, run: Omit<RunSpec, 'text'>, pageBreakBefore = false) =>
    new Paragraph({ pageBreakBefore, alignment: AlignmentType.CENTER, spacing: { after: 30 }, children: [new TextRun({ text, ...run })] });
  return [
    centered(model.title, { bold: true, size: 28 }, true),
    centered(model.infoLine, { size: 20 }),
    centered(model.basisLine, { italics: true, size: 20 }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [] }),
    buildTemplateSpecTable(model),
    ...model.footnotes.map((note, index) => new Paragraph({
      spacing: { before: index === 0 ? 100 : 0, after: 20 },
      children: [
        new TextRun({ text: note.mark, size: 18, superScript: true }),
        new TextRun({ text: ` ${note.text}`, size: 18 }),
      ],
    })),
    new Paragraph({ spacing: { after: 20 }, children: [new TextRun({ text: model.writingNote, italics: true, size: 18 })] }),
  ];
}

/** Dựng tài liệu Word ma trận (form chuẩn) + bản đặc tả; tách riêng để kiểm thử được trong Node. */
export function buildMatrixSpecDocument(
  config: ExamConfig, topics: ChuDeItem[], positions: CauItem[], luat: LuatConfig,
) {
  const data = getUnifiedMatrixSpecData(topics, positions, luat);
  const info = {
    subject: config.subject, grade: config.grade, textbook: config.textbook,
    durationMinutes: config.durationMinutes, topicTitle: config.topicTitle, totalScore: config.totalScore,
  };
  const model = buildMatrixTemplateModel(data, positions, luat, topics, info);
  const specModel = buildSpecTemplateModel(data, positions, luat, topics, info);
  return new Document({
    styles: { default: { document: { run: { font: 'Times New Roman', size: 22 } } } },
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: 11906, height: 16838 }, margin: { top: 800, bottom: 800, left: 700, right: 700 } } },
      children: [
        ...buildTemplateMatrixSection(model),
        ...buildTemplateSpecSection(specModel),
      ],
    }],
  });
}

export async function exportMatrixSpecDocx(
  config: ExamConfig, topics: ChuDeItem[], positions: CauItem[], luat: LuatConfig,
) {
  const doc = buildMatrixSpecDocument(config, topics, positions, luat);
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: `Ma_tran_va_dac_ta_Lop_${config.grade}.docx` });
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
