"""Réglages communs à la précompilation et à l'exécution : un .cwasm n'est relu que par un moteur identique."""

import platform

from wasmtime import Config, Engine


def new_engine() -> Engine:
    config = Config()
    config.epoch_interruption = True
    # Cible générique : une image construite sur un processeur récent démarre aussi sur un plus ancien.
    config.target = f"{platform.machine()}-unknown-linux-gnu"
    return Engine(config)
