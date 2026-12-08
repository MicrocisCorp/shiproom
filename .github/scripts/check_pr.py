"""Check PR metadata without executing or displaying contributor-supplied content."""
import json
import os
import re
from pathlib import Path

def validate(body, template):
    body = re.sub(r"<!--.*?-->", "", body, flags=re.DOTALL)
    errors = []
    headings = list(re.finditer(r"^## (.+?)\s*$", body, re.MULTILINE))
    sections = {}
    for index, heading in enumerate(headings):
        end = headings[index + 1].start() if index + 1 < len(headings) else len(body)
        sections[heading[1]] = body[heading.end():end].strip()
    for key in ("Change", "Verification"):
        if not sections.get(key):
            errors.append(f"Complete the {key} section.")
    terms = sections.get("Contributor terms", "").splitlines()
    for line in template.splitlines():
        if line.startswith("- [ ] ") and not any(
            item[:6].lower() == "- [x] " and item[6:] == line[6:] for item in terms
        ):
            errors.append("Keep and check both acknowledgments from the PR template.")
            break
    return errors

if __name__ == "__main__":
    pr = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())["pull_request"]
    if pr["user"]["login"] == "dependabot[bot]" and pr["user"]["type"] == "Bot":
        print("GitHub Dependabot update. Human contribution declarations do not apply.")
    else:
        template = Path(".github/PULL_REQUEST_TEMPLATE.md").read_text()
        errors = validate(pr.get("body") or "", template)
        if errors:
            raise SystemExit("\n".join(errors))
        print("Description, verification, and contributor acknowledgments present.")
