import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

/** Carte des formulaires d'authentification. `tabs` ajoute l'accroche et la bascule Connexion / Inscription. */
export function AuthShell({ title, intro, children, aside, tabs }: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  tabs?: { login: string; register: string };
}) {
  return (
    <div className={tabs ? 'auth auth--split' : 'auth'}>
      {tabs && (
        <div className="auth__pitch reveal">
          <p className="hero__title serif">Le recrutement transparent, guidé par une IA explicable</p>
          <p className="hero__lead">
            Consultez librement les offres et les pages entreprises par lien direct. Avec un compte, chaque score de
            compatibilité est expliqué critère par critère.
          </p>
        </div>
      )}
      <div className="auth__col reveal">
        <div className="panel auth__panel">
          {tabs && (
            <nav className="segmented auth__tabs" aria-label="Authentification">
              <NavLink className="segmented__item" to={tabs.login}>
                Connexion
              </NavLink>
              <NavLink className="segmented__item" to={tabs.register}>
                Inscription
              </NavLink>
            </nav>
          )}
          <h1 className="auth__title serif">{title}</h1>
          {intro && <p className="auth__intro">{intro}</p>}
          {children}
        </div>
        {aside && <div className="auth__aside">{aside}</div>}
      </div>
    </div>
  );
}
