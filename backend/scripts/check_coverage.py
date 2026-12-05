"""Fail unless line and branch coverage each meet the minimum, read from a coverage.py JSON report."""
import json
import sys

MINIMUM = 90.0


def percent(covered: int, total: int) -> float:
    return 100.0 if total == 0 else 100.0 * covered / total


def main(path: str) -> int:
    totals = json.load(open(path))["totals"]
    metrics = {
        "lines/statements": percent(totals["covered_lines"], totals["num_statements"]),
        "branches": percent(totals["covered_branches"], totals["num_branches"]),
    }
    failed = False
    for name, value in metrics.items():
        ok = value >= MINIMUM
        failed |= not ok
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {value:.2f}% (minimum {MINIMUM:.0f}%)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "coverage.json"))
