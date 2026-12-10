# Private solution

Expected flag: `Alphactf{215459016_13/06/1941}`

## Prerequisites

- The handout `grave_year_section.jpeg`.
- An internet connection. No account is needed for the grave record; some memorial
  sites rate-limit automated clients, so use a normal browser.
- French reading help for `Régiment d'Artillerie Divisionnaire` (R.A.D.) is not
  required, but it confirms the unit named in the description.

## Solve path

1. Inspect the handout. The stèle carries an étoile et croissant (star and crescent)
   on top and a rectangular inscription panel. That combination is the standard
   Muslim headstone of a French military cemetery, so the player is looking for a
   war grave record, not a civilian one.
2. Search the soldier named in the description together with his unit, e.g.
   `Abderrahmane Ben Hamou 54e régiment d'artillerie divisionnaire`. Direct name
   searches on memorial sites also work.
3. Open the matching memorial record. The page URL exposes the memorial ID, and the
   record states the death date. For this soldier:

   - Memorial ID: `215459016`
   - Date of death: `13/06/1941` (13 June 1941)

4. Submit `Alphactf{215459016_13/06/1941}`.

## Smoke test from a clean deployment

Download the attachment from the challenge panel, confirm it is the single JPEG
`grave_year_section.jpeg` (no archive, no accompanying text file), then repeat
steps 2 and 3 in a fresh browser profile. The memorial ID and the death date must be
readable from the record page without any tooling or repository access.

## Failure cases

- A player who searches the unit only will land on the lineage pages of the 54e
  régiment d'artillerie and never reach the grave record; the soldier's full name is
  the search key.
- Automated clients are rejected by some memorial sites. Do not treat a blocked
  fetch as evidence that the record does not exist, and verify manually before
  changing the metadata or the flag.
