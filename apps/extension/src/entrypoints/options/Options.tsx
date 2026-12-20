import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@vaulty/ui/primitives/tooltip';
import { queryClient, startLiveSync } from '@/app/lib/queries';
import { useTheme } from '@/app/lib/theme';
import { useSettings } from '@/app/lib/use-settings';
import { Toaster } from '@/app/components/toast';
import { Brand } from '@/app/components/AuthShell';
import { SettingsPanel } from '@/app/components/SettingsPanel';

function Body() {
  const { settings } = useSettings();
  useTheme(settings?.theme ?? 'system');
  useEffect(() => startLiveSync(), []);
  return (
    <main className="animate-in-fast mx-auto flex max-w-[520px] flex-col gap-5 px-5 py-8">
      <header className="flex items-center gap-3">
        <Brand size={36} />
        <h1 className="font-display text-xl font-bold">Vaulty settings</h1>
      </header>
      <SettingsPanel />
    </main>
  );
}

export function Options() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider><Body /><Toaster /></TooltipProvider>
    </QueryClientProvider>
  );
}
