import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ToastProvider } from './components/Toast.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ToastProvider>
    <App />
    {/* Trang lập ma trận theo file mẫu (public/ma-tran.html, dựng bằng tools/ma-tran/build.py) */}
    <a href="/ma-tran.html" className="fixed bottom-4 left-4 z-40 rounded-full bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white shadow-lg hover:bg-indigo-800 print:hidden">
      Lập ma trận theo file mẫu
    </a>
  </ToastProvider>
);
