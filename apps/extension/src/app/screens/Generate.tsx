import { Generator } from '../components/Generator';
import { PageHeader, Shell } from '../components/Shell';

export function Generate() {
  return (
    <Shell section="generate">
      <PageHeader title="Generator" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[440px] px-4 pb-4"><Generator /></div>
      </div>
    </Shell>
  );
}
