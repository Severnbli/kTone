import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../i18n/I18nProvider';
import { loadSettings } from '../settings';
import { LiveParty } from './LiveParty';
import { PartyPreview } from './PartyPreview';
import '../styles.css';
import './party.css';

async function start() {
  const live = await fetch('/party-config.json', { cache: 'no-store' })
    .then(async (response) => response.ok && (await response.json()) === true)
    .catch(() => false);
  if (!live && import.meta.env.PROD) {
    location.replace(import.meta.env.BASE_URL);
    return;
  }

  const settings = loadSettings();
  document.documentElement.lang = settings.lang;
  if (settings.theme !== 'system') document.documentElement.dataset.theme = settings.theme;

  createRoot(document.getElementById('root')!).render(
    <I18nProvider lang={settings.lang}>
      {live ? <LiveParty settings={settings} /> : <PartyPreview settings={settings} />}
    </I18nProvider>,
  );
}

void start();
