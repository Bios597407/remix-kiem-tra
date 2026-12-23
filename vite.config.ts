import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Tài nguyên đọc chữ từ ảnh (OCR) và giải mã PDF scan — TỰ PHỤC VỤ cùng ứng dụng, không gọi CDN lúc chạy.
 * Đường dẫn phục vụ (dưới BASE_URL) → tệp gốc trong node_modules. Chỉ được tải khi giáo viên tải ảnh/PDF scan.
 * Danh sách này phải khớp với src/utils/ocr.ts (OCR_ASSET_PATHS).
 */
const OCR_ASSETS: Record<string, string> = {
  'ocr/tesseract/worker.min.js': 'tesseract.js/dist/worker.min.js',
  'ocr/tesseract/tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'ocr/tesseract/tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/lang/vie.traineddata.gz': '@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz',
  'ocr/pdfjs-wasm/jbig2.wasm': 'pdfjs-dist/wasm/jbig2.wasm',
  'ocr/pdfjs-wasm/jbig2_nowasm_fallback.js': 'pdfjs-dist/wasm/jbig2_nowasm_fallback.js',
  'ocr/pdfjs-wasm/openjpeg.wasm': 'pdfjs-dist/wasm/openjpeg.wasm',
  'ocr/pdfjs-wasm/openjpeg_nowasm_fallback.js': 'pdfjs-dist/wasm/openjpeg_nowasm_fallback.js',
  'ocr/pdfjs-wasm/qcms_bg.wasm': 'pdfjs-dist/wasm/qcms_bg.wasm',
};

const MIME: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.gz': 'application/octet-stream' };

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
