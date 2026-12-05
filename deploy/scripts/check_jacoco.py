"""Seuils de couverture JaCoCo d'un service backend (BE-OPS-12).

Lit target/site/jacoco/jacoco.csv (produit par jacoco:report) et échoue si la couverture des lignes
ou des branches passe sous le seuil. Le CI appelle JaCoCo en ligne de commande, sans pom à modifier :
la règle jacoco:check demandant une configuration XML, le contrôle est fait ici.

Usage : python deploy/scripts/check_jacoco.py backend/<service> [--line 85] [--branch 75]
Seuils fixés sous les valeurs mesurées (lignes ≥ 91 %, branches ≥ 81 % selon le service).
"""
import argparse
import csv
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("service_dir", type=Path)
parser.add_argument("--line", type=float, default=85.0)
parser.add_argument("--branch", type=float, default=75.0)
args = parser.parse_args()

report = args.service_dir / "target" / "site" / "jacoco" / "jacoco.csv"
if not report.is_file():
    sys.exit(f"Rapport JaCoCo introuvable : {report}")

with report.open(encoding="utf-8") as f:
    rows = list(csv.DictReader(f))


def percent(counter: str) -> float:
    covered = sum(int(r[f"{counter}_COVERED"]) for r in rows)
    missed = sum(int(r[f"{counter}_MISSED"]) for r in rows)
    return 100.0 if covered + missed == 0 else 100.0 * covered / (covered + missed)


failed = False
for counter, floor in (("LINE", args.line), ("BRANCH", args.branch)):
    value = percent(counter)
    ok = value >= floor
    failed |= not ok
    print(f"{'OK  ' if ok else 'FAIL'} {args.service_dir.name} {counter.lower()} {value:.1f} % (seuil {floor:.0f} %)")
    if not ok:
        print(f"::error::{args.service_dir.name} : couverture {counter.lower()} {value:.1f} % < {floor:.0f} %")
sys.exit(1 if failed else 0)
