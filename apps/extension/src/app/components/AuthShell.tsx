import { Settings } from 'lucide-react';

export function Brand({ size = 40 }: { size?: number }) {
  return <img src="/icon.svg" width={size} height={size} alt="" className="rounded-[22%] shadow-sm" draggable={false} />;
}

/** Shared frame for logged-out and locked screens: one narrow column, centred, identical in popup, side panel and approval window. */
export function AuthShell({ title, subtitle, onSubmit, children }: {
  title: string; subtitle?: string; onSubmit: (e: React.FormEvent) => void; children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-full flex-col items-center justify-center px-6 py-8">
      <button
        type="button" aria-label="Settings" title="Settings" onClick={() => void chrome.runtime.openOptionsPage()}
        className="text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring absolute top-3 right-3 grid size-8 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2"
      ><Settings size={16} /></button>
      <form onSubmit={onSubmit} className="animate-in-fast flex w-full max-w-[320px] flex-col gap-5">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <Brand />
          <div>
            <h1 className="text-[17px] leading-tight font-semibold tracking-tight">{title}</h1>
            {subtitle && <p data-testid="auth-subtitle" className="text-muted-foreground mt-1 truncate text-xs">{subtitle}</p>}
          </div>
        </div>
        {children}
      </form>
    </div>
  );
}
