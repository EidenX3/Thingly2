import {registerCatalogTools} from './lib/catalog-tools.ts';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

registerCatalogTools();
createRoot(document.getElementById('root')!).render(<App />);
