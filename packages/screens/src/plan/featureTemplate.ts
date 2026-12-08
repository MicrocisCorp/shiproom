// The repository template takes precedence. These sections are the starting point for projects without one.
export function featureTemplate() {
  return ["**Status**: Draft", "## User Scenarios & Testing", "### User Story 1 (Priority: P1)",
    "**Independent Test:**", "**Acceptance Scenarios:**", "1. **Given** …, **When** …, **Then** …",
    "### Edge Cases", "## Requirements", "### Functional Requirements",
    "- **FR-001**: ",
    "## Success Criteria", "### Measurable Outcomes", "- **SC-001**: ", "## Assumptions"].filter(Boolean).join("\n\n") + "\n";
}
