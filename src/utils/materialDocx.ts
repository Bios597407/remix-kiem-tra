import {
  AlignmentType,
  BorderStyle,
  ImageRun,
  LineRuleType,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { MaterialChart, MaterialTable, QuestionItem, QuestionMaterial } from '../types/exam';
import { stripXmlInvalid } from './examTemplate';
import { partRomanMap } from './answerIntegrity';
import { dataUrlToBytes, docxImageSize, formatTick, imageTypeOf, renderChartPng } from './materialRender';
import { FigureRegistry, seeFigureText } from './figureShare';

/**
 * Dựng học liệu của câu (bảng, đồ thị, hình SGK) thành khối Word — dùng lại được cho mọi bộ dựng đề.
 * - Bảng: docx Table có viền, dòng tiêu đề đậm.
 * - Đồ thị: ảnh PNG vẽ bằng canvas trình duyệt; môi trường không có canvas → bảng số liệu của đồ thị.
 * - Hình/sơ đồ: ảnh thật giáo viên gắn (dataURL); chưa gắn → không xuất được (cổng phát hành đã chặn).
 */

const FONT = 'Times New Roman';
const BORDER = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const CELL_BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };

function run(text: string, opts: { bold?: boolean; italics?: boolean; size?: number } = {}) {
  return new TextRun({ text: stripXmlInvalid(text), font: FONT, size: opts.size ?? 22, bold: opts.bold, italics: opts.italics });
}

export function tableBlock(table: MaterialTable, widthDxa: number): Table {
  const cols = Math.max(1, table.headers.length);
  const colW = Math.floor(widthDxa / cols);
  const cell = (text: string, bold = false) => new TableCell({
    borders: CELL_BORDERS,
    width: { size: colW, type: WidthType.DXA },
    margins: { left: 80, right: 80, top: 30, bottom: 30 },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [run(text, { bold, size: 21 })] })],
  });
  return new Table({
    width: { size: colW * cols, type: WidthType.DXA },
    alignment: AlignmentType.CENTER,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: table.headers.map((h) => cell(h, true)) }),
      ...table.rows.map((r) => new TableRow({ cantSplit: true, children: table.headers.map((_, i) => cell(r[i] ?? '')) })),
    ],
  });
}

/** Bảng số liệu tương đương của đồ thị (dùng khi không vẽ được ảnh). */
export function chartAsTable(chart: MaterialChart): MaterialTable {
  const xs = [...new Set(chart.series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
  return {
    headers: [chart.xLabel || 'x', ...chart.series.map((s) => (chart.series.length > 1 ? `${chart.yLabel} – ${s.name}` : chart.yLabel || s.name))],
    rows: xs.map((x) => [formatTick(x), ...chart.series.map((s) => {
      const p = s.points.find((pt) => pt[0] === x);
      return p ? formatTick(p[1]) : '';
    })]),
  };
}

function imageParagraph(data: Uint8Array, type: 'png' | 'jpg' | 'gif' | 'bmp', width: number, height: number): Paragraph {
  const size = docxImageSize(width, height);
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    // Giãn dòng "auto" tường minh để dòng chứa ảnh cao theo ảnh (không bị cắt khi kiểu mặc định có giãn dòng riêng)
    spacing: { before: 60, after: 40, line: 240, lineRule: LineRuleType.AUTO },
    // Ảnh đi liền chú thích/phương án phía sau, không bị bỏ lại cuối trang
    keepNext: true,
    keepLines: true,
    children: [
      new ImageRun({
        type,
        data,
        transformation: size,
      }),
    ],
  });
}

function captionPrefix(m: QuestionMaterial): string {
  return m.type === 'bang' ? 'Bảng' : m.type === 'do_thi' ? 'Đồ thị' : m.type === 'so_do' ? 'Sơ đồ' : 'Hình';
}

/**
 * Khối Word cho học liệu của một câu. `teacher` = bản giáo viên (được in căn cứ/nguồn học liệu).
 * Đề học sinh chỉ in tiêu đề học liệu, không in nguồn/kiểm định.
 */
export function materialDocxBlocks(
  material: QuestionMaterial | undefined,
  widthDxa: number,
  opts: { teacher?: boolean; figures?: FigureRegistry; where?: string } = {}
): Array<Paragraph | Table> {
  if (!material) return [];
  // Cùng một hình đã in ở câu trước trong tệp này → chỉ in dòng tham chiếu
  const printedAt = opts.figures && opts.where ? opts.figures.claim(material, opts.where) : undefined;
  if (printedAt) {
    return [new Paragraph({
      spacing: { before: 40, after: 40 },
      keepNext: true,
      children: [run(seeFigureText(material, printedAt), { italics: true, size: 21 })],
    })];
  }
  const blocks: Array<Paragraph | Table> = [];
  const caption = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 40 },
    keepNext: true,
    children: [run(`${captionPrefix(material)}${material.title ? `: ${material.title}` : ''}`, { bold: true, italics: true, size: 21 })],
  });
  if (material.type === 'bang' && material.table) {
    blocks.push(caption, tableBlock(material.table, Math.min(widthDxa, 9000)));
  } else if (material.type === 'do_thi' && material.chart) {
    const png = renderChartPng(material.chart);
    blocks.push(caption);
    if (png) blocks.push(imageParagraph(png.data, 'png', png.width / 2, png.height / 2));
    else blocks.push(tableBlock(chartAsTable(material.chart), Math.min(widthDxa, 9000)));
  } else if ((material.type === 'hinh' || material.type === 'so_do') && material.image?.dataUrl) {
    const type = imageTypeOf(material.image.dataUrl);
    const bytes = dataUrlToBytes(material.image.dataUrl);
    if (type && bytes) {
      blocks.push(imageParagraph(bytes, type, material.image.width, material.image.height), caption);
    } else {
      throw new Error(`Ảnh "${material.figureRef || material.title}" không đọc được để chèn vào Word.`);
    }
  } else if (material.type === 'hinh' || material.type === 'so_do') {
    throw new Error(`Câu có ${material.figureRef || 'hình SGK'} chưa gắn ảnh thật — không xuất Word được.`);
  }
  if (opts.teacher && material.sourceNote) {
    blocks.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [run(`(Căn cứ: ${material.sourceNote})`, { italics: true, size: 18 })],
    }));
  }
  return blocks;
}

/** Bảng "Nguồn SGK của từng câu" — chỉ dùng cho bản giáo viên/đáp án. */
export function sourceListDocxBlocks(questions: QuestionItem[], widthDxa: number): Array<Paragraph | Table> {
  const roman = partRomanMap(questions);
  const counters: Record<string, number> = {};
  const rows = questions.map((q) => {
    const part = q.part || 'part1';
    counters[part] = (counters[part] ?? 0) + 1;
    const s = q.source;
    return [
      `${roman[part] ?? part}.${counters[part]}`,
      [s ? [s.bai, s.muc, s.thamChieu].filter(Boolean).join(' – ') : '(chưa có nguồn)',
        q.material?.sourceNote ? `Học liệu: ${q.material.sourceNote}` : ''].filter(Boolean).join('; '),
      s?.trich ? `“${s.trich}”` : '',
      q.isExtension ? 'Mở rộng' : 'SGK',
    ];
  });
  return [
    new Paragraph({
      spacing: { before: 200, after: 80 },
      children: [run('NGUỒN SGK CỦA TỪNG CÂU (bản giáo viên)', { bold: true })],
    }),
    tableBlock({ headers: ['Câu', 'Bài – Mục – Hình/Hoạt động', 'Đoạn trích nguyên văn', 'Loại'], rows }, widthDxa),
  ];
}

/**
 * Tùy chọn cho bộ dựng Word theo form chuẩn (examTemplateDocx): học liệu chèn sau câu dẫn ở PHẦN 1
 * (không in căn cứ/nguồn — PHẦN 1 là đề phát cho học sinh), bảng nguồn SGK chỉ ở PHẦN 2 (bản đầy đủ).
 */
export const templateMaterialOptions = {
  renderMaterial: (q: QuestionItem, ctx: { contentWidth: number; figures?: FigureRegistry; where?: string }) =>
    materialDocxBlocks(q.material, ctx.contentWidth, { figures: ctx.figures, where: ctx.where }),
  part2Appendix: (questions: QuestionItem[], ctx: { contentWidth: number }) => sourceListDocxBlocks(questions, ctx.contentWidth),
};
