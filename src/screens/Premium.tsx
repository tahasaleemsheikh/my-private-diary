import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, Cloud, Crown, HardDrive, Lock, Minus, Sparkles, Smartphone } from 'lucide-react';
import type { PlanInfo, PlansRes } from '../../shared/api';
import { PlanBadge, planText } from '../components/sync/PlanBadge';
import { Field, TopBar, useToast } from '../components/ui';
import { navigate } from '../lib/router';
import { errorMessage } from '../lib/sync/api';
import { useSync } from '../lib/sync/SyncProvider';
import '../styles/account.css';

const APP_TAGLINE = 'Everything in the app is yours to keep, with no ads and no tracking.';

const FALLBACK: PlansRes = {
  plans: [
    { id: 'monthly', name: 'Monthly', price: '$2.99 / month', days: 31 },
    { id: 'yearly', name: 'Yearly', price: '$19.99 / year', days: 366 },
  ],
  checkoutUrl: null,
  trialDays: 14,
};

const FEATURES: { label: string; free: boolean; icon: typeof Cloud }[] = [
  { label: 'Diary, money and notes — unlimited', free: true, icon: Sparkles },
  { label: 'End-to-end encryption, fingerprint unlock', free: true, icon: Lock },
  { label: 'Backup files and exports (PDF, CSV)', free: true, icon: HardDrive },
  { label: 'Sync across phone and PC', free: false, icon: Smartphone },
  { label: 'Encrypted cloud backup', free: false, icon: Cloud },
  { label: 'Daily writing reminders', free: false, icon: Bell },
  { label: 'Early access to new features', free: false, icon: Crown },
];

export default function Premium() {
  const sync = useSync();
  const toast = useToast();
  const [plans, setPlans] = useState<PlansRes>(FALLBACK);
  const [choice, setChoice] = useState<PlanInfo['id']>('yearly');
  const [code, setCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemMsg, setRedeemMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    sync
      .plans()
      .then((p) => {
        if (!alive || !p?.plans?.length) return;
        setPlans(p);
        if (!p.plans.some((x) => x.id === 'yearly')) setChoice(p.plans[0].id);
      })
      .catch(() => {
        /* offline: keep the fallback prices */
      });
    return () => {
      alive = false;
    };
  }, []);

  const signedIn = sync.status !== 'signed-out';
  const user = sync.user;
  const isPremium = !!user && user.plan === 'premium' && (user.premiumUntil ?? 0) > Date.now();
  const inTrial = !!user && user.plan === 'trial' && (user.trialEndsAt ?? 0) > Date.now();

  function buy() {
    if (!plans.checkoutUrl) return;
    const url = new URL(plans.checkoutUrl, location.href);
    url.searchParams.set('plan', choice);
    if (sync.email) url.searchParams.set('email', sync.email);
    window.open(url.href, '_blank', 'noopener');
  }

  async function redeem(e: FormEvent) {
    e.preventDefault();
    if (!code.trim() || redeeming) return;
    setRedeeming(true);
    setRedeemMsg(null);
    try {
      const u = await sync.redeem(code);
      setRedeemMsg({ ok: true, text: `Code accepted. ${planText(u)}.` });
      setCode('');
      toast('Premium is active. Thank you!');
    } catch (err) {
      setRedeemMsg({
        ok: false,
        text: (err as { code?: string }).code === 'not_found' ? 'That code is not valid or was already used.' : errorMessage(err),
      });
    } finally {
      setRedeeming(false);
    }
  }

  return (
    <div className="screen">
      <TopBar title="Premium" back="/settings" />
      <div className="content stack-lg acc-page">
        <section className="card prem-hero">
          <div className="acc-hero-icon prem-icon">
            <Crown size={30} />
          </div>
          <h2>Your diary, everywhere</h2>
          <p className="muted">
            {APP_TAGLINE} Free forever on one device. Premium keeps your phone and PC in sync and your diary safely backed up
            — still end-to-end encrypted.
          </p>
          {signedIn && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <PlanBadge user={user} />
            </div>
          )}
        </section>

        <section className="card" aria-label="Free and Premium compared">
          <table className="prem-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Feature</span>
                </th>
                <th scope="col">Free</th>
                <th scope="col">Premium</th>
              </tr>
            </thead>
            <tbody>
              {FEATURES.map((f) => (
                <tr key={f.label}>
                  <th scope="row">
                    <f.icon size={17} aria-hidden="true" /> {f.label}
                  </th>
                  <td>
                    {f.free ? <Check size={18} aria-label="Included" className="prem-yes" /> : <Minus size={18} aria-label="Not included" className="faint" />}
                  </td>
                  <td>
                    <Check size={18} aria-label="Included" className="prem-yes" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {isPremium ? (
          <section className="card center stack">
            <h2>Thank you for supporting the app 💜</h2>
            <p className="muted">{planText(user)}.</p>
          </section>
        ) : (
          <section className="card stack" aria-label="Plans">
            <div className="prem-plans" role="radiogroup" aria-label="Plan">
              {plans.plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={choice === p.id}
                  className={'prem-plan' + (choice === p.id ? ' active' : '')}
                  onClick={() => setChoice(p.id)}
                >
                  {p.id === 'yearly' && <span className="prem-best">Best value</span>}
                  <span className="acc-strong">{p.name}</span>
                  <span className="prem-price">{p.price}</span>
                </button>
              ))}
            </div>

            {!signedIn && (
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => navigate('/account')}>
                Start free trial
              </button>
            )}
            {!signedIn && (
              <p className="small muted center">
                {plans.trialDays} days free. Create an account to start — no card needed.
              </p>
            )}
            {inTrial && <p className="small muted center">Your free trial is running · {planText(user)}.</p>}
            {plans.checkoutUrl && (
              <button
                type="button"
                className={'btn btn-lg btn-block' + (signedIn ? ' btn-primary' : '')}
                onClick={buy}
              >
                Buy Premium
              </button>
            )}
          </section>
        )}

        <section className="card stack" aria-label="Redeem a code">
          <h2 className="acc-h3">Have a code?</h2>
          {signedIn ? (
            <form className="row acc-redeem" onSubmit={redeem}>
              <Field label="Redeem code">
                <input
                  className="input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="XXXX-XXXX-XXXX"
                />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={!code.trim() || redeeming}>
                {redeeming ? 'Checking…' : 'Redeem'}
              </button>
            </form>
          ) : (
            <p className="small muted">
              <a href="#/account">Sign in</a> first, then enter your code here.
            </p>
          )}
          {redeemMsg && (
            <div className={redeemMsg.ok ? 'small good' : 'field-error'} role={redeemMsg.ok ? 'status' : 'alert'}>
              {redeemMsg.text}
            </div>
          )}
        </section>

        <p className="small faint center">
          Payments are handled by the store you buy from. Your diary is never shared with anyone.
        </p>
      </div>
    </div>
  );
}

