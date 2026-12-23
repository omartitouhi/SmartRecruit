import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { HOME_BY_ROLE, useAuth } from '../../auth/context';
import { isEnabled, loadFeatureFlags } from '../../lib/featureFlags';
import { initials, ROLE_LABEL } from '../../lib/format';
import type { Role } from '../../types';
import { AssistantChat } from '../domain/AssistantChat';
import { Brand, DemoBanner } from './Brand';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { NotificationBell } from './NotificationBell';
import { LanguageToggle } from './LanguageToggle';
import { ThemeToggle } from './ThemeToggle';

/** Stroke icon paths (24×24 grid), drawn inline so the sidebar needs no icon library. */
const ICON = {
  home: 'M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3',
  star: 'M12 3l2.4 5.2 5.6.7-4.1 3.9 1 5.6L12 15.6 7.1 18.4l1-5.6L4 8.9l5.6-.7z',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  jobs: 'M3 8a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2zM9 6V4h6v2',
  plus: 'M12 5v14M5 12h14',
  building: 'M4 21V5l8-2v18M12 9l8 2v10M8 9h1M8 13h1M8 17h1M16 15h1M16 18h1',
  people:
    'M16 20v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM20 20v-1a3.5 3.5 0 00-2.5-3.3',
  comment: 'M4 5h16v11H9l-5 4z',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 113.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  card: 'M3 6h18v12H3zM3 10h18M7 15h3',
  chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
} as const;

const NAV: Record<Role, { to: string; label: string; icon: keyof typeof ICON; end?: boolean; flag?: string }[]> = {
  CANDIDATE: [
    { to: '/candidate', label: 'Tableau de bord', icon: 'home', end: true },
    { to: '/candidate/jobs', label: 'Offres', icon: 'search' },
    { to: '/candidate/recommendations', label: 'Recommandées', icon: 'star', flag: 'ai-recommendation' },
    { to: '/candidate/saved', label: 'Favoris et alertes', icon: 'bookmark' },
    { to: '/candidate/applications', label: 'Mes candidatures', icon: 'doc' },
    { to: '/candidate/events', label: 'Événements', icon: 'calendar' },
    { to: '/candidate/market', label: 'Tendances', icon: 'chart' },
    { to: '/candidate/profile', label: 'Mon profil', icon: 'user' },
    { to: '/help', label: 'Aide', icon: 'help' },
  ],
  RECRUITER: [
    { to: '/recruiter', label: 'Tableau de bord', icon: 'home', end: true },
    { to: '/recruiter/jobs', label: 'Mes offres', icon: 'jobs', end: true },
    { to: '/recruiter/jobs/new', label: 'Publier une offre', icon: 'plus' },
    { to: '/recruiter/talents', label: 'CVthèque', icon: 'search' },
    { to: '/recruiter/talent-pool', label: 'Vivier', icon: 'bookmark' },
    { to: '/recruiter/company', label: 'Entreprise', icon: 'building' },
    { to: '/recruiter/team', label: 'Équipe', icon: 'people' },
    { to: '/recruiter/events', label: 'Événements', icon: 'calendar' },
    { to: '/recruiter/subscription', label: 'Abonnement', icon: 'card' },
    { to: '/recruiter/templates', label: 'Modèles de messages', icon: 'comment' },
    { to: '/recruiter/profile', label: 'Mon profil', icon: 'user' },
    { to: '/help', label: 'Aide', icon: 'help' },
  ],
  ADMIN: [
    { to: '/admin', label: 'Tableau de bord', icon: 'home', end: true },
    { to: '/admin/users', label: 'Utilisateurs', icon: 'people' },
    { to: '/admin/jobs', label: 'Offres', icon: 'jobs' },
    { to: '/admin/reviews', label: 'Avis', icon: 'comment' },
    { to: '/admin/support', label: 'Support', icon: 'help' },
    { to: '/admin/audit-log', label: 'Journal d’audit', icon: 'list' },
  ],
};

/** Short hint shown under the navigation, one per space. */
const TIP: Record<Role, { title: string; text: string }> = {
  CANDIDATE: {
    title: 'Un profil complet',
    text: 'Ajoutez compétences et expériences : vos scores de compatibilité gagnent en précision.',
  },
  RECRUITER: {
    title: 'Chaque score s’explique',
    text: 'Ouvrez une candidature pour voir le détail du score, critère par critère.',
  },
  ADMIN: {
    title: 'Modération',
    text: 'Les offres signalées et les comptes suspendus se gèrent depuis cet espace.',
  },
};

function Icon({ path }: { path: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

export function AppLayout() {
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  useEffect(() => {
    void loadFeatureFlags().then(setFlags);
  }, []);
  const { account, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close menus on navigation (state adjusted during render, not in an effect).
  const [path, setPath] = useState(location.pathname);
  if (path !== location.pathname) {
    setPath(location.pathname);
    setNavOpen(false);
    setMenuOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      // The focused entry disappears: give the focus back to the button.
      menuRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  if (!account) return null;

  async function onLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <DemoBanner />
      <div className="app">
        <aside className="side" data-open={navOpen}>
          <div className="side__top">
            <Brand to={HOME_BY_ROLE[account.role]} />
            <NotificationBell accountId={account?.id} />
            <LanguageToggle />
            <ThemeToggle />
            <button
              type="button"
              className="btn btn--quiet menu-toggle"
              aria-expanded={navOpen}
              aria-controls="app-nav"
              onClick={() => setNavOpen((o) => !o)}
            >
              {navOpen ? 'Fermer' : 'Menu'}
            </button>
          </div>
          <nav className="side__nav" id="app-nav" aria-label="Navigation de l’espace">
            {NAV[account.role].filter((item) => !item.flag || isEnabled(flags, item.flag)).map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className="side__link">
                <Icon path={ICON[item.icon]} />
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="side__tip">
            <b>{TIP[account.role].title}</b>
            {TIP[account.role].text}
          </div>
          <div className="side__foot">
            <div className="account" ref={menuRef}>
              <button
                type="button"
                className="account__button"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span className="avatar" aria-hidden="true">
                  {initials(account.email)}
                </span>
                <span className="account__who">
                  <b>{account.email}</b>
                  <span className="account__label">{ROLE_LABEL[account.role]}</span>
                </span>
              </button>
              {menuOpen && (
                <div className="account__menu">
                  <div className="account__meta">
                    <div className="cell-strong" style={{ color: 'var(--strong)', fontWeight: 500 }}>
                      {account.email}
                    </div>
                    <div className="muted">{ROLE_LABEL[account.role]}</div>
                  </div>
                  {account.role === 'CANDIDATE' && (
                    <NavLink className="account__item" to="/candidate/profile">
                      Mon profil
                    </NavLink>
                  )}
                  <NavLink className="account__item" to="/security">
                    Sécurité
                  </NavLink>
                  <NavLink className="account__item" to="/">
                    Page d’accueil
                  </NavLink>
                  <button type="button" className="account__item" onClick={onLogout}>
                    Se déconnecter
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
        <main id="main" className="main" tabIndex={-1}>
          <EmailVerificationBanner />
          <Outlet />
        </main>
        {account.role === 'CANDIDATE' && <AssistantChat />}
      </div>
    </>
  );
}
