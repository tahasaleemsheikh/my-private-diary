import type { ReactNode } from 'react';
import { BarChart3, ChevronRight, Crown, Download, Lock, Repeat, Search, Settings, ShieldCheck, Trash2 } from 'lucide-react';
import { PlanBadge } from '../components/sync/PlanBadge';
import { SyncIcon, syncStatusText, useNow } from '../components/sync/SyncBadge';
import { TopBar, useToast } from '../components/ui';
import { APP_NAME, APP_VERSION } from '../lib/defaults';
import { useInstallPrompt } from '../lib/install';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import { useSync } from '../lib/sync/SyncProvider';

function Row({
  icon,
  label,
  hint,
  onClick,
  chevron = true,
}: {
  icon: ReactNode;
  label: string;
  hint?: ReactNode;
  onClick: () => void;
  chevron?: boolean;
}) {
  return (
    <button className="list-row" onClick={onClick}>
      <span className="list-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="grow">
        <span className="block" style={{ fontWeight: 550 }}>
          {label}
        </span>
      </span>
      {hint !== undefined && <span className="small muted">{hint}</span>}
      {chevron && <ChevronRight size={18} className="faint" aria-hidden="true" />}
    </button>
  );
}

export default function More() {
  const { trash, recurring, lock } = useDiary();
  const { canInstall, installed, install } = useInstallPrompt();
  const toast = useToast();
  const activeRecurring = recurring.filter((r) => r.active).length;
  const sync = useSync();
  const now = useNow();

  return (
    <div className="screen">
      <TopBar title="More" />
      <div className="content stack-lg">
        <div className="list">
          <Row
            icon={<SyncIcon status={sync.status} size={20} />}
            label="Account & sync"
            hint={syncStatusText(sync, now)}
            onClick={() => navigate('/account')}
          />
          <Row
            icon={<Crown size={20} />}
            label="Premium"
            hint={sync.user ? <PlanBadge user={sync.user} /> : undefined}
            onClick={() => navigate('/premium')}
          />
        </div>

        <div className="list">
          <Row icon={<BarChart3 size={20} />} label="Insights" onClick={() => navigate('/insights')} />
          <Row icon={<Search size={20} />} label="Search" onClick={() => navigate('/search')} />
          <Row
            icon={<Repeat size={20} />}
            label="Recurring payments"
            hint={activeRecurring ? String(activeRecurring) : undefined}
            onClick={() => navigate('/recurring')}
          />
        </div>

        <div className="list">
          <Row icon={<Settings size={20} />} label="Settings" onClick={() => navigate('/settings')} />
          <Row
            icon={<Trash2 size={20} />}
            label="Trash"
            hint={trash.length ? String(trash.length) : undefined}
            onClick={() => navigate('/trash')}
          />
        </div>

        <div className="list">
          {canInstall && !installed && (
            <Row
              icon={<Download size={20} />}
              label="Install app"
              chevron={false}
              onClick={async () => {
                if (await install()) toast('Installed. Find it on your home screen.');
              }}
            />
          )}
          <Row icon={<Lock size={20} />} label="Lock now" chevron={false} onClick={() => void lock()} />
        </div>

        <div className="center small muted" style={{ padding: '8px 0 0' }}>
          <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
            <ShieldCheck size={16} aria-hidden="true" /> Encrypted on this device
          </div>
          <div className="faint tiny" style={{ marginTop: 4 }}>
            {APP_NAME} · version {APP_VERSION}
          </div>
        </div>
      </div>
    </div>
  );
}
