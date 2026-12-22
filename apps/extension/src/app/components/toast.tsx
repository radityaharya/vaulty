import { Toaster as Sonner, toast as sonner } from 'sonner';

const TOAST_MS = 3500;

/** Sonner pauses its timer while the pointer is over a toast. These cover the list, so they always leave on time. */
export function showToast(render: (id: string | number) => React.ReactElement) {
  const id = sonner.custom((t) => <div className="flex w-full justify-center">{render(t)}</div>, { duration: Infinity });
  setTimeout(() => sonner.dismiss(id), TOAST_MS);
}

export const toast = (message: string) => showToast(() => (
  <div role="status" className="rounded-full bg-[#16140F] px-3.5 py-2 text-[12.5px] font-medium text-[#F5F3EE] shadow-float">{message}</div>
));

export function Toaster() {
  return (
    <Sonner position="bottom-center" offset={{ bottom: 70 }} mobileOffset={{ bottom: 70, left: 12, right: 12 }} visibleToasts={1}
      className="!font-sans" style={{ '--width': 'min(376px, calc(100vw - 24px))' } as React.CSSProperties} toastOptions={{ unstyled: true, className: 'w-full' }} />
  );
}
