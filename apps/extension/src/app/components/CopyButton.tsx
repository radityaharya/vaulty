import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@vaulty/ui/primitives/button';
import { useQuery } from '@tanstack/react-query';
import { settingsQ } from '../lib/queries';
import { copy } from '../lib/clipboard';

export function CopyButton({ value, label }: { value: string; label: string }) {
  const { data } = useQuery(settingsQ);
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button" variant="ghost" size="icon-sm" aria-label={`Copy ${label}`} title={`Copy ${label}`}
      onClick={async (e) => {
        e.stopPropagation();
        await copy(value, label, data?.clipboardClearSec ?? 30);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      {done ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}
