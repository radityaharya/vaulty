import { createRoot } from 'react-dom/client';
import '@vaulty/ui/theme.css';
import './passkey.css';
import { PasskeyApp } from './PasskeyApp';

createRoot(document.getElementById('root')!).render(<PasskeyApp />);
