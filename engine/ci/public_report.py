"""Prints a run report for the public run page: counts only, and people as "person 1", "person 2" instead of their ids.

    python engine/ci/public_report.py work/report.json
"""
import json
import re
import sys
from pathlib import Path

DROP = ('log', 'keys', 'yc')
BUILTIN = ('farhan_shaikh', 'sana_ansari')


def anonymous(report, people=()):
    if isinstance(report, dict):
        report = {k: v for k, v in report.items() if k not in DROP}
    text = json.dumps(report, indent=1)
    known = list(BUILTIN) + sorted(set(people) - set(BUILTIN)) + sorted(set(re.findall(r'\bp_[0-9a-f]{12}\b', text)) - set(people))
    for i, cid in enumerate(known, 1):
        text = re.sub(rf'(?<![a-z0-9_]){re.escape(cid)}(?![a-z0-9_])', f'person {i}', text)
    return text


if __name__ == '__main__':
    path = Path(sys.argv[1])
    profiles = path.parent / 'profiles.json'
    try:
        people = list(json.loads(profiles.read_text())) if profiles.exists() else []
    except ValueError:
        people = []
    print(anonymous(json.loads(path.read_text()), people))
