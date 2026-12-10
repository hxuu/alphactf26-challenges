# Parallel Worlds (Familiar Strangers) — solution

**Estimated difficulty** Medium. **Estimated time** 15–30 minutes. The [search audit](sources.md#search-audit) records the observed results. A timed blind playtest is pending.

## 1. Identify the game and school in capture 02

The description says both players are ghost hunters. The vented metal lockers, classroom doors, and long corridor suggest a school. I search `ghost hunting game school map`. The first indexed result showed ghost hunting in a school and named **Phasmophobia**. I search `Phasmophobia school map` and find **Brownstone High School**. Older gameplay shows the tiled floor, locker banks, and the same handheld meter with a row of indicator lights. The equipment wiki calls it an **EMF Reader**. The meter and corridor together support the identification. [Indexed gameplay result](https://www.youtube.com/watch?v=J1y4SjcMI_8) · [Brownstone High School](https://phasmophobia.wattle.wiki/wiki/Brownstone_High_School) · [EMF Reader](https://phasmophobia.wattle.wiki/wiki/EMF_Reader) · [Capture 02 footage at 7:30](https://www.youtube.com/watch?v=h3vVqCNBk_c&t=450s)

## 2. Follow the shared school assets to the other game

The two screenshots share vented locker doors, recessed handles, and open compartments. With the game and school now known, I search `"Phasmophobia" "Brownstone High School" "asset pack"`. The first indexed result was **The game's source code was stolen?** in Phasmophobia’s Steam forum. The same query in Steam Community’s main **Discussions** search found Maya-Neko’s reply in that thread. The reply names **Ghost Watchers** and **HQ Abandoned School (Modular)** and links the original marketplace listing. [Steam Community Discussions](https://steamcommunity.com/discussions/) · [Asset-pack reply](https://steamcommunity.com/app/739630/discussions/0/3324240866708792826/#c3324240866710760187)

## 3. Confirm the game and school in capture 01

I search `Ghost Watchers school map` and find **City School**. The wiki’s **Ritual Mask** entry identifies the cracked white object held in the first screenshot. Older Ghost Watchers gameplay shows the same corridor arrangement and locker banks, and the source frame at 1:49 confirms the held mask and the scene. [City School](https://ghostwatchers.wiki.gg/wiki/City_School) · [Ritual Mask](https://ghostwatchers.wiki.gg/wiki/Ritual_Mask) · [City School walkthrough](https://www.youtube.com/watch?v=T2jWSy4pYog&t=81s) · [Capture 01 footage at 1:49](https://www.youtube.com/watch?v=iWEI-4B--o8&t=109s)

## 4. Verify the package, listing ID, and publisher

The Steam link opens **HQ Abandoned School (Modular)** on the Unity Asset Store. The listing URL ends in **106665**, and the publisher is **NOT_Lonely**. The listing description names Phasmophobia as a game that used the pack. [Unity listing](https://assetstore.unity.com/packages/3d/environments/urban/hq-abandoned-school-modular-106665)

## 5. Determine the showcase date

On the listing I follow **Visit site**, open the **HQ Abandoned School (modular)** project, and follow its **YouTube** link. `"HQ Abandoned School" "NOT_Lonely" showcase` also surfaced the original video alongside later versions. The linked video is **HQ Abandoned School (Modular) | Unity**, uploaded by **Vitaly Okulov (NOT_Lonely)**. Expanding its watch-page description gives **January 9, 2018**. The page timestamp is `2018-01-09T22:28:59-08:00`, which crosses midnight in UTC. The flag takes the date shown on the showcase page. [Creator’s project](https://not-lonely.com/assets/hq-abandoned-school/) · [Original showcase](https://www.youtube.com/watch?v=aaN3MNb9ij0) · [Original Unity release thread](https://discussions.unity.com/t/released-hq-abandoned-school-modular/688229)

At 1:14 of the showcase I compare the vented locker doors, open metal shells, and shelf arrangement with both captures. The chair-desk units give me another check. They have narrow tubular legs, rounded backs, wooden writing surfaces, and baskets under the seats. I can compare Ghost Watchers at 11:34 and Phasmophobia at 6:21 with the showcase’s classroom pass around 1:17 and desk close-ups around 2:04–2:14. [Locker showcase](https://www.youtube.com/watch?v=aaN3MNb9ij0&t=74s) · [Ghost Watchers classroom](https://www.youtube.com/watch?v=iWEI-4B--o8&t=694s) · [Phasmophobia classroom](https://www.youtube.com/watch?v=h3vVqCNBk_c&t=381s)

## 6. Build the flag

Use the games in capture order, the number at the end of the listing URL, the normalized store handle, and the watch-page date in `YYYYMMDD` form.

The assembled value should match the private `../flag.txt` file.

## Shortcuts and dead ends

- Broad mask searches return several other games. Starting with the school in the second capture gives a useful lead. Hint 1 names the meter if players need a starting point.
- A solver who identifies Ghost Watchers first can search `"Ghost Watchers" school assets` in Steam Community’s main **Discussions** search and reach the same reply. The global search covers both game hubs. See the [search audit](sources.md#search-audit).
- The Steam thread and Ghost Watchers’ top-rated reviews can reveal several fields at once. Verify their claims against the two maps and the original kit. The thread title is a player’s allegation. The reusable evidence is the package link and matching models. [Top-rated reviews](https://steamcommunity.com/app/1850740/reviews/?browsefilter=toprated)
- The January 12 release post, later HDRP and UE4 videos, and the store’s latest release date are easy to mistake for the original showcase date. [HDRP showcase](https://www.youtube.com/watch?v=ZbNX1fFO17g) · [UE4 showcase](https://www.youtube.com/watch?v=oAhBWievqvk)
- Footage credits reveal both game titles. An image search might also identify one of the maps or the package. Image search was outside this check.
