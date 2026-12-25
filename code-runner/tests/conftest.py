import pytest

from app import build, config


@pytest.fixture(scope="session", autouse=True)
def runtimes():
    """Les interpréteurs, préparés une fois (npm ci dans runtimes/ d'abord)."""
    if not (config.RUNTIMES_DIR / "sqlite.cwasm").exists():
        build.build(config.RUNTIMES_DIR.parent / "node_modules", config.RUNTIMES_DIR)
