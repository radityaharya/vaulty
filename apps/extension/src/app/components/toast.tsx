import { Toaster as Sonner, toast as sonner } from 'sonner';

export const toast = (message: string) => sonner(message, { duration: 1800 });
export const toastError = (message: string) => sonner.error(message, { duration: 4000 });

export function Toaster() {
  return (
    <Sonner
      position="bottom-center"
      offset={{ bottom: 70 }}
      mobileOffset={{ bottom: 70 }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: 'flex items-center gap-2 rounded-full bg-tile px-3.5 py-2 text-[12.5px] font-medium text-[#F5F3EE] shadow-float',
        },
      }}
    />
  );
}
