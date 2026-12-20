import { CreditCard, FileText, IdCard, KeyRound, Terminal } from 'lucide-react';
import { CipherType } from '@vaulty/core/vault/types';
import { hue, initials } from '../lib/format';

export function ItemIcon({ type, name, size = 32 }: { type: number; name: string; size?: number }) {
  const common = { size: size * 0.5, strokeWidth: 1.75 } as const;
  const style = { width: size, height: size, background: `oklch(0.94 0.04 ${hue(name)})`, color: `oklch(0.42 0.12 ${hue(name)})` };
  let inner;
  if (type === CipherType.Login) inner = <span className="text-[13px] font-semibold leading-none">{initials(name)}</span>;
  else if (type === CipherType.SecureNote) inner = <FileText {...common} />;
  else if (type === CipherType.Card) inner = <CreditCard {...common} />;
  else if (type === CipherType.Identity) inner = <IdCard {...common} />;
  else if (type === CipherType.SshKey) inner = <Terminal {...common} />;
  else inner = <KeyRound {...common} />;
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-lg dark:!bg-white/10 dark:!text-foreground/80" style={style}>
      {inner}
    </span>
  );
}
