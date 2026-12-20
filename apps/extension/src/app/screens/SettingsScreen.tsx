import { useNavigate } from '@tanstack/react-router';
import { setScope } from '../lib/ui-store';
import { SettingsPanel } from '../components/SettingsPanel';
import { PageHeader, Shell } from '../components/Shell';

export function SettingsScreen() {
  const nav = useNavigate();
  return (
    <Shell section="settings">
      <PageHeader title="Settings" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[480px] px-4 pb-4">
          <SettingsPanel onTrash={() => { setScope('trash'); void nav({ to: '/' }); }} />
        </div>
      </div>
    </Shell>
  );
}
