import { createRoot } from 'react-dom/client';
import '@vaulty/ui/theme.css';
import './popup.css';
import { App } from '@/app/App';

createRoot(document.getElementById('root')!).render(<App popup />);
