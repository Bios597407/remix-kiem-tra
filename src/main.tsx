import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ToastProvider } from './components/Toast.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { loadDraft } from './utils/draftStore.ts';
import 'katex/dist/katex.min.css';
import './index.css';
import './ui.css';

const root = createRoot(document.getElementById('root')!);
loadDraft().then((draft) => root.render(
  <ToastProvider>
    <ErrorBoundary>
      <App draft={draft} />
    </ErrorBoundary>
  </ToastProvider>
));
