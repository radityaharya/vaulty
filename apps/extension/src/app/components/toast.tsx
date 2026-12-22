import { Toaster as Sonner, toast as sonner } from 'sonner';

const TOAST_MS = 3500;

/** Sonner pauses its timer while the pointer is over a toast. These cover the list, so they always leave on time. */
export function showToast(render: (id: string | number) => React.ReactElement, ms = TOAST_MS) {
  const id = sonner.custom((t) => <div className="flex w-full justify-center">{render(t)}</div>, { duration: Infinity });
  setTimeout(() => sonner.dismiss(id), ms);
}

export const toast = (message: string) => showToast(() => (
  <div role="status" className="rounded-full bg-night px-3.5 py-2 text-sm font-medium text-night-foreground shadow-float">{message}</div>
));

export function toastUndo(message: string, undo: () => Promise<unknown>) {
  showToast((id) => (
    <div role="status" className="flex items-center gap-3 rounded-full bg-night py-1.5 pl-4 pr-1.5 text-sm font-medium text-night-foreground shadow-float">
      {message}
      <button type="button" className="h-7 rounded-full bg-night-raised px-3 text-xs font-semibold"
        onClick={() => { sonner.dismiss(id); void undo().catch((e: Error) => toast(e.message)); }}>Undo</button>
    </div>
  ), 7000);
}

export function Toaster() {
  return (
    <Sonner position="bottom-center" offset={{ bottom: 70 }} mobileOffset={{ bottom: 70, left: 12, right: 12 }} visibleToasts={1}
      className="!font-sans" style={{ '--width': 'min(376px, calc(100vw - 24px))' } as React.CSSProperties} toastOptions={{ unstyled: true, className: 'w-full' }} />
  );
}
