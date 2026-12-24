import React, { useState } from 'react';
import { Download, Printer, X, FileCheck, Sliders, ChevronDown, ChevronUp } from 'lucide-react';
import { QuestionItem, ExamConfig, ShuffledExamCode } from '../types/exam';
import { deFileName, downloadDe } from '../utils/deMau';
import DeTheoMau from './DeTheoMau';
import { usePrintSheet } from '../utils/usePrintSheet';
import { downloadAllExamCodesZip } from '../utils/multiCodeExporter';

interface StandardExamExporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ExamConfig;
  questions: QuestionItem[];
  onChangeConfig?: (updated: ExamConfig) => void;
  shuffledCodes?: ShuffledExamCode[];
  initialExamCode?: string;
}

export const StandardExamExporterModal: React.FC<StandardExamExporterModalProps> = ({
  isOpen,
  onClose,
  config,
  questions,
  onChangeConfig,
  shuffledCodes = [],
  initialExamCode = '101',
}) => {
  const [pageSize, setPageSize] = useState<'A4' | 'Letter'>(config.pageSize || 'A4');
  const sheet = usePrintSheet<HTMLDivElement>(pageSize);

  // Unit configuration state (saved in user config, editable per exam, default pre-filled)
  const [department, setDepartment] = useState<string>(
    config.departmentName || 'SỞ GIÁO DỤC & ĐÀO TẠO TPHCM'
  );
  const [school, setSchool] = useState<string>(
    config.schoolName || 'TRƯỜNG THPT VÕ TRƯỜNG TOẢN'
  );
  const [showOfficial, setShowOfficial] = useState<boolean>(
    config.showOfficialBadge !== false
  );
  const [examCode, setExamCode] = useState<string>(
    shuffledCodes.find((code) => code.code === initialExamCode)?.code || shuffledCodes[0]?.code || '101'
  );
  const [examTitle, setExamTitle] = useState<string>(
    config.examTitle || 'ĐỀ KIỂM TRA ĐỊNH KỲ GIỮA HỌC KỲ I'
  );
  const [academicYear, setAcademicYear] = useState<string>(
    config.academicYear || '2026 - 2027'
  );
  const [duration, setDuration] = useState<number>(config.durationMinutes || 45);
  const [showUnitConfig, setShowUnitConfig] = useState<boolean>(false);
  const [manualPageInput, setManualPageInput] = useState<string>(
    config.manualPageCount !== undefined ? String(config.manualPageCount) : ''
  );

  const [fontScale, setFontScale] = useState<'compact' | 'standard' | 'relaxed'>(
    (config.appUiScale as any) || 'standard'
  );

  const effectiveCodes = shuffledCodes;
  const activeQuestions = effectiveCodes.find((code) => code.code === examCode)?.questions || questions;

  const getScaleStyle = (scale: 'compact' | 'standard' | 'relaxed') => {
    switch (scale) {
      case 'compact':
        return { fontSize: '14px', lineHeight: 1.35 };
      case 'relaxed':
        return { fontSize: '18px', lineHeight: 1.65 };
      case 'standard':
      default:
        return { fontSize: '16px', lineHeight: 1.5 };
    }
  };

  const getUpdatedConfig = (): ExamConfig => ({
    ...config,
    departmentName: department,
    schoolName: school,
    showOfficialBadge: showOfficial,
    examTitle,
    academicYear,
    durationMinutes: duration,
    pageSize,
    manualPageCount: manualPageInput.trim() !== '' ? parseInt(manualPageInput, 10) : undefined,
  });

  const handleDownloadDocx = () => {
    const updated = getUpdatedConfig();
    if (onChangeConfig) onChangeConfig(updated);
    downloadDe(updated, activeQuestions, examCode);
  };

  const handleDownloadZip = () => {
    const targetCodes = effectiveCodes.length > 0 ? effectiveCodes : shuffledCodes;
    if (targetCodes && targetCodes.length > 0) {
      const updated = getUpdatedConfig();
      if (onChangeConfig) onChangeConfig(updated);
      downloadAllExamCodesZip(updated, targetCodes, { mode: 'full' });
    }
  };

  const handlePrint = () => {
    const updated = getUpdatedConfig();
    if (onChangeConfig) onChangeConfig(updated);
    window.print();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 sm:p-5 backdrop-blur-xs">
      <div className="flex flex-col w-full max-w-5xl max-h-[95vh] bg-slate-200 rounded-2xl shadow-2xl border border-slate-300 overflow-hidden">
        {/* Modal Top Bar */}
        <div className="no-print flex items-center justify-between px-6 py-3.5 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white shadow-md">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-500/20 rounded-xl border border-blue-400/30">
              <FileCheck className="h-5 w-5 text-blue-300" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black flex items-center gap-2">
                Xuất Đề Kiểm Tra Theo Form Trình Bày Chuẩn 100%
                <span className="text-[10px] font-bold bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full">
                  Khuôn Cố Định CV 7991
                </span>
                {effectiveCodes && effectiveCodes.length > 1 && (
                  <span className="text-[10px] font-bold bg-blue-500 text-white px-2 py-0.5 rounded-full">
                    {effectiveCodes.length} Mã Đề
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-blue-200">
                Theo đúng file mẫu đề kiểm tra • Times New Roman 11pt
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Code Selector Strip if codes exist */}
        {effectiveCodes && effectiveCodes.length > 0 && (
          <div className="no-print bg-slate-800 text-white px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-700">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-amber-300">Chọn mã đề xuất:</span>
              <div className="flex flex-wrap gap-1">
                {effectiveCodes.map((c, idx) => (
                  <button
                    key={c.code}
                    onClick={() => setExamCode(c.code)}
                    className={`px-2.5 py-1 rounded font-black text-xs transition cursor-pointer ${
                      examCode === c.code
                        ? 'bg-blue-600 text-white shadow-xs ring-1 ring-blue-300'
                        : 'bg-slate-700 text-slate-300 hover:bg-slate-600 hover:text-white'
                    }`}
                  >
                    {idx === 0 ? `⭐ Mã ${c.code}` : `Mã ${c.code}`}
                  </button>
                ))}
              </div>
            </div>

            {effectiveCodes.length > 1 && (
              <button
                onClick={handleDownloadZip}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition flex items-center gap-1 cursor-pointer"
                title="Tải gói ZIP trọn bộ tất cả các mã đề"
              >
                <Download className="w-3.5 h-3.5 text-amber-200" />
                <span>📦 Tải Toàn Bộ {effectiveCodes.length} Mã (.ZIP)</span>
              </button>
            )}
          </div>
        )}

        {/* Main Toolbar & Action Strip */}
        <div className="no-print bg-white border-b border-slate-300 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            {/* Unit Config Toggle Button */}
            <button
              onClick={() => setShowUnitConfig(!showUnitConfig)}
              className="px-3 py-1.5 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-900 font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Sliders className="w-3.5 h-3.5 text-indigo-600" />
              <span>Cấu hình Đơn vị & Đề</span>
              {showUnitConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {/* Paper Size Selector */}
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">Khổ giấy:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  const val = e.target.value as 'A4' | 'Letter';
                  setPageSize(val);
                  if (onChangeConfig) onChangeConfig({ ...config, pageSize: val });
                }}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-semibold text-slate-800 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none"
              >
                <option value="A4">A4 (21,0 × 29,7 cm)</option>
                <option value="Letter">Letter (21,59 × 27,94 cm)</option>
              </select>
            </div>

          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-3.5 py-1.5 bg-slate-700 hover:bg-slate-800 text-white font-bold rounded-lg text-xs transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4 text-slate-300" />
              <span>In Mã {examCode}</span>
            </button>

            <button
              onClick={handleDownloadDocx}
              className="px-4 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black rounded-lg text-xs transition flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <Download className="w-4 h-4 text-amber-300" />
              <span>Tải Word Mã {examCode}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Unit Config Fields */}
        {showUnitConfig && (
          <div className="no-print bg-indigo-50/70 border-b border-indigo-200 px-6 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs animate-fadeIn">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Cơ quan quản lý:</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="VD: SỞ GIÁO DỤC & ĐÀO TẠO TPHCM"
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Tên trường:</label>
              <input
                type="text"
                value={school}
                onChange={(e) => setSchool(e.target.value)}
                placeholder="VD: TRƯỜNG THPT VÕ TRƯỜNG TOẢN"
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Tên kỳ kiểm tra:</label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="VD: ĐỀ KIỂM TRA ĐỊNH KỲ GIỮA HỌC KỲ I"
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Mã đề / Năm học:</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={examCode}
                  onChange={(e) => setExamCode(e.target.value)}
                  placeholder="Mã đề"
                  className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-bold text-center text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="Năm học"
                  className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between pt-2 gap-3 border-t border-indigo-200/60">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showOfficial}
                  onChange={(e) => setShowOfficial(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 border-slate-300"
                />
                <span className="font-bold text-indigo-950">
                  Hiển thị dòng &quot;ĐỀ CHÍNH THỨC&quot; ở góc trái đề
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1">
                    <span>Số trang đề (Phần 1):</span>
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    placeholder="tự tính"
                    value={manualPageInput}
                    onChange={(e) => setManualPageInput(e.target.value)}
                    className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 font-bold text-center text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700">Thời gian làm bài:</span>
                  <input
                    type="number"
                    min="15"
                    max="180"
                    step="5"
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value) || 45)}
                    className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 font-bold text-center text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                  <span className="font-semibold text-slate-600">phút</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Live Paper Preview Sheet */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-200">
          <div
            ref={sheet}
            className={`mx-auto bg-white shadow-xl rounded-xs print-sheet text-black font-serif scale-${fontScale} ${
              pageSize === 'Letter' ? 'max-w-[215.9mm]' : 'max-w-[210mm]'
            }`}
            style={{
              paddingTop: '1.91cm',
              paddingBottom: '1.91cm',
              paddingLeft: '2.03cm',
              paddingRight: '2.03cm',
              fontFamily: "'Times New Roman', Times, serif",
              color: '#000000',
              ...getScaleStyle(fontScale),
            }}
          >
            <DeTheoMau config={getUpdatedConfig()} questions={activeQuestions} examCode={examCode} />
          </div>
        </div>

        {/* Modal Bottom Bar */}
        <div className="no-print px-6 py-3 bg-white border-t border-slate-300 flex justify-between items-center text-xs">
          <span className="text-slate-500 font-medium">
            Tên file Word tự động: <strong>{deFileName(config, examCode)}</strong>
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white font-bold rounded-lg transition cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};

export default StandardExamExporterModal;
