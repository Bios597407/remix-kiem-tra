import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

type ToastType = 'success' | 'warning' | 'error' | 'info';
interface ToastMessage { id: number; type: ToastType; message: string; undo?: () => void }

interface ToastContextType {
  success: (message: string) => void;
  error: (message: string) => void;
  warning: (message: string) => void;
  info: (message: string) => void;
  /** Báo việc vừa làm, kèm nút Hoàn tác. */
  undo: (message: string, action: () => void) => void;
  /** Cất các tin cũ khi sang việc khác; tin lỗi vẫn giữ. */
  clear: () => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within a ToastProvider');
  return context;
};

let nextId = 0;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const remove = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const api = useMemo<ToastContextType>(() => {
    const show = (type: ToastType) => (message: string, action?: () => void) => {
      const id = ++nextId;
      const text = message.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, '');
      // Tin mới thay tin cũ, chỉ giữ thêm một tin lỗi
      setToasts((list) => [...list.filter((t) => t.type === 'error').slice(-1), { id, type, message: text, undo: action }]);
      setTimeout(() => remove(id), type === 'error' ? 10000 : action ? 12000 : Math.min(9000, 3000 + text.length * 40));
    };
    return { success: show('success'), error: show('error'), warning: show('warning'), info: show('info'), undo: show('info'), clear: () => setToasts((list) => list.filter((t) => t.type === 'error')) };
  }, [remove]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`} role={t.type === 'error' ? 'alert' : 'status'}>
            <span>{t.message}</span>
            {t.undo && <button type="button" onClick={() => { t.undo!(); remove(t.id); }}>Hoàn tác</button>}
            <button type="button" aria-label="Đóng thông báo" onClick={() => remove(t.id)}>×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
