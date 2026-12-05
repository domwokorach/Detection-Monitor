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
    rows = ["### Backend coverage (Python, pytest-cov)", "", "| Metric | % | Minimum | Status |", "|---|---:|---:|:---|"]
    for name, value in metrics.items():
        ok = value >= MINIMUM
        failed |= not ok
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {value:.2f}% (minimum {MINIMUM:.0f}%)")
        rows.append(f"| {name} | {value:.2f} | {MINIMUM:.0f} | {'pass' if ok else 'FAIL'} |")
    # Markdown copy for the CI job summary and the pull request comment.
    with open("coverage-summary.md", "w") as out:
        out.write("\n".join(rows) + "\n")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "coverage.json"))
