---
name: alphactf-challenge-description
description: Write or revise player-facing AlphaCTF challenge descriptions for rCTF. Use for challenge copy, player instructions, and Markdown formatting in Konata challenge metadata.
---

# Write an AlphaCTF challenge description

## Draft the player-facing copy

1. Read the author's brief, existing description, or documentation for the player-facing entry point. Preserve the challenge title and intent. Use public facts about the premise and setup. Keep solutions, credentials, flags, and private infrastructure details out of the copy.
2. Open with a concrete premise. Follow with the player's first step or objective. Use active voice and short sentences. Exclude em dashes, including the Unicode character U+2014 and HTML entities that render it.
3. Check the [rCTF Markdown guide](https://rctf.osec.io/admin/markdown.md). Use standard Markdown for emphasis, links, lists, and code. Add `> [!NOTE]` for a setup detail players need, or an `IMPORTANT` or `WARNING` alert if missing the information could block play. Leave alerts out when plain prose is enough. Use the documented alert markers and keep each body line inside the blockquote.
4. Use `> [!CONNECTION]` only for a verified player URL or connection command that the platform does not already display. Put a single URL or command on the next quoted line. rCTF treats the alert body as a literal value. Let rCTF display team-specific connection details when players launch an instance. Keep placeholders and guesses about hosts, ports, and client requirements out of player copy.

## Place and verify the copy

- In a generated challenge, put the Markdown under `description: |-` in `challenge.yaml`, regenerate `kona.yaml`, and check the diff. In a native challenge, put it under `challenges[].description` in `kona.yaml`.
- When the task is copy-only or no challenge config exists, deliver paste-ready Markdown. Keep the title outside the description, since rCTF displays it separately.
- Reread the final text for active voice, em dashes, accurate player instructions, and accidental hints. When metadata changes, validate it with the repository's Konata checker. If a preview is available, verify headings, alerts, and links in the rendered view.

See the [Hidden](../../../docs/challenge-descriptions/hidden.md) and [Cite 6 Resto](../../../docs/challenge-descriptions/cite-6-resto.md) drafts for short descriptions without fixed connection details.
