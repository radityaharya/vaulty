import { createRoot } from 'react-dom/client';
import '@vaulty/ui/theme.css';
import './sidepanel.css';
import { App } from '@/app/App';

createRoot(document.getElementById('root')!).render(<App />);
