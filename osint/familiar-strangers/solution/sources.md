# Parallel Worlds (Familiar Strangers) — sources and deployment notes

Footage and provenance checked December 9, 2026. The two-image solve path was checked December 10, 2026. This file contains solution spoilers.

## Footage credits

The two corridor stills are full 1920 × 1080 RGB frames from public gameplay recordings. I adjusted their brightness globally and encoded clean PNGs without text, EXIF or XMP chunks. The frames already had no creator watermark or game title. Native gameplay details remain visible.

| Attachment | Recording and time | Provenance and changes |
| --- | --- | --- |
| `capture_01.png` | **Seedox**, *Ловим призрака РЕБЕНКА в школе ♦ Ghost Watchers*, **01:49.000**, displayed date November 4, 2024. [Source video](https://www.youtube.com/watch?v=iWEI-4B--o8&t=109s) | Ghost Watchers, City School. Native 1080p frame with the Ritual Mask and locker banks. Mild brightness lift. |
| `capture_02.png` | **Ares1020**, *PHASMOPHOBIA Ep. 9 I Brownstone High School*, **07:30.000**, displayed date November 19, 2020. [Source video](https://www.youtube.com/watch?v=h3vVqCNBk_c&t=450s) | Phasmophobia, Brownstone High School. Native 1080p frame with the meter, vented lockers, and mosaic corridor. Brightness lift for visibility. |

### Redistribution status

Each source video’s public YouTube watch page reports **Creative Commons Attribution license (reuse allowed)**. This is an affirmative reuse grant from each uploader for the rights they control. Archive the credits above with the challenge, and display them with the stills if publishing under that grant. A spoiler-labelled credit block can preserve the investigation for participants who prefer to solve from the frames. [YouTube license terms and attribution guidance](https://support.google.com/youtube/answer/2797468)

Public competition distribution of the underlying game imagery remains **unverified**. Kinetic Games publishes separate guidelines for gameplay uploads and a noncommercial fan-creation policy, but I found no express grant covering these standalone CTF downloads. Renderise’s public press kit contains promotional media, but I found no express grant that applies to the Seedox recording’s game imagery in this use. Confirm the scope with the rights holders before releasing the PNGs. The files in `attachments/` are organizer review copies until that point. No permission request was sent. [Kinetic Games gaming content guidelines](https://www.kineticgames.co.uk/gaming-content-guidelines) · [Kinetic Games fan creation policy](https://www.kineticgames.co.uk/fan-creation-policy) · [Renderise’s pinned press-kit post](https://steamcommunity.com/app/1850740/discussions/0/3266809271729488893/)

## Evidence and reference checks

| Fact | Evidence |
| --- | --- |
| Ghost Watchers, City School | The official wiki names the map and shows the Ritual Mask held in the first capture. Older City School gameplay corroborates the school corridor. The independent FlippJoe walkthrough is available as a reference. Its uploader reuse license could not be verified. [City School](https://ghostwatchers.wiki.gg/wiki/City_School) · [Ritual Mask](https://ghostwatchers.wiki.gg/wiki/Ritual_Mask) · [FlippJoe gameplay](https://www.youtube.com/watch?v=T2jWSy4pYog) |
| Phasmophobia, Brownstone High School | Kinetic Games names the game and map in its patch notes. The equipment wiki documents the EMF Reader visible in the older footage. The supplied DrybearGamers video is public and explicitly identifies Brownstone High School. Its uploader reuse license could not be verified, so it serves as a reference. [Kinetic Games patch notes](https://www.kineticgames.co.uk/news/phasmophobia-v01900-quality-of-life-part-2) · [DrybearGamers gameplay](https://www.youtube.com/watch?v=wvARkM4Eba8) · [EMF Reader](https://phasmophobia.wattle.wiki/wiki/EMF_Reader) |
| Shared kit and specific objects | The publisher’s Unity description identifies Phasmophobia as using the pack. Maya-Neko’s Steam reply independently identifies both games and links listing `106665`. I cross-checked the door vents, inset handles and open locker shelves at the capture timestamps against the showcase at 1:14, and cross-checked the tubular-framed student chair-desks at Ghost Watchers 11:34 and Phasmophobia 6:21. This supports shared models in the archived builds. Private manifests and the developers’ exact package versions were unavailable. [Unity listing](https://assetstore.unity.com/packages/3d/environments/urban/hq-abandoned-school-modular-106665) · [Steam asset-pack reply](https://steamcommunity.com/app/739630/discussions/0/3324240866708792826/#c3324240866710760187) · [Showcase locker frame](https://www.youtube.com/watch?v=aaN3MNb9ij0&t=74s) · [Ghost Watchers classroom](https://www.youtube.com/watch?v=iWEI-4B--o8&t=694s) · [Phasmophobia classroom](https://www.youtube.com/watch?v=h3vVqCNBk_c&t=381s) |
| Listing and publisher | The active Unity page names **HQ Abandoned School (Modular)** and **NOT_Lonely**. Its canonical URL ends in `106665`. [Unity Asset Store](https://assetstore.unity.com/packages/3d/environments/urban/hq-abandoned-school-modular-106665) |
| Creator | The marketplace’s **Visit site** link leads to NOT_Lonely’s site. Its school project links directly to the original showcase. The YouTube uploader is **Vitaly Okulov (NOT_Lonely)**. ArtStation corroborates the name in its indexed page, but direct access varied during this check. [Creator’s site](https://not-lonely.com/) · [School project](https://not-lonely.com/assets/hq-abandoned-school/) · [YouTube](https://www.youtube.com/watch?v=aaN3MNb9ij0) · [ArtStation](https://www.artstation.com/artwork/0w4zy) |
| Original showcase date | YouTube displays **January 9, 2018** and publishes `2018-01-09T22:28:59-08:00` as the watch-page date. The creator’s January 12 release announcement independently ties the showcase to the original package launch. [Original showcase](https://www.youtube.com/watch?v=aaN3MNb9ij0) · [Original Unity announcement](https://discussions.unity.com/t/released-hq-abandoned-school-modular/688229) |

## Search audit

The two-image path was checked using ordinary indexed links, signed-out Steam Discussions, and direct destination pages. DuckDuckGo HTML returned HTTP 202 with no ordinary results for the queries tested in this session. Google’s **Web** filter had previously returned an unusual-traffic challenge from this connection. The indexed ranks below describe the index used for this check. Rankings can vary by engine and date.

| Exact query | Observed result |
| --- | --- |
| `ghost hunting game school map` | The first indexed result was a Phasmophobia video featuring a school. The results also included Ghost Watchers’ locations page and other games with school levels, so visuals matter for confirmation. [Gameplay result](https://www.youtube.com/watch?v=J1y4SjcMI_8) |
| `Phasmophobia school map` | Indexed results included the game’s map index and **Brownstone High School**. The archived gameplay and EMF Reader page support the match. [Map](https://phasmophobia.wattle.wiki/wiki/Brownstone_High_School) · [Capture 02 footage](https://www.youtube.com/watch?v=h3vVqCNBk_c&t=450s) · [EMF Reader](https://phasmophobia.wattle.wiki/wiki/EMF_Reader) |
| `"Phasmophobia" "Brownstone High School" "asset pack"` | The first indexed result was **The game's source code was stolen?**. The same query in signed-out global Steam Discussions returned its matching reply second of two. The reply names Ghost Watchers and links the kit. [Steam Discussions](https://steamcommunity.com/discussions/) · [Matching reply](https://steamcommunity.com/app/739630/discussions/0/3324240866708792826/#c3324240866710760187) |
| `Ghost Watchers school map` | The City School page surfaced in the original check and corroborates the first capture. The mask and source video provide separate visual checks. [City School](https://ghostwatchers.wiki.gg/wiki/City_School) · [Ritual Mask](https://ghostwatchers.wiki.gg/wiki/Ritual_Mask) · [Capture 01 footage](https://www.youtube.com/watch?v=iWEI-4B--o8&t=109s) |
| `"Ghost Watchers" school assets` | The matching reply appeared first in signed-out Steam Discussions. This is a fallback for a solver who identifies the first capture early. [Matching reply](https://steamcommunity.com/app/739630/discussions/0/3324240866708792826/#c3324240866710760187) |

Broad searches for a white mask, a handheld meter, or a school map can surface other games. The route combines the school setting with the game’s equipment and archived footage. The matching Steam reply and both gameplay video titles were checked directly.

### Tracing the creator

- `"HQ Abandoned School" "NOT_Lonely" showcase` returned the original 2018 Unity video alongside later videos. A direct route works from **Visit site** on listing `106665` through the creator’s school project and its YouTube link. The public watch page identifies Vitaly Okulov and supplies the original publication timestamp. [Unity listing](https://assetstore.unity.com/packages/3d/environments/urban/hq-abandoned-school-modular-106665) · [Creator’s project](https://not-lonely.com/assets/hq-abandoned-school/) · [Original showcase](https://www.youtube.com/watch?v=aaN3MNb9ij0)

Hint 1 identifies the meter in the second capture. Hint 2 directs players to discussions about the school assets. Keep the hints separate from the challenge text. Footage credit links disclose both game titles. Competitive credit placement still needs to respect the attribution and redistribution notes above.
