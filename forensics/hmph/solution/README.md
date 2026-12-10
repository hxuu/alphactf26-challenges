# Phantom Binary — solution

**Flag:** `Alphactf{Hehe_d1d_Y0u_r3AllY_tH1nK_W3_wiLL_g1v3_u_A_F1L3}` (server-side only)

0. Parse `Amcache.hve` (AmcacheParser / python-registry). Target: `c:\users\graychi\downloads\svc_telemetry.exe`,
   `FileId = 0000` + SHA-1 → **`1f5c8e81e5789d10b798fa5ad90a2baf95b610f9`** (one of 263 entries).
1. Search that hash on **any.run** (public) → task for `svc_telemetry.exe` → "Get sample" to download.
2. `pyinstxtractor` + `pycdc` (Python 3.9 build). Recovers: C2 `http://5.182.33.151:1337`,
   `CAMPAIGN=RZ-2026-11`, `SHARED_KEY=n0t_s0_s3cr3t_sh4r3d_k3y`,
   `sign = HMAC_SHA256(KEY, "CAMPAIGN:action:agent")`, endpoint `POST /gate`.
   (The `.pyc` is also readable with `strings` once extracted — accepted alt path.)
3. Sample only sends `action=checkin` (→ idle, no flag). Flag is behind `action=provision`:
   compute the HMAC for `provision` and POST it → `{"payload": FLAG}`.

**Infra:** flag server = systemd `flagsrv` on vps1 (5.182.33.151:1337), flag in `/etc/flagsrv.env`.
Change flag without rebuild: edit env + `systemctl restart flagsrv`.
**Prereq:** author must submit `svc_telemetry.exe` to any.run (public, Windows 10 64-bit).
