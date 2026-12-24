import React, { useState } from 'react';
import {
  Printer,
  Download,
  FileDown,
  X,
  FileText,
  CheckCircle,
  Grid,
  ListTree,
  BookOpen,
  Layers,
  Copy,
} from 'lucide-react';
import {
  QuestionItem,
  ExamConfig,
  ChuDeItem,
  CauItem,
  LuatConfig,
} from '../types/exam';
import { downloadDe } from '../utils/deMau';
import DeTheoMau from './DeTheoMau';
import { useToast } from './Toast';
import { usePrintSheet } from '../utils/usePrintSheet';
import OfficialMatrixTable from './OfficialMatrixTable';
import OfficialSpecificationTable from './OfficialSpecificationTable';

export type PrintDocType = 'exam' | 'answers' | 'matrix' | 'spec' | 'study_guide' | 'full';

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

interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  docType?: PrintDocType;
  config: ExamConfig;
  questions: QuestionItem[];
  chuDeList?: ChuDeItem[];
  cauList?: CauItem[];
  luat?: LuatConfig;
  examCode?: string;
  releaseMessage?: string;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  isOpen,
  onClose,
  docType = 'exam',
  config,
  questions,
  chuDeList = [],
  cauList = [],
  luat,
  examCode = '101',
  releaseMessage,
}) => {
  const toast = useToast();
  const [activeDocType, setActiveDocType] = useState<PrintDocType>(docType);
  const sheet = usePrintSheet<HTMLDivElement>();

  if (!isOpen) return null;

  const activeLuat = luat || config.luat || DEFAULT_LUAT;

  const handlePrint = () => {
    window.print();
  };

  const getDisplayScaleStyle = (scale?: 'compact' | 'standard' | 'relaxed') => {
    switch (scale) {
      case 'compact':
        return { fontSize: '16px', lineHeight: 1.35 };
      case 'relaxed':
        return { fontSize: '20px', lineHeight: 1.65 };
      case 'standard':
      default:
        return { fontSize: '18px', lineHeight: 1.5 };
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between no-print border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-blue-400" />
            <h2 className="font-bold text-sm uppercase tracking-wide text-slate-100">
              XEM TRƯỚC VÀ IN ẤN TÀI LIỆU CHUẨN A4
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs transition shadow-xs flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>In Ngay (A4)</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Document Switcher Toolbar */}
        <div className="no-print bg-slate-100 border-b border-slate-200 p-2 flex flex-wrap items-center justify-between gap-1.5 text-xs font-bold">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'exam', label: 'Đề kiểm tra', icon: FileText },
              { id: 'answers', label: 'Đáp án & Lời giải', icon: CheckCircle },
              { id: 'matrix', label: 'Ma trận', icon: Grid },
              { id: 'spec', label: 'Bản đặc tả', icon: ListTree },
              { id: 'full', label: 'Trọn bộ Hồ sơ', icon: Layers },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeDocType === item.id;
              const unavailable = !!releaseMessage && item.id !== 'matrix' && item.id !== 'spec';
              return (
                <button
                  key={item.id}
                  disabled={unavailable}
                  title={unavailable ? releaseMessage : undefined}
                  onClick={() => setActiveDocType(item.id as PrintDocType)}
                  className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!!releaseMessage}
            onClick={() => downloadDe(config, questions, examCode)}
            className="px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="Tải ngay file Word (.docx) theo đúng Form Trình Bày Chuẩn 100%"
          >
            <Download className="w-3.5 h-3.5 text-amber-300" />
            <span>Xuất đề (theo form chuẩn)</span>
          </button>
        </div>

        {/* Printable Paper Area */}
        <div className="p-8 overflow-y-auto flex-1 bg-slate-100 font-sans">
          <div ref={sheet} className="max-w-[210mm] mx-auto bg-white p-10 shadow-lg rounded-sm print-sheet text-slate-900 space-y-6" style={getDisplayScaleStyle(config.appUiScale)}>
            {/* View 1 và 2: ĐỀ KIỂM TRA, ĐÁP ÁN – HƯỚNG DẪN CHẤM */}
            {(activeDocType === 'exam' || activeDocType === 'full') && (
              <DeTheoMau config={config} questions={questions} examCode={examCode} phan="examOnly" />
            )}
            {(activeDocType === 'answers' || activeDocType === 'full') && (
              <DeTheoMau config={config} questions={questions} examCode={examCode} phan="answersOnly"
                className={activeDocType === 'full' ? 'page-break-before' : ''} />
            )}

            {/* View 3: MA TRẬN */}
            {(activeDocType === 'matrix' || activeDocType === 'full') && (
              <div className={`print-landscape space-y-4 ${activeDocType === 'full' ? 'pt-8 border-t-2 border-slate-300 page-break-before print:border-0 print:pt-0' : ''}`}>
                <OfficialMatrixTable
                  config={config}
                  chuDeList={chuDeList}
                  cauList={cauList}
                  luat={activeLuat}
                  activeCompetencies={config.nangLuc}
                />
              </div>
            )}

            {/* View 4: BẢN ĐẶC TẢ */}
            {(activeDocType === 'spec' || activeDocType === 'full') && (
              <div className={`print-landscape space-y-4 ${activeDocType === 'full' ? 'pt-8 border-t-2 border-slate-300 page-break-before print:border-0 print:pt-0' : ''}`}>
                <OfficialSpecificationTable
                  config={config}
                  chuDeList={chuDeList}
                  cauList={cauList}
                  luat={activeLuat}
                  activeCompetencies={config.nangLuc}
                />
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-100 border-t border-slate-200 flex justify-end no-print">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs transition"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrintPreviewModal;
