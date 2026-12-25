import { Link } from 'react-router-dom';
import { CopyField } from '../../components/ui/CopyField';
import { useDocumentTitle } from '../../lib/useAsync';

/** FE-TRACK-09 : télécharger et installer l'extension de navigateur. */
export function TrackerExtensionPage() {
  useDocumentTitle('Extension de navigateur');
  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/tracker">Mon suivi</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Extension de navigateur</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Enregistrer une offre en un clic</h1>
          <p className="page-head__text">
            L’extension lit l’offre affichée dans votre navigateur, même sur un site où vous êtes connecté comme LinkedIn, et l’ouvre dans votre suivi.
          </p>
        </div>
        <a className="btn btn--primary" href="/smartrecruit-extension.zip" download>
          Télécharger l’extension
        </a>
      </header>
      <section className="panel stack" aria-labelledby="extension-install">
        <h2 className="panel__title" id="extension-install">
          Installer dans Chrome ou Edge, sur ordinateur
        </h2>
        <ol className="tracker-steps">
          <li>Décompressez le fichier téléchargé dans un dossier que vous garderez.</li>
          <li>Ouvrez chrome://extensions (ou edge://extensions) et activez le « Mode développeur ».</li>
          <li>Choisissez « Charger l’extension non empaquetée », puis le dossier smartrecruit-extension.</li>
          <li>Cliquez sur l’extension, puis « Régler l’adresse de SmartRecruit », et collez l’adresse ci-dessous.</li>
        </ol>
        <CopyField label="Adresse de SmartRecruit" value={window.location.origin} />
      </section>
      <section className="panel stack" aria-labelledby="extension-privacy">
        <h2 className="panel__title" id="extension-privacy">
          Ce que l’extension voit
        </h2>
        <p>Elle lit seulement la page où vous cliquez sur elle, à ce moment-là. Rien n’est enregistré avant votre relecture.</p>
      </section>
    </div>
  );
}
