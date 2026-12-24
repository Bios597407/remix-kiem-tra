import React, { useState } from 'react';
import { Key, CheckCircle2, AlertCircle, X, Sparkles } from 'lucide-react';
import { useDialog } from '../utils/useDialog';
import { useToast } from './Toast';
import { translateErrorToVietnamese } from '../services/aiGenerator';
import { FALLBACK_MODELS, DEFAULT_MODEL } from '../utils/geminiModels';

interface ApiKeyModalProps {
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
}

type Result = { kind: 'ok' | 'invalid' | 'unsure'; msg: string };

/** Thử gọi thật một câu ngắn. invalid: Google từ chối mã; unsure: chưa kiểm được (mất mạng, hết lượt, máy chủ bận). */
async function testKey(key: string): Promise<Result> {
  let last = '';
  for (const model of new Set([DEFAULT_MODEL, ...FALLBACK_MODELS])) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: 'Trả về: OK' }] }] }),
      });
      if (res.ok) return { kind: 'ok', msg: `Kết nối được với Gemini (mô hình ${model}).` };
      last = (await res.json().catch(() => ({}))).error?.message || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(last))) return { kind: 'invalid', msg: translateErrorToVietnamese(last.includes('API key') ? last : `403 ${last}`) };
    } catch (error) {
      return { kind: 'unsure', msg: translateErrorToVietnamese(error instanceof Error ? error.message : String(error)) };
    }
  }
  return { kind: 'unsure', msg: translateErrorToVietnamese(last) };
}

const HAS_DEFAULT = !!(import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();     // bản app có cài sẵn mã dùng chung hay không

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({ onClose, apiKey, onSaveApiKey }) => {
  const toast = useToast();
  const dialog = useDialog('Cấu hình AI', onClose);
  const [inputKey, setInputKey] = useState(apiKey);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<Result>();
  const key = inputKey.trim();

  const check = async (): Promise<Result> => {
    if (!key) return { kind: 'invalid', msg: 'Chưa có mã. Dán mã Gemini API Key lấy ở aistudio.google.com vào ô bên trên.' };
    setTesting(true);
    setTestResult(undefined);
    try { return await testKey(key); } finally { setTesting(false); }
  };

  const handleSave = async () => {
    const result = await check();
    if (result.kind === 'invalid') { setTestResult({ ...result, msg: `CHƯA lưu. ${result.msg}` }); return; }
    onSaveApiKey(key);
    if (result.kind === 'ok') toast.success('Mã dùng được, đã lưu trên trình duyệt này.');
    else toast.info(`Đã lưu mã nhưng chưa kiểm tra được: ${result.msg}`);
    onClose();
  };

  const handleClear = () => {
    setInputKey('');
    onSaveApiKey('');
    setTestResult(undefined);
    toast.info(HAS_DEFAULT ? 'Đã xóa mã riêng. App dùng mã cài sẵn.' : 'Đã xóa mã khỏi trình duyệt này. Các nút dùng AI sẽ không chạy cho tới khi dán mã mới.');
  };

  return (
    <div {...dialog} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center space-x-2">
            <div className="rounded-lg bg-blue-100 p-2 text-blue-700">
              <Key className="h-5 w-5"/>
            </div>
            <div>
              <h3 className="font-bold text-slate-800">Cấu hình Gemini API Key</h3>
              <p className="text-xs text-slate-500">Google Generative Language API</p>
            </div>
          </div>
          <button
            aria-label="Đóng cửa sổ"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5"/>
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {HAS_DEFAULT ? 'Mã Gemini API Key (để trống thì dùng mã cài sẵn)' : 'Mã Gemini API Key (bắt buộc để dùng AI)'}
            </label>
            <input
              type="password"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              aria-label="Mã Gemini API Key"
              placeholder="Dán mã bắt đầu bằng AIza..."
              className="w-full rounded-lg border border-slate-300 p-2.5 text-sm font-mono focus:border-blue-500 focus:outline-hidden focus:ring-2 focus:ring-blue-100"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Lấy mã ở aistudio.google.com, mục Get API key.
            </p>
          </div>

          <div className="rounded-xl bg-blue-50/70 p-3.5 border border-blue-200/80 text-xs text-blue-900 space-y-1.5">
            <div className="flex items-center font-semibold text-blue-800 space-x-1.5">
              <Sparkles className="h-4 w-4"/>
              <span>Kết nối Gemini AI ({DEFAULT_MODEL}):</span>
            </div>
            <p>• Mã chỉ lưu trên trình duyệt này và chỉ gửi tới Google.</p>
            <p>• Chưa có mã thì vẫn dựng ma trận, đặc tả, sửa đề, xuất Word được. Các việc cần mã: phân tích tài liệu, tạo đề, kiểm đề, tự cắt hình, đề cương AI.</p>
            <p>• Bấm Lưu thì app thử mã trước; mã sai sẽ không lưu.</p>
          </div>

          {testResult && (
            <div
              className={`rounded-lg p-3 text-xs flex items-start space-x-2 border ${
                testResult.kind === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {testResult.kind === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5"/>
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5"/>
              )}
              <span>{testResult.msg}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => void check().then(setTestResult)}
              disabled={testing}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
            >
              {testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
            </button>

            <div className="flex items-center space-x-2">
              <button type="button" onClick={onClose} className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100">Đóng</button>
              {apiKey && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-500 hover:text-rose-600"
                >
                  Xóa Key
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={testing}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 shadow-sm"
              >
                Lưu cấu hình
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ApiKeyModal;