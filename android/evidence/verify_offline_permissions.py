#!/usr/bin/env python3
"""Fail-closed check of the offline companion's aapt permission report."""
import argparse
import re
from pathlib import Path

EXPECTED_PACKAGE = "company.hometrades.swarmcompanion"

def verify_report(report: str) -> None:
    lines = [line.strip() for line in report.splitlines() if line.strip()]
    if not lines:
        raise ValueError("empty APK permission report")
    # aapt dump permissions emits one package header, followed by permission
    # declarations if present. A1 allows only the package header.
    if not re.fullmatch(r"package:\s+" + re.escape(EXPECTED_PACKAGE), lines[0]):
        raise ValueError("missing or unexpected APK package")
    if len(lines) != 1:
        raise ValueError("unexpected APK permission report entries; inspect report")

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    try:
        verify_report(args.report.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError) as error:
        parser.exit(1, f"Offline APK gate failed: {error}\n")
    print("Offline APK gate passed: expected package, no permission entries")

if __name__ == "__main__":
    main()
