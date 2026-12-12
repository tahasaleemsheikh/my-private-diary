import { Check, ChevronRight, Download, PlusSquare, Share, Smartphone } from 'lucide-react';
import { APK_URL, offerApk, useInstallPrompt } from '../lib/install';
import { useToast } from './ui';
import '../styles/install.css';

/**
 * The right way to install for this device, as one settings row:
 * one-tap install on Android / Chrome / Edge, step-by-step help on iPhone and iPad.
 */
export function InstallHelp() {
  const { mode, install } = useInstallPrompt();
  const toast = useToast();

  if (mode === 'installed') {
    return (
      <div className="list-row">
        <span className="list-icon set-ok">
          <Check size={20} />
        </span>
        <span className="grow">
          <span className="set-label">Installed</span>
          <span className="small muted block">You're using the installed app.</span>
        </span>
      </div>
    );
  }

  if (mode === 'prompt') {
    return (
      <button
        type="button"
        className="list-row"
        onClick={() => void install().then((ok) => ok && toast('Installed! Open it from your home screen.'))}
      >
        <span className="list-icon">
          <Smartphone size={20} />
        </span>
        <span className="grow">
          <span className="set-label">Install app</span>
          <span className="small muted block">Add it to your home screen or Start menu. Works offline.</span>
        </span>
        <ChevronRight size={18} className="faint" aria-hidden="true" />
      </button>
    );
  }

  if (mode === 'ios-safari' || mode === 'ios-other') {
    return (
      <div className="list-row set-install-help" data-testid="ios-install-help">
        <span className="list-icon">
          <Smartphone size={20} />
        </span>
        <span className="grow small">
          <span className="set-label">Install on iPhone or iPad</span>
          {mode === 'ios-other' && (
            <span className="muted block install-note">
              For the best result, open this page in <strong>Safari</strong>. (Newer iOS versions also allow it from
              your browser's Share menu.)
            </span>
          )}
          <ol className="install-steps">
            <li>
              Tap the <strong>Share</strong> button <Share size={15} className="install-inline-icon" aria-label="Share icon" />{' '}
              at the bottom (or top) of the screen.
            </li>
            <li>
              Scroll down and tap <strong>Add to Home Screen</strong>{' '}
              <PlusSquare size={15} className="install-inline-icon" aria-label="Add icon" />.
            </li>
            <li>
              Tap <strong>Add</strong>. Open the diary from its new icon: it works offline, like an app.
            </li>
          </ol>
        </span>
      </div>
    );
  }

  return (
    <div className="list-row set-install-help">
      <span className="list-icon">
        <Smartphone size={20} />
      </span>
      <span className="grow small">
        <span className="set-label">Install app</span>
        <span className="muted block">
          <strong>Android:</strong> open this page in Chrome, tap the ⋮ menu, then <em>Install app</em> or{' '}
          <em>Add to Home screen</em>.
        </span>
        <span className="muted block">
          <strong>iPhone / iPad:</strong> open it in Safari, tap <em>Share</em>, then <em>Add to Home Screen</em>.
        </span>
        <span className="muted block">
          <strong>PC:</strong> in Chrome or Edge, click the install icon at the right of the address bar.
        </span>
      </span>
    </div>
  );
}

/** Android browser only: download the app as an APK file instead of installing from the browser. */
export function ApkDownloadRow() {
  if (!offerApk()) return null;
  return (
    <a className="list-row" href={APK_URL} download="my-private-diary.apk">
      <span className="list-icon">
        <Download size={20} />
      </span>
      <span className="grow">
        <span className="set-label">Download Android app (APK)</span>
        <span className="small muted block">
          Install the app file directly. If Android asks, allow installs from your browser.
        </span>
      </span>
      <ChevronRight size={18} className="faint" aria-hidden="true" />
    </a>
  );
}
