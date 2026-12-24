/* Tải riêng câu có bản vẽ ra Word: mỗi mã một hình, một bộ số, đáp án ghi ở cuối. */
import { codeName } from './codeName';
import { AlignmentType, Document, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import type { QuestionItem } from '../types/exam';
import { saveBlob } from './wordMau';

type Drawn = Pick<QuestionItem, 'question' | 'correctAnswer' | 'explanation' | 'options' | 'subItems' | 'figure'> & { code: string };

export async function downloadDrawnWord(list: Drawn[], name: string): Promise<void> {
  const line = (text: string, bold = '', extra: { keepNext?: boolean } = {}) => new Paragraph({ ...extra, spacing: { after: 60 }, children: [...(bold ? [new TextRun({ text: bold, bold: true })] : []), new TextRun(text)] });
  const picture = (f: NonNullable<Drawn['figure']>) => {
    const width = Math.round((f.widthCm! / 2.54) * 96);
    return new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 80 }, children: [new ImageRun({ type: 'png', data: Uint8Array.from(atob(f.dataUrl.split(',')[1]), (c) => c.charCodeAt(0)), transformation: { width, height: Math.round((width * f.height) / f.width) } })] });
  };
  const children = [
    ...list.flatMap((q) => [
      line(q.question, `${codeName(q.code)}. `, { keepNext: true }), picture(q.figure!),
      ...(q.options ?? []).map((o, i) => line(`${'ABCD'[i]}. ${o}`)), ...(q.subItems ?? []).map((s) => line(`${s.label}) ${s.statement}`)),
    ]),
    line('', 'ĐÁP ÁN'), ...list.map((q) => line(`${q.correctAnswer}. ${q.explanation}`, `${codeName(q.code)}: `)),
  ];
  const doc = new Document({
    styles: { default: { document: { run: { font: 'Times New Roman', size: 24 } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
  });
  saveBlob(await Packer.toBlob(doc), name);
}
