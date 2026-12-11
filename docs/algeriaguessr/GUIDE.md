# AlphaGuesser — Operator & Author Guide

**Live game:** <https://algeriaguessr.challs.alphabit.club:9092>

AlphaGuesser is a live, synchronized OSINT game for the AlphaCTF venue. Every
team sees the same photo from somewhere on Earth at the same instant, one pilot controls the
pin and year, and the session summary unlocks the challenge flag after the team
settles a session.

The screenshots below use the local demo stack. The live login uses rCTF mode,
so the local quick-login buttons do not appear in production.

---

## 1. Who uses which surface

| Role | URL | Credential | What they do |
|---|---|---|---|
| Player | `/` | rCTF team token | Pin the camera location, guess the year, submit |
| Author | `/contribute` | Contributor name | Upload and track contributed photos |
| Admin | `/admin` | Admin token | Approve photos, build sessions, direct the game |
| Stage | `/stage` | Stage token | Read-only venue projector |

Organizer tokens are in the **private** `osint/algeriaguessr/kona.yaml`
deployment manifest. Never paste them into the player-facing description, a
public chat, or a screenshot.

![Team sign-in in rCTF mode](screenshots/01-login.png)

---

## 2. First-time setup checklist

Do this once before the first session.

1. Open `/admin` and log in with the admin token.
2. Open `/contribute` and enter the contributor name in a separate window.
3. Collect photos from the authors. Ask them to follow the author guide below.
4. Approve the photos in **Workbench**.
5. Build the first session in **Sessions**.
6. Open `/stage` with the stage token on the venue projector.
7. Publish the session when the room is ready.
8. Start the session from **Sessions** or **Director**.

> [!WARNING]
> Contributed media is stored in the public GCS bucket
> `time-guesser-challenge` (served and thumb images are public; raw originals
> use an unguessable UUID but are not access-controlled by the bucket).
> PostgreSQL is still on `emptyDir`, so a pod recreation resets the photo rows,
> sessions and points even though the image objects remain in GCS. Do not load
> the real competition pool until the database is persistent. The private
> `kona.yaml` embeds the GCS service-account key; rotate it after the event.

---

## 3. Admin: review contributed photos

Open `/admin/workbench`. The left side is the review queue; the right side is
the selected upload.

![Verification Workbench with a pending upload](screenshots/07-admin-workbench.png)

For every submission:

1. Compare the **typed camera pin** with the **EXIF camera pin**, if present.
2. Read the **evidence notes** and the **auto flags**.
3. Open the original at full size if the thumbnail is not enough.
4. Verify the photo follows the rights and safety rules.
5. Check the author is not the same organizer who is approving it, where
   possible. The workbench warns about two-eyes reviews.
6. Choose one action:
   - **Approve → READY** — strips metadata, creates the served image and makes
     the photo selectable in Session Builder.
   - **Reject…** — requires a reviewer note that the author can read.
   - **Retire…** — removes a previously approved photo from future selection.

The **Pool balance** strip shows pending and ready counts. Aim for more READY
photos than you need; a session can only use approved images.

### What the auto flags mean

- **No EXIF GPS on an original photo** — acceptable for family/internet finds,
  but the reviewer must verify the typed pin.
- **EXIF GPS mismatch** — the typed camera position and the photo metadata are
  more than the allowed distance apart. Ask the author to explain.
- **EXIF year mismatch** — the typed year differs from the camera date.
- **Near-duplicate** — the image is visually close to an existing pool image.
  Compare the detail view before approving.
- **Low recommended resolution** — the long edge is below the recommended
  size. It may still be accepted for a family archive.

---

## 4. Admin: build a session

Open `/admin/sessions`.

![Session Builder](screenshots/08-admin-session-builder.png)

1. Click **New session**.
2. Enter a title and the CTF budget.
3. Click **Add READY image** and pick from the approved pool.
4. Set each round's duration and multiplier.
5. Reorder rounds with the up/down controls.
6. Click **Save draft** (the audit reason is required).
7. Review the round table.
8. Click **Publish to lobby** when the schedule is final.
9. Click **Start session** when the room is ready.

Publishing locks editing. A published session appears in the player lobby and
on the stage. The Session Builder is the safest place to start the first
session.

---

## 5. Admin: direct the live show

Open `/admin/director` after the session starts.

![Live Director](screenshots/13-admin-director.png)

You can:

- **Pause** and **Resume** the monotonic round timer.
- **Extend +30 s** or **+60 s**.
- **Skip round** to close early and move to Reveal.
- **Void round…** to exclude a round from the maximum possible score.
- **Void session** to cancel or reverse a session.
- **Force re-sync** the scoreboard outbox.

Every action asks for an audit reason. Destructive actions ask for confirmation.
The truth preview is admin-only and is never sent to players before Reveal.

The live board shows each team's connection, seat, draft, submitted state,
guess and distance. Use it to spot a team that is disconnected or stuck.

---

## 6. Stage: venue projector

Open `/stage` in a separate browser window and log in with the stage token.
Use a 16:9 display and full-screen the browser.

![Stage lobby](screenshots/10-stage-lobby.png)

![Stage reveal](screenshots/15-stage-reveal.png)

![Stage complete](screenshots/17-stage-complete.png)

The stage is read-only. It shows:

- the next session and global standings in the lobby;
- the decrypted photo, timer and submitted count during a round;
- the all-pins reveal, truth and top three after the round;
- the final podium.

There is zero truth on the stage before Reveal.

---

## 7. Player flow

Players sign in at `/` with the team token issued by rCTF.

![Player lobby](screenshots/09-player-lobby.png)

- One player is the **pilot**. A teammate can open a second tab, watch the live
  pin and year, and use **Hand Off** to become the pilot.
- The pilot places the camera pin on the map and chooses the year.
- **Submit guess** is final for the round. The timer auto-submits at 0:00 if a
  pin and year are set.
- After the round, the Reveal shows the truth, every team's pin, the distance,
  the weighted round score and the live leaderboard.
- At the end of the session, the Summary shows the podium, conversion ledger,
  round breakdown and the challenge flag.

![Player round](screenshots/11b-player-round-filled.png)

![Player reveal](screenshots/14-player-reveal.png)

![Player summary with the unlocked flag](screenshots/16-player-summary.png)

### Unlocking the flag

The flag is static for the event and is only returned by the app after the team
has a settled `session_score` ledger row. The summary shows a **Challenge
unlocked** card with a copy button. Submit that flag on the rCTF challenge page.

Keep these two values identical when rotating the flag:

- `challenges[0].flags.rctf` in `osint/algeriaguessr/kona.yaml`
- the `FLAG` environment value in the same deployment manifest

---

## 8. Author guide: contributing photos

This is the part to send to authors.

### What makes a good contribution

- One photo per submission.
- The exact camera position, not the subject position.
- The exact year, not "circa" and not the event date.
- A real verification trail: a landmark, archive caption, date stamp or
  visible street geometry.
- Original photos and family archives are the most valuable. Hard internet
  finds are accepted when the source URL and evidence are strong.
- No private faces, car plates, military sites or other sensitive content.
- Confirm the rights and safety checklist before submitting.
- Do not use AI to guess the location or year. The game is an OSINT challenge;
  the evidence must be human-verifiable.

### Field-by-field

| Field | Required | Notes |
|---|---|---|
| Author handle | yes | 2–40 characters. Use the name the organizers know. |
| Photograph | yes | JPG, PNG or WebP, maximum 25 MB, any resolution. |
| Camera position | yes | Click the exact spot where the camera stood. Drag the pin to fine-tune. It can be anywhere on Earth. |
| Exact year | yes | Four digits, 1830–2026. No approximations. |
| Country | yes | ISO 3166-1 numeric code. The app derives the continent. |
| Place name | yes | 2–100 characters. This is shown on Reveal and the stage. |
| Source type | yes | `Original photo`, `Family archive` or `Internet find`. |
| Source URL | for internet finds | Required when the source type is an internet find. |
| Evidence notes | yes | At least 15 characters. Explain how you proved the spot and year. |
| Difficulty | yes | Easy, medium or hard. This is informational for the pool. |
| Rights checklist | yes | Confirm no private faces, plates or sensitive sites, and that the place and year are verified. |

### Submit and status

1. Open `/contribute` and enter the contributor name.
2. Fill the form, set the map pin and submit.
3. The app returns **Accepted · PENDING_REVIEW** and shows the row in
   **My submissions**.
4. An organizer reviews it in the Workbench.
5. The row becomes:
   - **Ready** — approved and available for sessions.
   - **Rejected** — read the reviewer note and re-submit a corrected photo if
     appropriate.
   - **Retired** — previously approved, no longer selectable for new sessions.

![Author form](screenshots/04-author-contribute.png)

![Contribution details](screenshots/04b-author-details.png)

![Author submissions table](screenshots/05-author-submissions.png)

### What to tell authors (copy-paste)

> **AlphaGuesser photo contributions**
>
> We are collecting photos from around the world for the live AlphaGuesser game at
> AlphaCTF. You can contribute at:
>
> `https://algeriaguessr.challs.alphabit.club:9092/contribute`
>
> Enter your contributor name. No token is needed.
>
> For each photo, we need:
>
> - the photo file (JPG, PNG or WebP, max 25 MB, any resolution);
> - the exact camera position, marked on the map (the camera spot, not the
>   subject);
> - the exact year, not "circa";
> - the country and a short place name;
> - a short evidence note: landmark, archive caption, date stamp or street
>   geometry that proves the spot and year;
> - the source type and, for internet finds, the source URL;
> - the rights and safety confirmation.
>
> Please avoid private faces, car plates, military sites and sensitive
> locations. Original photos and family archives are the most valuable.
>
> Submitted photos are reviewed by a second organizer. You will see the status
> in **My submissions**; if a photo is rejected, read the reviewer note before
> re-submitting.
>
> Aim for 3–10 photos per author. We especially need coverage across the world
> and across different decades.

### Author FAQ

**Do I need an account?** No. Enter your contributor name; there is no token.

**Can I submit the same photo twice?** No. The app rejects exact duplicates and
flags near-duplicates.

**Can I edit after submitting?** No. Wait for review; if rejected, submit a
corrected photo.

**Can I approve my own photo?** No. A different organizer should review it.

**What if the photo has no EXIF?** That is fine for family and internet finds.
Set the camera pin and year manually and explain the evidence.

**What if the photo is a recent original?** That is welcome. Use the date the
photo was taken, not the date of the event.

---

## 9. Operations runbook

| Situation | Action |
|---|---|
| Bad photo discovered before a session | Reject it in Workbench or leave it out of the session |
| Bad photo discovered during a round | Director → **Skip round**, then **Void round…** |
| Bad photo discovered after the session | Director → **Void round…** with the round number; points recalculate |
| Server restarts mid-session | The app boots live sessions into **PAUSED**; resume from Director |
| Team stuck or disconnected | Check the live board; pause/extend if needed |
| Scoreboard outbox failing | Admin → Overview / Teams → **Re-sync** |
| Need to cancel a session | Director → **Void session** with an audit reason |
| Stage shows the wrong surface | Log out and sign in with the stage token at `/stage` |

### Health and assets

```bash
curl -fsS https://algeriaguessr.challs.alphabit.club:9092/up
curl -fsS -H 'Range: bytes=0-1023' \
  https://algeriaguessr.challs.alphabit.club:9092/tiles/algeria.pmtiles
```

Expected: `/up` returns `200` with `"mode":"rctf2"`, and the tile request
returns `206`.

### Storage warning

Contributed media is stored in `gs://time-guesser-challenge`; the app writes
through the service-account key embedded in the private `kona.yaml`. Served
images (`https://storage.googleapis.com/time-guesser-challenge/<id>.jpg`) and
summary thumbs (`thumb-<id>.jpg`) are public. Raw originals live under
`raw/<id>.<ext>` and are only protected by their random UUID.

PostgreSQL still uses `emptyDir`, so a pod recreation resets the image rows,
sessions and points while the GCS objects remain orphaned. The database
persistence fix is still the PVC variant from PR #41 or an external Postgres.
Rotate the GCS service-account key after the event; the private `kona.yaml`
also contains the database credential, organizer tokens, signing secrets and
flag.

---

## 10. Local verification

The exact app image is tested locally with the custom non-root PostgreSQL
image:

```bash
cd osint/algeriaguessr/solution
docker compose up --build
```

Open <http://localhost:8080>. Local quick-login buttons are shown in local
mode. Local organizer tokens are in `solution/README.md`.

Latest verification:

- Full Playwright U1–U18 suite: **20/20**
- Unit vectors: **21/21**
- Go race suite: **PASS**
- Konata native schema check: **PASS**
- Repository toolkit tests: **19/19**
- Live `/up`, SPA, PMTiles Range (`206`), glyphs (`200`), admin/author/stage
  login: **PASS**

---

## 11. Files

| Path | Purpose |
|---|---|
| `osint/algeriaguessr/kona.yaml` | Native Konata deployment, private values |
| `osint/algeriaguessr/challenge/` | Go server, React app and map assets |
| `osint/algeriaguessr/db/` | Custom non-root PostgreSQL image |
| `osint/algeriaguessr/solution/` | Local stack and private operations notes |
| `docs/challenge-descriptions/algeriaguessr.md` | rCTF player-facing copy |
| `frontend/scripts/doc-shots.mjs` | Reproducible screenshot generator |
