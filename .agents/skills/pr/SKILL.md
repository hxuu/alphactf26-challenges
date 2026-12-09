---
name: pr
description: Draft or revise a pull request body using the diff, verification evidence, and merge risk.
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

# Write a PR body

Inspect the diff against the PR base and use the originating issue or request for intent. Write for a reviewer who has the diff and may lack the conversation. Use these sections in order.

## Summary

State the outcome and why it matters. Use a short paragraph or bullets for a small change. When structure is easier to scan visually, choose the smallest useful view.

- Pseudocode for logic, a call tree for execution order, or Mermaid for interactions between components.
- A file or component tree when ownership or layout changes.
- A focused diff when existing context explains the change. Show the whole block when most of it is new or order matters.

## Evidence

Report the check and the observed result. Use before and after evidence when comparable results exist, such as screenshots for a visual change or a regression check that fails on the base and passes on the branch. Name checks still pending. For a challenge deployment, name the challenge path, player-facing exposure, and any checks that require maintainers.

## Merge Danger

- **Door** State whether the merge is a two-way or one-way door. Name any deployment or data effects that reverting the commit would leave behind.
- **Blast Radius** Name the affected surface. Distinguish a single challenge from shared configuration or a full resync when relevant.

Read the completed body against the diff. Keep the evidence redacted and make sure pending checks are clear. Publish only when the user has authorized opening or updating the PR.
