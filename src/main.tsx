import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ServiceErrorBoundary} from './components/ServiceErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ServiceErrorBoundary>
    <App />
  </ServiceErrorBoundary>,
);
