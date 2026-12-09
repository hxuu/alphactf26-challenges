# AlgeriaGuessr — private operations notes

Illustrated operator and author guide: [`../../../docs/algeriaguessr/GUIDE.md`](../../../docs/algeriaguessr/GUIDE.md).
Copy-paste author invitation: [`../../../docs/algeriaguessr/AUTHOR-INVITE.md`](../../../docs/algeriaguessr/AUTHOR-INVITE.md).

AlgeriaGuessr is a live, synchronized OSINT game for the AlphaCTF venue. It is
not a one-shot puzzle: teams play scheduled sessions, and the static challenge
flag unlocks after a team settles its first session.

## Player flow

1. Open the HTTPS endpoint shown by rCTF.
2. Sign in with the team token issued by rCTF. The app exchanges it at
   `/api/v2/auth/verify` and reads the team profile from `/api/v2/users/me`.
3. One player is the pilot. A teammate can open a second tab, watch the live
   pin and year, and take over through **Hand Off**.
4. Pin the camera location and choose the year before the timer expires.
5. After the session settles, open the session summary. The challenge flag is
   shown in the **Challenge unlocked** card.

## Organizer flow

- `/contribute` is public: authors enter their contributor name and upload
  photos without a token. The typed name is the identity for the submission
  table. The admin must approve each image before it can be used.
- `/admin` uses the admin token. Build a session from READY images, publish it
  to the lobby, then start it from Session Builder or the Director.
- `/stage` uses the stage token and is read-only. It shows no truth before the
  reveal.
- **Storage is currently ephemeral.** The deployment uses `emptyDir` because
  the deployer cannot manage PVCs. A UI image rollout recreates the pod and
  can wipe the contributed photos, sessions and points. Do not load the final
  competition pool until persistent storage is enabled.

## Local test

```bash
cd solution
docker compose up --build
# open http://localhost:8080
```

Local tokens:

- Admin: `local-admin`
- Author: no token; open `/contribute` and enter a name
- Stage: `local-stage`
- Team quick login: the local-mode buttons on the login screen

The local compose uses the same app image and custom Postgres image as the
deployment. The map tiles and glyphs are fetched during the image build.

## Deployment shape

`kona.yaml` is a native shared-service configuration:

- one app Deployment and one PostgreSQL Deployment
- ephemeral `emptyDir` volumes for the database and contributed media
- one HTTPS IngressRoute at `algeriaguessr.challs.alphabit.club:9092`
- one NetworkPolicy that allows DNS, the database port, and outbound HTTPS for
  rCTF authentication

The app image contains the Go server, built SPA, Algeria PMTiles and glyphs.
The database credential, organizer tokens, signing secrets and flag are in the
private environment values generated into `kona.yaml`.

## Review items for infrastructure

- **Persistent storage (blocker).** The shared deployer service account cannot
  get or create PersistentVolumeClaims or StatefulSets, so this deployment uses
  `emptyDir` volumes. Any UI image rollout recreates the pod and can wipe the
  pool. The fastest fix is for infrastructure to pre-create two PVCs in
  `shared-challenges` (`algeriaguessr-db` and `algeriaguessr-media`); the
  Deployment can reference them without the deployer needing PVC permissions.
  Alternatively grant the deployer PVC/StatefulSet access.
- **Egress.** The shared namespace baseline denies egress. The included policy
  allows DNS, PostgreSQL, and outbound HTTPS so team token verification can
  reach rCTF. Narrow the HTTPS rule to the rCTF egress address at review time
  if the cluster provides a stable IP.
- **Release gating.** `hidden: true` hides metadata only. The service is public
  once the route is applied; arrange network-level release gating or merge at
  release time.
- **Image size.** The app image contains the 175 MB Algeria PMTiles extract.
  This is intentional so the game never depends on a runtime tile service.
- **Score push.** rCTF has no arbitrary score push endpoint in this deployment
  shape. The app keeps its own live leaderboard and treats the optional score
  sink as a no-op. The challenge flag is submitted normally in rCTF.
