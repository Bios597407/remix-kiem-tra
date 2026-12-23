import mammoth from 'mammoth';

import type { OcrInfo } from '../types/exam';
import { letterCount, MIN_READABLE_LETTERS, ocrDocContent, SCAN_NEEDS_KEY_MESSAGE } from './sourceMatcher';
import { loadPdf, pdfTextPages, readScanWithAi, type OcrProgress } from './ocr';

/**
 * Utility to extract text from files in browser (TXT, DOCX via mammoth, PDF via pdf.js tự phục vụ).
 * Ảnh và PDF scan: CHỈ AI đọc trang (Gemini, cần khóa), qua parseUploadedFile (src/utils/ocr.ts).
 */

const isImageFile = (file: File) => file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);

/** Số chữ cái tối thiểu để một trang PDF được coi là có lớp chữ. */
const MIN_PAGE_LETTERS = 30;

/** PDF không có lớp chữ (hoặc quá ít chữ / quá nửa số trang trống chữ) → coi là bản scan, cần AI đọc trang. */
export function isScannedPdf(pageTexts: string[]): boolean {
  if (!pageTexts.length) return false;
  const total = pageTexts.reduce((n, t) => n + letterCount(t), 0);
  const textPages = pageTexts.filter((t) => letterCount(t) >= MIN_PAGE_LETTERS).length;
  return total < MIN_READABLE_LETTERS || textPages < pageTexts.length / 2;
}

const joinPdfPages = (pageTexts: string[]) => pageTexts.map((t, i) => `[Trang ${i + 1}]: ${t}`).join('\n\n');

export interface ParsedUpload {
  content: string;
  mimeType?: string;
  ocr?: OcrInfo;
  /** Ảnh/PDF scan nhưng chưa có khóa Gemini: KHÔNG đọc, tệp không tính là có chữ. */
  scanNeedsKey?: boolean;
}

export interface ParseUploadOptions {
  onOcrProgress?: (p: OcrProgress) => void;
  signal?: AbortSignal;
  /** Khóa Gemini: bắt buộc để đọc ảnh/PDF scan (AI đọc trang). */
  aiApiKey?: string;
}

/** Kết quả cho ảnh/PDF scan tải lên khi chưa có khóa Gemini (không đọc, không tính là có chữ). */
export function unreadScanUpload(fileName: string, mimeType?: string): ParsedUpload {
  return {
    content: `[Tài liệu đính kèm: ${fileName} — ${SCAN_NEEDS_KEY_MESSAGE}]`,
    mimeType,
    scanNeedsKey: true,
  };
}

/**
 * Đọc một tệp tải lên: Word/TXT/PDF có chữ như cũ; ảnh và PDF scan → AI đọc trang (Gemini, theo trang, hủy được).
 * Không có khóa Gemini → không đọc ảnh/PDF scan (unreadScanUpload). Hủy giữa chừng khi đã đọc được vài trang →
 * ném OcrPartialError (mang kết quả một phần).
 */
export async function parseUploadedFile(file: File, opts: ParseUploadOptions = {}): Promise<ParsedUpload> {
  const name = file.name.toLowerCase();
  const mimeType = file.type || undefined;
  const apiKey = opts.aiApiKey?.trim() ?? '';
  const progress = { onProgress: opts.onOcrProgress, signal: opts.signal, apiKey };
  if (isImageFile(file)) {
    if (!apiKey) return unreadScanUpload(file.name, mimeType ?? 'image/png');
    const ocr = await readScanWithAi({ kind: 'image', file }, file.name, progress);
    return { content: ocrDocContent(ocr.pages), mimeType: mimeType ?? 'image/png', ocr };
  }
  if (name.endsWith('.pdf')) {
    const pdf = await loadPdf(await file.arrayBuffer());
    try {
      const texts = await pdfTextPages(pdf);
      if (!isScannedPdf(texts)) return { content: joinPdfPages(texts), mimeType: 'application/pdf' };
      if (!apiKey) return unreadScanUpload(file.name, 'application/pdf');
      const ocr = await readScanWithAi({ kind: 'pdf', pdf }, file.name, progress);
      return { content: ocrDocContent(ocr.pages), mimeType: 'application/pdf', ocr };
    } finally {
      void pdf.destroy();
    }
  }
  return { content: await extractTextFromFile(file), mimeType };
}

export async function extractTextFromFile(file: File): Promise<string> {
  const fileName = file.name.toLowerCase();

  // 1. Plain text, markdown, csv
  if (fileName.endsWith('.txt') || fileName.endsWith('.md') || fileName.endsWith('.csv') || file.type.startsWith('text/')) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve((e.target?.result as string) || '');
      reader.onerror = () => reject(new Error('Không thể đọc file văn bản.'));
      // Requirement: FileReader.readAsText(file, 'UTF-8')
      reader.readAsText(file, 'UTF-8');
    });
  }

  // 2. Word documents (.docx)
  if (fileName.endsWith('.docx')) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      // Requirement: mammoth.extractRawText({ arrayBuffer })
      const result = await mammoth.extractRawText({ arrayBuffer });
      return result.value;
    } catch (err) {
      console.error('Mammoth extraction failed:', err);
      return `[Lỗi đọc file Word ${file.name}]`;
    }
  }

  // 2b. Word documents (.doc legacy Word 97-2003)
  if (fileName.endsWith('.doc')) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      // Try mammoth in case it was a .docx saved with .doc extension
      try {
        const result = await mammoth.extractRawText({ arrayBuffer });
        if (result.value && result.value.trim().length > 20) {
          return result.value;
        }
      } catch {
        // Not a zipped docx
      }

      // Read text using FileReader UTF-8 / ASCII filter fallback
      const reader = new FileReader();
      const content = await new Promise<string>((resolve) => {
        reader.onload = (e) => {
          const raw = (e.target?.result as string) || '';
          // Filter binary control characters, keep Vietnamese and readable text
          const cleaned = raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ').replace(/\s+/g, ' ');
          resolve(cleaned);
        };
        reader.onerror = () => resolve('');
        reader.readAsText(file, 'UTF-8');
      });

      if (content.trim().length > 30) {
        return content;
      }
      return `[Tài liệu đính kèm Word: ${file.name}. Nội dung sẽ được gửi cho AI phân tích trực tiếp]`;
    } catch (err) {
      console.warn('Legacy .doc reading error:', err);
      return `[Tài liệu Word ${file.name}]`;
    }
  }

  // 3. PDF documents (.pdf) — lớp chữ qua pdf.js tự phục vụ (không gọi CDN)
  if (fileName.endsWith('.pdf')) {
    try {
      const pdf = await loadPdf(await file.arrayBuffer());
      try {
        return joinPdfPages(await pdfTextPages(pdf));
      } finally {
        void pdf.destroy();
      }
    } catch (err) {
      console.warn('PDF.js text extraction failed, will rely on AI image/pdf processing if available.', err);
    }
  }

  // Fallback: Just return a placeholder if we can't extract text (e.g. images)
  // These will be handled by sending base64 to Gemini in the analyze step.
  if (file.type.startsWith('image/') || fileName.endsWith('.pdf')) {
    return `[Tài liệu đính kèm: ${file.name} - ${Math.round(file.size / 1024)} KB. Vui lòng sử dụng tính năng "Phân tích tài liệu với AI" để trích xuất nội dung]`;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = (e.target?.result as string) || '';
      resolve(content.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''));
    };
    reader.onerror = () => resolve(`[Đã nhận file ${file.name}]`);
    reader.readAsText(file, 'UTF-8');
  });
}

export async function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      let mimeType = file.type;
      if (!mimeType) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.pdf')) mimeType = 'application/pdf';
        else if (lower.endsWith('.doc')) mimeType = 'application/msword';
        else if (lower.endsWith('.docx')) mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        else if (lower.endsWith('.png')) mimeType = 'image/png';
        else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';
        else if (lower.endsWith('.webp')) mimeType = 'image/webp';
        else mimeType = 'application/octet-stream';
      }
      resolve({ base64, mimeType });
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

