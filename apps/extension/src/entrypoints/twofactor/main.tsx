import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@vaulty/ui/theme.css';
import { TwoFactorApp } from './TwoFactorApp';

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}><TwoFactorApp /></QueryClientProvider>,
);
