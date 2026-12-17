import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/tenno.css';

async function bootstrap() {
  // Browser preview (`vite --mode ui`): no preload, so install a mock API.
  if (import.meta.env.MODE === 'ui' && !window.electronAPI) {
    const { installMockApi } = await import('./dev/mockApi');
    installMockApi();
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

bootstrap();
