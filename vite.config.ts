import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Tài nguyên giải mã PDF scan của pdf.js (JBIG2, JPEG 2000, màu) — TỰ PHỤC VỤ cùng ứng dụng, không gọi CDN lúc chạy.
 * Dùng để dựng ảnh trang PDF scan gửi Gemini đọc (AI đọc trang). Đường dẫn phục vụ (dưới BASE_URL) → tệp gốc trong
 * node_modules; chỉ được tải khi giáo viên tải PDF scan. Danh sách này phải khớp với src/utils/ocr.ts (PDF_WASM_PATH).
 */
const OCR_ASSETS: Record<string, string> = {
  'ocr/pdfjs-wasm/jbig2.wasm': 'pdfjs-dist/wasm/jbig2.wasm',
  'ocr/pdfjs-wasm/jbig2_nowasm_fallback.js': 'pdfjs-dist/wasm/jbig2_nowasm_fallback.js',
  'ocr/pdfjs-wasm/openjpeg.wasm': 'pdfjs-dist/wasm/openjpeg.wasm',
  'ocr/pdfjs-wasm/openjpeg_nowasm_fallback.js': 'pdfjs-dist/wasm/openjpeg_nowasm_fallback.js',
  'ocr/pdfjs-wasm/qcms_bg.wasm': 'pdfjs-dist/wasm/qcms_bg.wasm',
};

const MIME: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm' };

function selfHostOcrAssets(): Plugin {
  const nodeModules = path.resolve(import.meta.dirname, 'node_modules');
  const sourceOf = (rel: string) => path.join(nodeModules, OCR_ASSETS[rel]);
  return {
    name: 'self-host-ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const base = server.config.base || '/';
        const url = (req.url || '').split('?')[0];
        const rel = url.startsWith(base) ? decodeURIComponent(url.slice(base.length)) : '';
        if (!rel || !OCR_ASSETS[rel]) return next();
        res.setHeader('Content-Type', MIME[path.extname(rel)] || 'application/octet-stream');
        fs.createReadStream(sourceOf(rel)).on('error', () => { res.statusCode = 404; res.end(); }).pipe(res);
      });
    },
    generateBundle() {
      for (const rel of Object.keys(OCR_ASSETS)) {
        this.emitFile({ type: 'asset', fileName: rel, source: fs.readFileSync(sourceOf(rel)) });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), selfHostOcrAssets()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 1500,
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
