from sqlalchemy.engine import make_url

from app.core.config import Settings


def test_database_url_driver_is_installed():
    """Le pilote de l'URL doit être importable : sinon le service s'arrête au démarrage (init_db).

    SQLAlchemy 2.1 associe postgresql:// à psycopg (v3) ; seul psycopg2-binary est installé.
    """
    url = make_url(Settings().database_url)
    assert url.drivername == "postgresql+psycopg2"
    url.get_dialect().import_dbapi()
