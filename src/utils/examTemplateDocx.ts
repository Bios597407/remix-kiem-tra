/**
 * Bộ dựng Word (.docx) đề kiểm tra theo FORM CHUẨN (mẫu "ĐỀ KIỂM TRA - RÚT GỌN - CHUẨN CHỈNH"):
 *  - mode 'full'    : PHẦN 1: ĐỀ KIỂM TRA + PHẦN 2: ĐÁP ÁN - HƯỚNG DẪN CHẤM (sang trang mới)
 *  - mode 'examOnly': chỉ PHẦN 1 (đề phát cho học sinh)
 * Hàm thuần (không đụng DOM) → chạy được trong Node: Packer.toBuffer(buildExamTemplateDocx(...)).
 * Thông số trình bày lấy từ TPL (examTemplate.ts), đo trực tiếp từ word/document.xml của mẫu.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { createFigureRegistry, FigureRegistry } from './figureShare';
import { ExamConfig, QuestionItem } from '../types/exam';
import {
  EssayItem,
  ExamTemplateModel,
  ExamTemplateOptions,
  InlineRun,
  McqItem,
  ShortItem,
  TemplateItem,
  TemplateSection,
  TfItem,
  TPL,
  buildExamTemplateModel,
  contentWidth,
  inlineRuns,
  optionLayout,
  stripXmlInvalid,
  viScore,
} from './examTemplate';

type Block = Paragraph | Table;

export interface ExamTemplateDocxOptions extends ExamTemplateOptions {
  /**
   * Móc chèn học liệu (bảng số liệu, đồ thị, hình…) của câu hỏi ngay SAU câu dẫn, trước phương án/ý.
   * Trả về các phần tử docx (vd từ materialDocx.ts). Không truyền → không chèn gì.
   */
  renderMaterial?: (
    question: QuestionItem,
    ctx: { pageSize: 'A4' | 'Letter'; contentWidth: number; figures?: FigureRegistry; where?: string },
  ) => Block[] | undefined;
  /** Móc thêm khối cuối PHẦN 2 (chỉ bản 'full'), vd bảng nguồn SGK của từng câu cho giáo viên. */
  part2Appendix?: (questions: QuestionItem[], ctx: { pageSize: 'A4' | 'Letter'; contentWidth: number }) => Block[] | undefined;
}

// ───────────────────────── tiện ích chữ ─────────────────────────
interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  size?: number;
  color?: string;
}

function run(text: string, style: RunStyle = {}, breakBefore = false): TextRun {
  return new TextRun({
    text: stripXmlInvalid(text),
    ...(style.bold ? { bold: true } : {}),
    ...(style.italics ? { italics: true } : {}),
    ...(style.size ? { size: style.size } : {}),
    ...(style.color ? { color: style.color } : {}),
    ...(breakBefore ? { break: 1 } : {}),
  });
}

/** Chữ có LaTeX/HTML an toàn → TextRun (đậm/nghiêng/gạch chân/chỉ số dưới/trên, xuống dòng). */
function rich(raw: string, style: RunStyle = {}, breakBefore = false): TextRun[] {
  const runs: InlineRun[] = inlineRuns(raw);
  return runs.map((r, i) => new TextRun({
    text: r.text,
    ...(style.bold || r.bold ? { bold: true } : {}),
    ...(style.italics || r.italics ? { italics: true } : {}),
    ...(r.underline ? { underline: {} } : {}),
    ...(r.subScript ? { subScript: true } : {}),
    ...(r.superScript ? { superScript: true } : {}),
    ...(style.size ? { size: style.size } : {}),
    ...(style.color ? { color: style.color } : {}),
    ...((r.breakBefore || (breakBefore && i === 0)) ? { break: 1 } : {}),
  }));
}

const BORDER = (color: string) => ({ style: BorderStyle.SINGLE, size: 4, color });
const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

function cellBorders(color: string) {
  const b = BORDER(color);
  return { top: b, bottom: b, left: b, right: b };
}

/** Co giãn độ rộng cột của mẫu (Letter, vùng chữ 9936) theo vùng chữ thực tế. */
function scaleCols(cols: readonly number[], W: number): number[] {
  const k = W / TPL.templateContentWidth;
  return cols.map((c) => Math.round(c * k));
}

function gridCell(
  children: Paragraph[],
  width: number,
  opts: { fill?: string; border?: string; margins?: [number, number]; rowSpan?: number; vAlign?: 'top' | 'center' } = {},
): TableCell {
  const [mv, mh] = opts.margins ?? [60, 80];
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: cellBorders(opts.border ?? TPL.colors.gridBorder),
    margins: { top: mv, bottom: mv, left: mh, right: mh },
    ...(opts.fill ? { shading: { fill: opts.fill, color: 'auto', type: 'clear' as const } } : {}),
    ...(opts.rowSpan && opts.rowSpan > 1 ? { rowSpan: opts.rowSpan } : {}),
    verticalAlign: opts.vAlign === 'center' ? VerticalAlign.CENTER : VerticalAlign.TOP,
    children,
  });
}

const center = (children: TextRun[], keepNext = false) => new Paragraph({ alignment: AlignmentType.CENTER, ...(keepNext ? { keepNext: true } : {}), children });

// ───────────────────────── PHẦN 1 ─────────────────────────
function headerBlocks(model: ExamTemplateModel, W: number): Block[] {
  const h = model.header;
  const [c1, c2] = scaleCols(TPL.headerTable.cols, W);

  const leftRuns: TextRun[] = [];
  const leftLines = [h.department, h.school].filter(Boolean);
  leftLines.forEach((t, i) => leftRuns.push(run(t, { bold: true }, i > 0)));
  if (h.officialLabel) leftRuns.push(run(h.officialLabel, { bold: true, size: 19 }, leftRuns.length > 0));
  const left = [
    center(leftRuns),
    center([run(`(Đề có ${model.part1Pages} trang)`, { italics: true, size: 19 })]),
  ];
  const rightLines = [h.examTitle, h.academicYear ? `NĂM HỌC ${h.academicYear}` : '', h.subjectLine].filter(Boolean);
  const right = [
    center(rightLines.map((t, i) => run(t, { bold: true }, i > 0))),
    center([run(h.durationLine, { italics: true, size: 19 })]),
  ];
  const table = new Table({
    width: { size: c1 + c2, type: WidthType.DXA },
    columnWidths: [c1, c2],
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.CENTER,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        height: { value: TPL.headerTable.rowHeight, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({ width: { size: c1, type: WidthType.DXA }, borders: { top: NONE, bottom: NONE, left: NONE, right: NONE }, children: left }),
          new TableCell({ width: { size: c2, type: WidthType.DXA }, borders: { top: NONE, bottom: NONE, left: NONE, right: NONE }, children: right }),
        ],
      }),
    ],
  });
  // Đường kẻ ngang bằng gạch nối cỡ 8 pt, màu xám 787878 (như mẫu): số gạch vừa bề rộng vùng chữ.
  const dashes = '-'.repeat(Math.max(40, Math.floor(W / 20 / (8 * 0.333))));
  return [
    table,
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 40, after: 80 },
      children: [run(dashes, { size: 16, color: TPL.colors.divider })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 160 },
      children: [run(
        `Họ và tên học sinh: .............................................................. Lớp: ................. Số báo danh: ……….............. Mã đề: ${h.examCode || '……….…'}`,
        { italics: true, size: 20 },
      )],
    }),
  ];
}

function partTitle(text: string, pageBreakBefore = false): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 120, after: 160 },
    keepNext: true,
    ...(pageBreakBefore ? { pageBreakBefore: true } : {}),
    children: [run(text, { bold: true, size: 26, color: TPL.colors.heading })],
  });
}

function sectionTitle(title: string, notes: string[], first: boolean, noteSize: number, line360 = false): Paragraph {
  return new Paragraph({
    spacing: { before: first ? 80 : 160, after: 80, ...(line360 ? { line: 360 } : {}) },
    keepNext: true,
    children: [
      run(title, { bold: true }),
      ...notes.map((n) => run(n, { italics: true, size: noteSize }, true)),
    ],
  });
}

/** Tùy chọn nội bộ khi dựng PHẦN 1: sổ hình đã in (mỗi tệp một sổ) + số La Mã của phần đang dựng. */
type PartOpts = ExamTemplateDocxOptions & { figures?: FigureRegistry; roman?: string };

function materialBlocks(it: TemplateItem, opts: PartOpts, model: ExamTemplateModel, W: number): Block[] {
  if (!opts.renderMaterial) return [];
  // Không nuốt lỗi: học liệu không dựng được (vd hình chưa gắn ảnh thật) thì không xuất Word.
  return opts.renderMaterial(it.question, {
    pageSize: model.pageSize, contentWidth: W, figures: opts.figures, where: `Câu ${it.number}, Phần ${opts.roman ?? ''}`.trim(),
  }) ?? [];
}

function passageBlock(it: TemplateItem): Block[] {
  if (!it.passage) return [];
  return [new Paragraph({ spacing: { before: 40, after: 40 }, keepNext: true, children: rich(it.passage) })];
}

function mcqBlocks(it: McqItem, model: ExamTemplateModel, W: number, opts: ExamTemplateDocxOptions): Block[] {
  const out: Block[] = [...passageBlock(it)];
  out.push(new Paragraph({
    spacing: { before: 40, after: 40 },
    keepNext: true,
    children: [run(`Câu ${it.number}. `, { bold: true }), ...rich(it.stem)],
  }));
  out.push(...materialBlocks(it, opts, model, W));
  const letters = ['A', 'B', 'C', 'D'];
  const opt = (i: number, breakBefore = false) => [run(`${letters[i]}. `, {}, breakBefore), ...rich(it.options[i] ?? '')];
  if (optionLayout(it.options, model.pageSize) === 'two') {
    // Mẫu: A/B dòng 1, C/D dòng 2, thụt 288; cột thứ hai đặt bằng điểm dừng tab ở giữa vùng chữ.
    const tab = TPL.optionIndent + Math.round((W - TPL.optionIndent) / 2);
    const rowPara = (a: number, b: number, last: boolean) => new Paragraph({
      indent: { left: TPL.optionIndent },
      spacing: { before: 20, ...(last ? {} : { after: 20 }) },
      tabStops: [{ type: TabStopType.LEFT, position: tab }],
      keepNext: !last,
      children: [...opt(a), new TextRun({ text: '\t' }), ...opt(b)],
    });
    out.push(rowPara(0, 1, false), rowPara(2, 3, true));
  } else {
    it.options.forEach((_, i) => out.push(new Paragraph({
      indent: { left: TPL.optionIndent },
      spacing: { before: 20, ...(i === it.options.length - 1 ? {} : { after: 20 }) },
      keepNext: i < it.options.length - 1,
      children: opt(i),
    })));
  }
  return out;
}

function tfBlocks(it: TfItem, model: ExamTemplateModel, W: number, opts: ExamTemplateDocxOptions): Block[] {
  const out: Block[] = [...passageBlock(it)];
  out.push(new Paragraph({
    spacing: { before: 80, after: 40 },
    keepNext: true,
    children: [run(`Câu ${it.number}. `, { bold: true }), ...rich(it.stem)],
  }));
  out.push(...materialBlocks(it, opts, model, W));
  it.items.forEach((s, i) => out.push(new Paragraph({
    indent: { left: TPL.optionIndent },
    spacing: { before: 20, after: 20 },
    keepNext: i < it.items.length - 1,
    children: [run(`${s.label}) `, { bold: true }), ...rich(s.statement)],
  })));
  return out;
}

function shortBlocks(it: ShortItem, model: ExamTemplateModel, W: number, opts: ExamTemplateDocxOptions): Block[] {
  return [
    ...passageBlock(it),
    new Paragraph({
      spacing: { before: 40, after: 40 },
      children: [run(`Câu ${it.number}. `, { bold: true }), ...rich(it.stem)],
    }),
    ...materialBlocks(it, opts, model, W),
  ];
}

function essayBlocks(it: EssayItem, model: ExamTemplateModel, W: number, opts: ExamTemplateDocxOptions): Block[] {
  const stemRuns = rich(it.stem);
  const material = materialBlocks(it, opts, model, W);
  const partRuns = (first: boolean) => it.parts.flatMap((p, i) => [
    run(`${p.label}) ${p.point !== undefined ? `(${viScore(p.point)} điểm) ` : ''}`, {}, !(first && i === 0)),
    ...rich(p.text),
  ]);
  if (!material.length) {
    return [...passageBlock(it), new Paragraph({
      spacing: { before: 80 },
      children: [run(`Câu ${it.number} (${viScore(it.score)} điểm). `, { bold: true }), ...stemRuns, ...partRuns(stemRuns.length === 0)],
    })];
  }
  // Có học liệu: câu dẫn → học liệu → các ý.
  const out: Block[] = [...passageBlock(it), new Paragraph({
    spacing: { before: 80 },
    keepNext: true,
    children: [run(`Câu ${it.number} (${viScore(it.score)} điểm). `, { bold: true }), ...stemRuns],
  }), ...material];
  if (it.parts.length) out.push(new Paragraph({ children: partRuns(true) }));
  return out;
}

function part1Blocks(model: ExamTemplateModel, W: number, opts: ExamTemplateDocxOptions): Block[] {
  const out: Block[] = [...headerBlocks(model, W), partTitle('PHẦN 1: ĐỀ KIỂM TRA')];
  // Một sổ hình cho cả đề: cùng hình chỉ in đầy đủ ở câu đầu tiên dùng hình (theo thứ tự đề này/mã đề này)
  const figures = createFigureRegistry();
  model.sections.forEach((sec, si) => {
    out.push(sectionTitle(sec.title, sec.instruction ? [sec.instruction] : [], si === 0, 20));
    const opts2: PartOpts = { ...opts, figures, roman: sec.roman };
    for (const it of sec.items) {
      const opts = opts2;
      if (it.kind === 'mcq') out.push(...mcqBlocks(it, model, W, opts));
      else if (it.kind === 'tf') out.push(...tfBlocks(it, model, W, opts));
      else if (it.kind === 'short') out.push(...shortBlocks(it, model, W, opts));
      else out.push(...essayBlocks(it, model, W, opts));
    }
  });
  out.push(
    new Paragraph({ spacing: { before: 80 }, children: [] }),
    center([run('------------------- HẾT -------------------', { bold: true, italics: true, size: 19 })]),
    center([run('(Cán bộ coi thi không giải thích gì thêm)', { italics: true, size: 19 })]),
  );
  return out;
}

// ───────────────────────── PHẦN 2 ─────────────────────────
/** Bảng đáp án 8 câu/hàng: hàng "Câu" nền xám EAECEE, hàng "Đáp án" chữ đỏ đậm B40000 (như mẫu). */
function answerGrid(numbersAndAnswers: Array<{ n: number; a: string }>, W: number): Table {
  const perRow = 8;
  const colW = Math.floor(W / (perRow + 1));
  const widths = [...Array(perRow).fill(colW), W - colW * perRow];
  const rows: TableRow[] = [];
  for (let start = 0; start < numbersAndAnswers.length; start += perRow) {
    const chunk = numbersAndAnswers.slice(start, start + perRow);
    const pad = (arr: string[]) => [...arr, ...Array(perRow - arr.length).fill('')];
    const nums = pad(chunk.map((x) => String(x.n)));
    const ans = pad(chunk.map((x) => x.a));
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        gridCell([center([run('Câu', { bold: true })])], widths[0], { fill: TPL.colors.mcqHeadFill }),
        ...nums.map((t, i) => gridCell([center(t ? [run(t, { bold: true })] : [])], widths[i + 1], { fill: TPL.colors.mcqHeadFill })),
      ],
    }));
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        gridCell([center([run('Đáp án', { bold: true, color: TPL.colors.answer })])], widths[0]),
        ...ans.map((t, i) => gridCell([center(t ? rich(t, { bold: true, color: TPL.colors.answer }) : [])], widths[i + 1])),
      ],
    }));
  }
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.CENTER,
    rows,
  });
}

function headRow(labels: string[], widths: number[]): TableRow {
  return new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: labels.map((l, i) => gridCell([center([run(l, { bold: true })])], widths[i], { fill: TPL.colors.tableHeadFill })),
  });
}

function tfKeyTable(sec: TemplateSection, W: number): Table {
  const widths = scaleCols(TPL.tfTableCols, W);
  const rows: TableRow[] = [headRow(['Câu hỏi', 'Lệnh hỏi', 'Đáp án', 'Hướng dẫn giải thích ngắn gọn'], widths)];
  for (const it of sec.items as TfItem[]) {
    const items = it.items.length ? it.items : [{ label: '', statement: '', isCorrect: undefined, explanation: '' }];
    items.forEach((s, i) => {
      const verdict = s.isCorrect === true ? 'ĐÚNG' : s.isCorrect === false ? 'SAI' : '?';
      const color = s.isCorrect === true ? TPL.colors.true : s.isCorrect === false ? TPL.colors.false : undefined;
      // Giữ trọn nhóm ý của một câu trên cùng trang (keepNext ở mọi hàng trừ hàng cuối nhóm).
      const kn = i < items.length - 1;
      rows.push(new TableRow({
        cantSplit: true,
        children: [
          ...(i === 0 ? [gridCell([center([
            run(`Câu ${it.number}`, { bold: true }),
            run(`(${viScore(it.score)} điểm)`, { bold: true }, true),
          ], kn)], widths[0], { rowSpan: items.length })] : []),
          gridCell([center([run(s.label ? `${s.label})` : '', { bold: true })], kn)], widths[1]),
          gridCell([center([run(verdict, { bold: true, ...(color ? { color } : {}) })], kn)], widths[2]),
          // Giải thích: chỉ lấy từ dữ liệu ý (explanation); thiếu thì để trống.
          gridCell([new Paragraph({ ...(kn ? { keepNext: true } : {}), children: s.explanation ? rich(s.explanation) : [] })], widths[3]),
        ],
      }));
    });
  }
  return new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, alignment: AlignmentType.CENTER, rows });
}

function shortKeyTable(sec: TemplateSection, W: number): Table {
  const base = scaleCols(TPL.tfTableCols, W);
  const widths = [base[0], base[1] + base[2], base[3]];
  const rows: TableRow[] = [headRow(['Câu hỏi', 'Đáp án', 'Hướng dẫn giải thích ngắn gọn'], widths)];
  for (const it of sec.items as ShortItem[]) {
    rows.push(new TableRow({
      cantSplit: true,
      children: [
        gridCell([center([run(`Câu ${it.number}`, { bold: true }), run(`(${viScore(it.score)} điểm)`, { bold: true }, true)])], widths[0]),
        gridCell([center(rich(it.answer, { bold: true, color: TPL.colors.answer }))], widths[1]),
        gridCell([new Paragraph({ children: it.explanation ? rich(it.explanation) : [] })], widths[2]),
      ],
    }));
  }
  return new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, alignment: AlignmentType.CENTER, rows });
}

function essayKey(it: EssayItem, W: number): Block[] {
  const widths = scaleCols(TPL.essayTableCols, W);
  const out: Block[] = [new Paragraph({
    spacing: { before: 80, after: 40 },
    keepNext: true,
    children: [run(`Câu ${it.number} (${viScore(it.score)} điểm):`, { bold: true })],
  })];
  if (!it.rubric.length) return out; // không bịa barem (cổng answerIntegrity đã chặn trường hợp này khi xuất)
  out.push(new Table({
    width: { size: widths[0] + widths[1], type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.CENTER,
    rows: it.rubric.map((r) => new TableRow({
      cantSplit: true,
      children: [
        gridCell([new Paragraph({ children: [run('• '), ...rich(r.detail)] })], widths[0], { border: TPL.colors.rubricBorder, margins: [40, 60] }),
        gridCell([center([run(`${viScore(r.point)} điểm`, { bold: true })])], widths[1], { border: TPL.colors.rubricBorder, margins: [40, 60], vAlign: 'center' }),
      ],
    })),
  }));
  return out;
}

function part2Blocks(model: ExamTemplateModel, W: number): Block[] {
  const out: Block[] = [partTitle('PHẦN 2: ĐÁP ÁN - HƯỚNG DẪN CHẤM', true)];
  model.sections.forEach((sec, si) => {
    if (sec.kind === 'tf') {
      out.push(sectionTitle(sec.keyTitle, [], si === 0, 20));
      out.push(new Paragraph({
        spacing: { before: 20, after: 80 },
        keepNext: true,
        children: sec.keyNotes.map((n, i) => run(n, { italics: true, size: 19 }, i > 0)),
      }));
      out.push(tfKeyTable(sec, W));
    } else {
      out.push(sectionTitle(sec.keyTitle, sec.keyNotes, si === 0, 20, si === 0));
      if (sec.kind === 'mcq') out.push(answerGrid((sec.items as McqItem[]).map((it) => ({ n: it.number, a: it.answer })), W));
      else if (sec.kind === 'short') out.push(shortKeyTable(sec, W));
      else (sec.items as EssayItem[]).forEach((it) => out.push(...essayKey(it, W)));
    }
  });
  out.push(new Paragraph({ children: [] }));
  return out;
}

// ───────────────────────── Tài liệu ─────────────────────────
export function buildExamTemplateDocxFromModel(model: ExamTemplateModel, opts: ExamTemplateDocxOptions = {}): Document {
  const W = contentWidth(model.pageSize);
  const page = TPL.page[model.pageSize];
  const children: Block[] = [...part1Blocks(model, W, opts)];
  if (model.mode === 'full') {
    children.push(...part2Blocks(model, W));
    const questions = model.sections.flatMap((sec) => sec.items.map((it) => it.question));
    children.push(...(opts.part2Appendix?.(questions, { pageSize: model.pageSize, contentWidth: W }) ?? []));
  }
  return new Document({
    creator: 'Ra đề kiểm tra CV 7991',
    title: `${model.header.examTitle} - Mã đề ${model.header.examCode}`.trim(),
    // Như mẫu (settings.xml: compatibilityMode 14) → giãn dòng 1,15 tính trên cả khoảng đệm dòng của phông.
    compatabilityModeVersion: 14,
    styles: {
      default: {
        document: {
          run: { font: TPL.font, size: TPL.size, color: '000000' },
          paragraph: { spacing: { after: TPL.paraAfter, line: TPL.lineAuto } },
        },
      },
    },
    sections: [{
      properties: {
        page: {
          size: { width: page.width, height: page.height },
          margin: {
            top: TPL.marginTopBottom,
            bottom: TPL.marginTopBottom,
            left: TPL.marginLeftRight,
            right: TPL.marginLeftRight,
            header: TPL.headerFooter,
            footer: TPL.headerFooter,
            gutter: 0,
          },
        },
      },
      children,
    }],
  });
}

/**
 * Dựng Word đề theo form chuẩn cho MỘT mã đề: `questions` là câu hỏi của đúng mã đó (đã trộn),
 * nên đáp án Phần 2 khớp mã. Số câu/điểm từng phần lấy từ đề thực tế.
 */
export function buildExamTemplateDocx(
  config: ExamConfig,
  questions: QuestionItem[],
  options: ExamTemplateDocxOptions = {},
): Document {
  return buildExamTemplateDocxFromModel(buildExamTemplateModel(config, questions, options), options);
}
