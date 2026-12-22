import {
  AlignmentType, BorderStyle, Document, Packer, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow,
  TextRun, VerticalAlignTable as VerticalAlign, WidthType,
} from 'docx';
import type { CauItem, ChuDeItem, ExamConfig, LuatConfig } from '../types/exam';
import { getUnifiedMatrixSpecData } from './cv7991Engine';
import {
  buildMatrixTemplateModel, MATRIX_LEVEL_LABELS, MATRIX_LEVELS, MATRIX_TYPES, type MatrixTemplateModel,
} from './matrixTemplate';

const levels = ['Biet', 'Hieu', 'VanDung'] as const;
const levelLabels = ['Biết', 'Hiểu', 'Vận dụng'];
const typeLabels = { NLC: 'Nhiều lựa chọn', DS: 'Đúng/Sai', TLN: 'Trả lời ngắn', TL: 'Tự luận' };
const score = (value: number) => value.toFixed(2).replace('.', ',');
const tableWidth = 15300;

function cell(text: string, width: number, options: { header?: boolean; span?: number; alignLeft?: boolean } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    columnSpan: options.span,
    shading: options.header ? { fill: 'E2E8F0' } : undefined,
    children: text.split('\n').map((line) => new Paragraph({
      alignment: options.alignLeft ? AlignmentType.LEFT : AlignmentType.CENTER,
      spacing: { after: 45 },
      children: [new TextRun({ text: line, bold: options.header, size: 19 })],
    })),
  });
}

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
type ParaSpec = { runs: RunSpec[]; align?: (typeof AlignmentType)[keyof typeof AlignmentType] };

const spanWidth = (start: number, span = 1) => MATRIX_GRID.slice(start, start + span).reduce((sum, width) => sum + width, 0);

function matrixCell(start: number, paragraphs: ParaSpec[], options: {
  span?: number; rowSpan?: number; fill?: string; valign?: (typeof VerticalAlign)[keyof typeof VerticalAlign];
} = {}) {
  return new TableCell({
    width: { size: spanWidth(start, options.span), type: WidthType.DXA },
    columnSpan: options.span && options.span > 1 ? options.span : undefined,
    rowSpan: options.rowSpan && options.rowSpan > 1 ? options.rowSpan : undefined,
    shading: options.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: options.fill } : undefined,
    margins: CELL_MARGINS,
    borders: cellBorders,
    verticalAlign: options.valign || VerticalAlign.CENTER,
    children: (paragraphs.length ? paragraphs : [{ runs: [] }]).map((paragraph) => new Paragraph({
      alignment: paragraph.align === undefined ? AlignmentType.CENTER : paragraph.align,
      children: paragraph.runs.map((run) => new TextRun({
        text: run.text, bold: run.bold, italics: run.italics, size: run.size || 18, superScript: run.superScript,
      })),
    })),
  });
}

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

/** Dựng tài liệu Word ma trận (form chuẩn) + bản đặc tả; tách riêng để kiểm thử được trong Node. */
export function buildMatrixSpecDocument(
  config: ExamConfig, topics: ChuDeItem[], positions: CauItem[], luat: LuatConfig,
) {
  const data = getUnifiedMatrixSpecData(topics, positions, luat);
  const model = buildMatrixTemplateModel(data, positions, luat, topics, {
    subject: config.subject, grade: config.grade, textbook: config.textbook,
    durationMinutes: config.durationMinutes, topicTitle: config.topicTitle, totalScore: config.totalScore,
  });
  const types = data.showTln ? ['NLC', 'DS', 'TLN', 'TL'] as const : ['NLC', 'DS', 'TL'] as const;
  const essayCount = new Set(positions.filter((c) => c.dang === 'TL').map((c) => c.cauSo)).size;
  const essayText = luat.tlUnit === 'y' ? `${essayCount} câu (${data.typeGrandTotals.TL.count} ý)` : `${essayCount} câu`;
  const dsCount = new Set(positions.filter((c) => c.dang === 'DS').map((c) => c.cauSo)).size;

  const buildTable = (specification: boolean) => {
    const fixedWidths = specification ? [1700, 2350, 5400] : [2200, 2900];
    const headings = specification ? ['Chương', 'Nội dung', 'Yêu cầu cần đạt'] : ['Chương', 'Nội dung'];
    const tailWidths = specification ? [] : [730, 730, 730, 875];
    const tailLabels = specification ? [] : [...levelLabels, 'Tỉ lệ điểm'];
    const qWidth = Math.floor((tableWidth - [...fixedWidths, ...tailWidths].reduce((sum, width) => sum + width, 0)) / (types.length * 3));
    const header = { header: true };
    const headers = [
      new TableRow({ tableHeader: true, children: [
        ...headings.map((label, index) => cell(label, fixedWidths[index], header)),
        ...types.map((type) => cell(typeLabels[type], qWidth * 3, { ...header, span: 3 })),
        ...tailLabels.map((label, index) => cell(label, tailWidths[index], header)),
      ] }),
      new TableRow({ tableHeader: true, children: [
        ...fixedWidths.map((width) => cell('', width, header)),
        ...types.flatMap(() => levelLabels.map((label) => cell(label, qWidth, header))),
        ...tailWidths.map((width) => cell('', width, header)),
      ] }),
    ];
    const content = data.rows.map((row) => new TableRow({ children: [
      cell(row.chuDeTen, fixedWidths[0], { alignLeft: true }),
      cell(row.noiDungTen, fixedWidths[1], { alignLeft: true }),
      ...(specification ? [cell(levels.flatMap((level, index) => {
        const outcomes = row.yccdByLevel[level];
        return outcomes.length ? [levelLabels[index] + ':', ...outcomes.map((outcome) => '• ' + outcome.noiDung)] : [];
      }).join('\n'), fixedWidths[2], { alignLeft: true })] : []),
      ...types.flatMap((type) => levels.map((level) => {
        const value = row.matrixCells[type][level];
        return cell(value.count ? `${value.count}\n${value.questionNumbersStr}\n${score(value.score)} đ` : '0', qWidth);
      })),
      ...(specification ? [] : [
        ...levels.map((level, index) => cell(score(types.reduce((sum, type) => sum + row.matrixCells[type][level].score, 0)), tailWidths[index])),
        cell(score(row.rowPercentScore) + '%', tailWidths[3]),
      ]),
    ] }));
    return new Table({
      width: { size: tableWidth, type: WidthType.DXA },
      columnWidths: [...fixedWidths, ...types.flatMap(() => [qWidth, qWidth, qWidth]), ...tailWidths],
      rows: [...headers, ...content],
    });
  };
  const title = (text: string, pageBreakBefore = false) =>
    new Paragraph({ pageBreakBefore, spacing: { after: 180 }, children: [new TextRun({ text, bold: true, size: 32 })] });
  const paragraph = (text: string) => new Paragraph({ text, spacing: { after: 120 } });
  const context = `${config.subject} ${config.grade} • ${config.examTitle} • ${config.textbook} • ${config.durationMinutes} phút`;
  const totals = `${data.typeGrandTotals.NLC.count} câu nhiều lựa chọn • ${dsCount} câu Đúng/Sai (${data.typeGrandTotals.DS.count} ý) • ${data.typeGrandTotals.TLN.count} trả lời ngắn • Tự luận ${essayText} • ${data.grandTotalCount} đơn vị đánh giá.`;
  const points = `Tổng ${score(data.grandTotalScore)} điểm • ${levels.map((level, i) => levelLabels[i] + ' ' + score(data.levelGrandTotals[level].score)).join(' • ')}`;
  return new Document({
    styles: { default: { document: { run: { font: 'Times New Roman', size: 22 } } } },
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: 11906, height: 16838 }, margin: { top: 800, bottom: 800, left: 700, right: 700 } } },
      children: [
        ...buildTemplateMatrixSection(model),
        title('B. BẢN ĐẶC TẢ ĐỀ KIỂM TRA', true), paragraph(context), paragraph(totals), paragraph(points), buildTable(true),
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
