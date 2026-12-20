import { Toaster as Sonner, toast as sonner } from 'sonner';

export const TOAST_MS = 3500;

export const toast = (message: string) =>
  sonner.custom(() => (
    <div role="status" className="rounded-full bg-[#16140F] px-3.5 py-2 text-[12.5px] font-medium text-[#F5F3EE] shadow-float">{message}</div>
  ), { duration: TOAST_MS });

/** Custom toasts bring their own look; the wrapper stays unstyled so nothing paints a second, rounder box around them. */
export function Toaster() {
  return <Sonner position="bottom-center" offset={{ bottom: 70 }} mobileOffset={{ bottom: 70 }} visibleToasts={1} toastOptions={{ unstyled: true }} />;
}
