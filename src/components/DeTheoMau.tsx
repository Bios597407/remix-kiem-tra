import React, { useMemo } from 'react';
import type { ExamConfig, QuestionItem } from '../types/exam';
import { deHtml, type PhanDe } from '../utils/deMau';

interface DeTheoMauProps {
  config: ExamConfig;
  questions: QuestionItem[];
  examCode: string;
  phan?: PhanDe;
  className?: string;
}

/** Đề / đáp án đúng bố cục file mẫu: cùng một nguồn với file Word tải về. */
export const DeTheoMau: React.FC<DeTheoMauProps> = ({ config, questions, examCode, phan = 'full', className = '' }) => {
  const html = useMemo(() => deHtml(config, questions, examCode, phan), [config, questions, examCode, phan]);
  return <div
    className={`mx-auto max-w-[175mm] bg-white text-black [&_.katex]:text-[1.05em] ${className}`}
    style={{ fontFamily: '"Times New Roman", Tinos, serif', fontSize: '11pt', lineHeight: 1.25 }}
    dangerouslySetInnerHTML={{ __html: html }}
  />;
};

export default DeTheoMau;
