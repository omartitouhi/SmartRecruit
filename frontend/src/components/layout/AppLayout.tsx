import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { HOME_BY_ROLE, useAuth } from '../../auth/context';
import { isEnabled, loadFeatureFlags } from '../../lib/featureFlags';
import { initials, ROLE_LABEL } from '../../lib/format';
import type { Role } from '../../types';
import { AssistantChat } from '../domain/AssistantChat';
import { RecruiterCopilot } from '../domain/RecruiterCopilot';
import { AnnouncementBar } from './AnnouncementBar';
import { Brand, DemoBanner } from './Brand';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { NotificationBell } from './NotificationBell';
import { LanguageToggle } from './LanguageToggle';
import { ThemeToggle } from './ThemeToggle';

type NavItem = { to: string; label: string; end?: boolean; flag?: string; more?: boolean };

/** `more`: listed under « Plus » when the capsule is laid out in one line. */
const NAV: Record<Role, NavItem[]> = {
  CANDIDATE: [
    { to: '/candidate', label: 'Tableau de bord', end: true },
    { to: '/candidate/jobs', label: 'Offres' },
    { to: '/candidate/recommendations', label: 'Recommandées', flag: 'ai-recommendation' },
    { to: '/candidate/saved', label: 'Favoris et alertes' },
    { to: '/candidate/applications', label: 'Mes candidatures' },
    { to: '/candidate/tracker', label: 'Mon suivi' },
    { to: '/candidate/profile', label: 'Mon profil', more: true },
    { to: '/candidate/practice', label: 'Entraînement', flag: 'ai-practice', more: true },
    { to: '/candidate/company-messages', label: 'Messages des entreprises', flag: 'campaigns', more: true },
    { to: '/candidate/career', label: 'Parcours de carrière', flag: 'ai-career-path', more: true },
    { to: '/candidate/mentoring', label: 'Mentorat', flag: 'mentoring', more: true },
    { to: '/candidate/events', label: 'Événements', flag: 'events', more: true },
    { to: '/candidate/market', label: 'Tendances', more: true },
    { to: '/help', label: 'Aide', more: true },
  ],
  RECRUITER: [
    { to: '/recruiter', label: 'Tableau de bord', end: true },
    { to: '/recruiter/jobs', label: 'Mes offres', end: true },
    { to: '/recruiter/jobs/new', label: 'Publier une offre' },
    { to: '/recruiter/talents', label: 'CVthèque' },
    { to: '/recruiter/talent-pool', label: 'Vivier' },
    { to: '/recruiter/company', label: 'Entreprise' },
    { to: '/recruiter/campaigns', label: 'Messages au vivier', flag: 'campaigns', more: true },
    { to: '/recruiter/imports', label: 'Import de CV', flag: 'cv-import', more: true },
    { to: '/recruiter/team', label: 'Équipe', more: true },
    { to: '/recruiter/offers', label: 'Propositions d’embauche', more: true },
    { to: '/recruiter/pipeline', label: 'Étapes de recrutement', more: true },
    { to: '/recruiter/mentoring', label: 'Mentorat', flag: 'mentoring', more: true },
    { to: '/recruiter/events', label: 'Événements', flag: 'events', more: true },
    { to: '/recruiter/fairness', label: 'Équité de l’IA', more: true },
    { to: '/recruiter/subscription', label: 'Abonnement', more: true },
    { to: '/recruiter/templates', label: 'Modèles de messages', more: true },
    { to: '/recruiter/profile', label: 'Mon profil', more: true },
    { to: '/help', label: 'Aide', more: true },
  ],
  ADMIN: [
    { to: '/admin', label: 'Tableau de bord', end: true },
    { to: '/admin/users', label: 'Utilisateurs' },
    { to: '/admin/jobs', label: 'Offres' },
    { to: '/admin/reviews', label: 'Avis' },
    { to: '/admin/fairness', label: 'Équité de l’IA' },
    { to: '/admin/support', label: 'Support' },
    { to: '/admin/control', label: 'Contrôle' },
    { to: '/admin/audit-log', label: 'Journal d’audit' },
  ],
};

/** An open menu closes on a click outside and on Escape, which gives the focus back to its button. */
function useDismiss(ref: RefObject<HTMLDivElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      ref.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, close]);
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
  const [moreOpen, setMoreOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  // Close menus on navigation (state adjusted during render, not in an effect).
  const [path, setPath] = useState(location.pathname);
  if (path !== location.pathname) {
    setPath(location.pathname);
    setNavOpen(false);
    setMenuOpen(false);
    setMoreOpen(false);
  }

  useDismiss(menuRef, menuOpen, useCallback(() => setMenuOpen(false), []));
  useDismiss(moreRef, moreOpen, useCallback(() => setMoreOpen(false), []));

  if (!account) return null;

  async function onLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const items = NAV[account.role].filter((item) => !item.flag || isEnabled(flags, item.flag));
  const more = items.filter((item) => item.more);
  const link = (item: NavItem) => (
    <NavLink key={item.to} to={item.to} end={item.end} className="nav__link">
      {item.label}
    </NavLink>
  );

  return (
    <>
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <DemoBanner />
      <header className="bar bar--app" data-open={navOpen}>
        <div className="bar__in">
          <Brand to={HOME_BY_ROLE[account.role]} />
          <nav className="nav" id="app-nav" aria-label="Navigation de l’espace">
            {items.filter((item) => !item.more).map(link)}
            {more.length > 0 && (
              <div className="nav__more" ref={moreRef}>
                <button
                  type="button"
                  className="nav__link nav__more-button"
                  aria-expanded={moreOpen}
                  aria-controls="app-nav-more"
                  data-current={more.some((item) => location.pathname.startsWith(item.to))}
                  onClick={() => setMoreOpen((o) => !o)}
                >
                  Plus
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                <div className="nav__menu" id="app-nav-more" data-open={moreOpen}>
                  {more.map(link)}
                </div>
              </div>
            )}
          </nav>
          <div className="bar__actions">
            <button
              type="button"
              className="btn btn--quiet menu-toggle"
              aria-expanded={navOpen}
              aria-controls="app-nav"
              onClick={() => setNavOpen((o) => !o)}
            >
              {navOpen ? 'Fermer' : 'Menu'}
            </button>
            <LanguageToggle />
            <ThemeToggle />
            <NotificationBell accountId={account.id} />
            <div className="account" ref={menuRef}>
              <button
                type="button"
                className="account__button"
                aria-expanded={menuOpen}
                aria-label={`Mon compte, ${account.email}`}
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span className="avatar" aria-hidden="true">
                  {initials(account.email)}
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
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <AnnouncementBar />
        <EmailVerificationBanner />
        <Outlet />
      </main>
      {account.role === 'CANDIDATE' && isEnabled(flags, 'ai-assistant') && <AssistantChat />}
      {account.role === 'RECRUITER' && isEnabled(flags, 'ai-copilot') && <RecruiterCopilot />}
    </>
  );
}
