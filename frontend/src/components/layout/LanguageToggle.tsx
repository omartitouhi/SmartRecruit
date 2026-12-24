import { currentLang, setLang } from '../../i18n/lang';

/** FE-UI-01 : change la langue de l'interface et recharge la page ; le choix est mémorisé. */
export function LanguageToggle() {
  const other = currentLang() === 'en' ? 'fr' : 'en';
  return (
    <button type="button" className="btn btn--quiet" lang={other} translate="no" title={other === 'en' ? 'English' : 'Français'} aria-label={other === 'en' ? 'English' : 'Français'} onClick={() => setLang(other)}>
      {other.toUpperCase()}
    </button>
  );
}
