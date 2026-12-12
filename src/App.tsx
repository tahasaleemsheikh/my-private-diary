import { useEffect, type ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  Home as HomeIcon,
  Lock,
  Menu,
  NotebookPen,
  Search as SearchIcon,
  Settings as SettingsIcon,
  StickyNote,
  Trash2,
  Wallet,
} from 'lucide-react';
import { APP_NAME } from './lib/defaults';
import { navigate, useRoute, type Route } from './lib/router';
import { useDiary } from './lib/store';
import { Spinner } from './components/ui';
import { SyncBadge } from './components/sync/SyncBadge';
import LockScreen from './screens/LockScreen';
import Home from './screens/Home';
import Journal from './screens/Journal';
import EntryEditor from './screens/EntryEditor';
import PrintView from './screens/PrintView';
import Money from './screens/Money';
import ExpenseEditor from './screens/ExpenseEditor';
import RecurringList from './screens/RecurringList';
import Notes from './screens/Notes';
import NoteEditor from './screens/NoteEditor';
import Insights from './screens/Insights';
import Search from './screens/Search';
import Settings from './screens/Settings';
import Trash from './screens/Trash';
import More from './screens/More';
import Account from './screens/Account';
import Wallets from './screens/Wallets';
import Goals from './screens/Goals';
import Review from './screens/Review';
import DayView from './screens/DayView';
import ImportStatement from './screens/ImportStatement';

/** Screens where the bottom tab bar is hidden on phones (full-screen editing). */
const FULLSCREEN = ['entry', 'expense', 'note', 'print', 'recurring', 'account', 'wallets', 'goals', 'import'];

/** Replaces the current address with another route (for old links). */
function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

function screenFor(route: Route): ReactNode {
  const [first, second] = route.parts;
  const id = second && second !== 'new' ? second : null;
  switch (first) {
    case undefined:
      return <Home />;
    case 'journal':
      return <Journal query={route.query} />;
    case 'entry':
      return <EntryEditor key={second} id={id} query={route.query} />;
    case 'print':
      return <PrintView query={route.query} />;
    case 'money':
      return <Money query={route.query} />;
    case 'expense':
      return <ExpenseEditor key={second} id={id} query={route.query} />;
    case 'recurring':
      return <RecurringList />;
    case 'notes':
      return <Notes />;
    case 'note':
      return <NoteEditor key={second} id={id} />;
    case 'insights':
      return <Insights />;
    case 'search':
      return <Search query={route.query} />;
    case 'settings':
      return <Settings parts={route.parts.slice(1)} />;
    case 'trash':
      return <Trash />;
    case 'more':
      return <More />;
    case 'account':
      return <Account parts={route.parts.slice(1)} />;
    case 'premium':
      // Old links from when sync was a paid extra: it is free now, so show the account page.
      return <Redirect to="/account" />;
    case 'wallets':
      return <Wallets parts={route.parts.slice(1)} />;
    case 'goals':
      return <Goals parts={route.parts.slice(1)} />;
    case 'review':
      return <Review query={route.query} />;
    case 'day':
      return <DayView key={second} date={second ?? null} />;
    case 'import':
      return <ImportStatement />;
    default:
      return <Home />;
  }
}

const TABS = [
  { path: '/', match: [undefined], label: 'Home', icon: HomeIcon },
  { path: '/journal', match: ['journal', 'entry', 'print', 'day'], label: 'Diary', icon: BookOpen },
  { path: '/money', match: ['money', 'expense', 'recurring', 'wallets', 'goals', 'import'], label: 'Money', icon: Wallet },
  { path: '/notes', match: ['notes', 'note'], label: 'Notes', icon: StickyNote },
  { path: '/more', match: ['more', 'insights', 'review', 'search', 'settings', 'trash', 'account'], label: 'More', icon: Menu },
];

const SIDEBAR = [
  { path: '/', match: [undefined], label: 'Home', icon: HomeIcon },
  { path: '/journal', match: ['journal', 'entry', 'print', 'day'], label: 'Diary', icon: BookOpen },
  { path: '/money', match: ['money', 'expense', 'recurring', 'wallets', 'goals', 'import'], label: 'Money', icon: Wallet },
  { path: '/notes', match: ['notes', 'note'], label: 'Notes', icon: StickyNote },
  { path: '/insights', match: ['insights', 'review'], label: 'Insights', icon: BarChart3 },
  { path: '/search', match: ['search'], label: 'Search', icon: SearchIcon },
];

function Shell() {
  const route = useRoute();
  const { lock } = useDiary();
  const first = route.parts[0];
  const fullscreen = FULLSCREEN.includes(first ?? '');

  return (
    <div className={'app' + (fullscreen ? ' no-tabbar' : '')}>
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand-mark">
            <NotebookPen size={19} />
          </span>
          {APP_NAME}
        </div>
        {SIDEBAR.map((t) => (
          <a
            key={t.path}
            href={'#' + t.path}
            className={'nav-link' + (t.match.includes(first as never) ? ' active' : '')}
            aria-current={t.match.includes(first as never) ? 'page' : undefined}
          >
            <t.icon size={20} /> {t.label}
          </a>
        ))}
        <div className="sidebar-foot">
          <SyncBadge />
          <a href="#/settings" className={'nav-link' + (first === 'settings' ? ' active' : '')}>
            <SettingsIcon size={20} /> Settings
          </a>
          <a href="#/trash" className={'nav-link' + (first === 'trash' ? ' active' : '')}>
            <Trash2 size={20} /> Trash
          </a>
          <button className="nav-link" onClick={() => void lock()}>
            <Lock size={20} /> Lock
          </button>
        </div>
      </nav>

      <main className="main">{screenFor(route)}</main>

      {!fullscreen && (
        <nav className="tabbar" aria-label="Main">
          {TABS.map((t) => {
            const active = t.match.includes(first as never);
            return (
              <button
                key={t.path}
                className={'tab' + (active ? ' active' : '')}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(t.path, { replace: active })}
              >
                <span className="tab-icon">
                  <t.icon size={22} />
                </span>
                {t.label}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  const { status } = useDiary();
  if (status === 'loading') return <Spinner label="Opening…" />;
  if (status !== 'unlocked') return <LockScreen />;
  return <Shell />;
}
