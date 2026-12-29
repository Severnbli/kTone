import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../i18n/I18nProvider';
import { loadSettings } from '../settings';
import { PartyPreview } from './PartyPreview';
import '../styles.css';
import './party.css';

const settings = loadSettings();
document.documentElement.lang = settings.lang;
if (settings.theme !== 'system') document.documentElement.dataset.theme = settings.theme;

createRoot(document.getElementById('root')!).render(
  <I18nProvider lang={settings.lang}>
    <PartyPreview settings={settings} />
  </I18nProvider>,
);
