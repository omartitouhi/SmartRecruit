import { currentLang, LANGS, setLang, type Lang } from '../../i18n/lang';

/** FE-UI-01 : change la langue de l'interface et recharge la page ; le choix est mémorisé. */
export function LanguageToggle() {
  return (
    <select className="lang-select" translate="no" aria-label="Langue · Language · اللغة" value={currentLang()} onChange={(e) => setLang(e.target.value as Lang)}>
      {LANGS.map((l) => (
        <option key={l.code} value={l.code} lang={l.code} translate="no">
          {l.name}
        </option>
      ))}
    </select>
  );
}
