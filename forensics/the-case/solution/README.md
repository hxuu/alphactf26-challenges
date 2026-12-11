# The Case — solution

**Flag:** `Alphactf{Gr8_J0b_YoU_S0lV3d_The_C4s3_<:)}` (delivered by the quiz server on 15/15)

Players triage the 365-log EVTX set with Hayabusa (Sigma timeline), reconstruct the incident, then
`nc 5.182.33.151 7777` and answer 15 questions. Incident summary (host DESKTOP-9H6ND5Q, ~08:18 UTC):
entry log-clears → 33× 4625 password spray of `graychi` (recovers `bawhoosh`) → encoded PowerShell C2
`185.220.101.47:8080` → recon → rogue admin `svc_backup`/`NoGameNoLife123##` (New-LocalUser) →
task `SystemUpdateTask` → service `WinDefendUpd` → run-key `OneDriveSync` → `backup.tar` → exit clears
(misses `Microsoft-Windows-PowerShell/Operational`, where the 4104 evidence survives).

**Infra:** quiz server = systemd `quizsrv` on vps1 (`nc 5.182.33.151 7777`), `/opt/quizsrv/`.
Audit log `/opt/quizsrv/quiz_audit.log` (JSONL: IP, team, every answer, flag issuance).
Anti-bruteforce: 10 wrong on one question or 15 wrong/60s → IP blocked 3 minutes.
