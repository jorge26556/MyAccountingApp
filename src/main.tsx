import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
// Despues de index.css a proposito: mobile.css afina y sobreescribe.
import './mobile.css';
import './settings.css';
import App from './App.tsx';
import './navigation.css';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { ToastProvider } from './components/Toast.tsx';

try { document.documentElement.dataset.theme=localStorage.getItem('theme')??'dark' } catch { /* privado */ }
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>
);

// Service worker: permite instalar la app en el celular y abrirla sin conexion.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => {
      console.warn('No se pudo registrar el service worker:', error);
    });
  });
}
