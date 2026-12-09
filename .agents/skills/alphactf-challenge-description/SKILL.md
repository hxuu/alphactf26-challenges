---
name: alphactf-challenge-description
description: Write or revise player-facing rCTF challenge descriptions, including setup and connection instructions in AlphaCTF metadata.
---

# Write an AlphaCTF challenge description

1. Read the author's brief and existing player-facing copy. Confirm the public entry point from challenge metadata or the author. Use public facts, preserve the premise and title, and leave private flags, infrastructure details, and solution steps out of the description.
2. Open with the premise and give the player a concrete first step or objective. Use active voice and short sentences. Replace em dashes and any entities that render them with periods or commas. Put setup details in prose or in a blockquote alert when they need emphasis. Check alert syntax in the [rCTF Markdown guide](https://rctf.osec.io/admin/markdown.md).
3. For a fixed endpoint, use `> [!CONNECTION]` followed by one quoted line with the verified URL or command if rCTF or the generator does not already supply it. rCTF renders the value as a link or copyable command. For an instanced challenge, name the service as it appears in the instance panel and let that panel supply the host and port.
4. For copy-only requests, return paste-ready Markdown. For an edit, update `description` in `challenge.yaml` and regenerate with `python tools/challenge.py render CATEGORY/SLUG --konata`, or update the applicable `challenges[].description` in native `kona.yaml`. For generated challenges, `challenge.yaml` is the source of truth — never edit `kona.yaml` by hand; render after every metadata change and commit the regenerated `kona.yaml`. Use a literal YAML block scalar (`|-`) for multiline copy. Keep the title in metadata because rCTF displays it separately.
5. Verify the public instructions against the actual setup. Check that the final description has no em dashes, private details, or duplicate connection instructions after rendering. If metadata changed, run `python tools/challenge.py check CATEGORY/SLUG --konata` and confirm it passes (stale generated `kona.yaml` fails CI). If a player preview is available, check alerts and links there.

For examples that rely on the instance panel, see [Hidden](../../../docs/challenge-descriptions/hidden.md) and [Cite 6 Resto](../../../docs/challenge-descriptions/cite-6-resto.md).
