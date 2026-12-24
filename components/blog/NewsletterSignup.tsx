'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { trackNewsletterSubmitAccepted } from '@/lib/analytics/metrika';

export function NewsletterSignup({ sourceSlug, dataConsentVersion, consentVersion }: {
  sourceSlug: string;
  dataConsentVersion: string;
  consentVersion: string;
}) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState('');
  const [staleConsents, setStaleConsents] = useState(false);
  const pending = useRef(false);

  useEffect(() => setReady(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || pending.current || accepted || staleConsents) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get('email') || '').trim();
    if (!form.checkValidity() || !email || values.get('dataConsent') !== 'yes' ||
        values.get('consent') !== 'yes') {
      form.reportValidity();
      return;
    }

    pending.current = true;
    setBusy(true);
    setMessage('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, dataConsent: true, consent: true, sourceSlug, dataConsentVersion, consentVersion }),
        signal: controller.signal,
      });
      if (response.status === 202) {
        // Same message for new or existing addresses; 202 is not proof of
        // subscription confirmation or successful delivery of the email.
        form.reset();
        setAccepted(true);
        setMessage('Проверьте почту. Если подписка требует подтверждения, придёт письмо со ссылкой. После подтверждения откроется чек-лист.');
        trackNewsletterSubmitAccepted();
      } else if (response.status === 409) {
        setStaleConsents(true);
        setMessage('Условия согласий изменились. Обновите страницу, перечитайте их и отметьте поля снова.');
      } else if (response.status === 429) {
        setMessage('Слишком много попыток. Попробуйте позже.');
      } else if (response.status === 400) {
        setMessage('Проверьте email и оба согласия, затем попробуйте снова.');
      } else {
        setMessage('Не удалось принять заявку. Попробуйте позже.');
      }
    } catch {
      setMessage('Не удалось принять заявку. Попробуйте позже.');
    } finally {
      clearTimeout(timeout);
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <aside className="tx-subscribe" aria-labelledby="newsletter-title">
      <div className="tx-nl-head">
        <div className="tx-nl-icon" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="32" height="32" fill="none" focusable="false">
            <rect x="7" y="5" width="18" height="23" rx="3" stroke="currentColor" strokeWidth="1.7" />
            <rect x="12" y="3" width="8" height="5" rx="1.5" fill="#ffffff" stroke="currentColor" strokeWidth="1.7" />
            <path d="M11 14l1.5 1.5L15 12.5M11 20l1.5 1.5L15 18.5M17.5 14h4M17.5 20h4"
              stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <div>
          <span className="tx-nl-kicker">Бесплатно за подписку</span>
          <h2 id="newsletter-title">Чек-лист подготовки к ремонту</h2>
          <p className="tx-nl-description">Что продумать до начала работ, чтобы не забыть важное.
            Пришлём на почту вместе с полезными советами по ремонту.</p>
        </div>
      </div>
      {/*
        No native GET submission (never put email into a URL).
        Until hydration the fields are disabled. The API accepts JSON only.
        Webvisor must not capture the email or form content.
      */}
      {!accepted && (
        <form className="tx-nl-form ym-hide-content" method="post" action="/api/newsletter/subscribe"
          onSubmit={submit} aria-busy={busy}>
          <fieldset disabled={!ready || busy || staleConsents} className="tx-nl-fieldset">
            <legend className="sr-only">Получить чек-лист на email</legend>
            <div className="tx-nl-row">
              <label className="tx-nl-email">
                <span className="sr-only">Электронная почта</span>
                <input type="email" placeholder="Ваш email" name="email" autoComplete="email"
                  required maxLength={254} className="ym-disable-keys" />
              </label>
              <button type="submit">{busy ? 'Отправляем…' : 'Получить чек-лист'}</button>
            </div>
            <label className="tx-nl-consent">
              <input type="checkbox" required name="dataConsent" value="yes" />
              <span>Соглашаюсь на <a href="/newsletter/data-consent" target="_blank" rel="noopener noreferrer">обработку персональных данных для подписки</a>.</span>
            </label>
            <label className="tx-nl-consent">
              <input type="checkbox" required name="consent" value="yes" />
              <span>Соглашаюсь <a href="/newsletter/mailing-consent" target="_blank" rel="noopener noreferrer">получать письма о ремонте</a>. Отписаться можно в любой момент.</span>
            </label>
          </fieldset>
        </form>
      )}
      <p className="tx-nl-status" role="status" aria-live="polite" aria-atomic="true">{message}</p>
    </aside>
  );
}
