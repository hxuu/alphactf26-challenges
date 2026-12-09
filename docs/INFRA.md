# AlphaCTF maintainer guide — Author Kit v3

## Repository setup

The V3 toolkit is installed in this repository. When updating it from an archive, stage the archive outside the repo and compare the files before copying them. Templates have `challenge.yaml`. The repository check rejects deployable Konata filenames under `templates/`.

Requires Python 3.12+, PyYAML 6.0.3. The schema validation option also needs Konata 0.0.33. The `local` command needs Docker Compose v2. The existing CI pipeline stays GitHub-hosted; no environment, new secrets, new VM, custom operator or cloud authentication needed.

## Central settings

`tools/infra.yaml` is maintainer-owned and contains the known routing and registry aliases, resource profiles and UDP allocations. It expects root Konata config to have `registries.challenges` pointing to `ghcr.io/hxuu`, `clusters.main.useDefault: true`, `rctf` token configured, and the existing `challenge_id_format: path`. Keep root settings as already working. `instancer: null` uses the configured rCTF default instancer. If an explicit name is required, set it centrally after checking platform config. Existing namespace is `shared-challenges`; entrypoints `websecure` and `tcp`; public ports 9092 / 9305. The official operator manages dynamic endpoints and the existing platform patch adjusts their external ports. The toolkit does not change that patch.

Profiles are per-container budgets, not measured capacity. Small 25m/32Mi requests and 250m/128Mi limits; standard 50m/64Mi and 500m/256Mi; large 100m/128Mi and 1 CPU/512Mi. Multi-container adds the small backend profile. Review aggregate CPU/RAM under concurrent instancing. Explicit resources are capped at large limits, replicas ≤3, timeout 1–120 min. Native exceptions require review. The toolkit intentionally does not authorize arbitrary egress, namespaces, privileged security contexts, host ports, arbitrary Service types, or author-chosen external UDP ports.

## CI integration

The [author check](../.github/workflows/author-check.yml) runs on pull requests and gates `detect` when called by the main-branch deployment workflow. Its checkout omits persisted credentials and the job receives no deployment secrets. Run the same checks locally:

```bash
python -m pip install -r tools/requirements.txt konata==0.0.33
python -m unittest discover -s tools/tests -v
python tools/challenge.py check --konata
```

`--konata` checks generated files against the installed model offline. The repository-wide check catches stale generated configuration and checks that the toolkit's shared routing values and aliases agree with root `kona.yaml`. Native configurations require independent infrastructure review.

Keep the repository private and protect `main` with required PR review, code owner review, and the author check. `CODEOWNERS` requests review. Enforcement depends on GitHub branch settings. A direct push to `main` can run deployment when branch protection is absent.

Restrict write access to trusted maintainers because writers can access repository Actions secrets. Grant authors read access and accept Git patches privately. Review patch contents and paths before pushing a review branch, where Actions may start immediately. When GitHub branch protection is unavailable on the repository's plan, arrange maintainer review before merging. [GitHub Actions secure use reference](https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information)

The [SEKAI detector](https://github.com/project-sekai-ctf/konata-deploy-action/blob/main/detect/action.yml) selects challenge directories by their changed files and the presence of a Konata config in the new tree. Root Konata changes and changes to the active deployment workflow trigger full discovery. Plan the kit's first merge as a resync of existing challenges because it adds a gate to `sync.yaml`. Changes to the generator or `tools/infra.yaml` do not independently select challenges. Regenerate all managed configs after such edits, commit the changed output, and verify the expected challenge paths in the deployment matrix. A rename can deploy a new challenge ID and leave the old one active. A removal does not retire the previously deployed challenge. Arrange explicit maintainer cleanup when needed.

## Verify a harmless generated challenge first

```bash
python -m pip install -r tools/requirements.txt konata==0.0.33
python -m unittest discover -s tools/tests -v
python tools/challenge.py new shared-web web/kit-smoke
# Change the placeholder flag in challenge.yaml to Alphactf{kit_smoke_only}
python tools/challenge.py local web/kit-smoke
# Stop with Ctrl+C after local testing
python tools/challenge.py render web/kit-smoke --konata
python tools/challenge.py check --konata
```

Use an approved test deployment to verify the workflow and the public endpoint. Check rCTF metadata, the Deployment, Service, and IngressRoute. Use test flags and keep local fixtures out of production commits. Review migration of any existing native challenge for stable IDs, integration names, image and route names, and cleanup of retired resources.

## UDP allocation

On OpenScaler reserve a UDP forwarding rule to the Challenge VM; select an unused internal port and record the provider-assigned external port. Inspect existing LoadBalancer Services/host bindings, including the old UDP smoke test. Then add a mapping by full generated slug in `tools/infra.yaml`, e.g. `game-my-game: {internal: 27015, external: 12345}` (12345 is an example only). Update the author's `port` to match the actual internal port. The toolkit rejects duplicate allocated ports and unassigned UDP production configs. Local tests can use unallocated ports. It does not create the NAT rule. K3s ServiceLB must be able to bind it.

## Operational and security boundaries

- Shared deployments target the current shared namespace; existing namespace-wide network policy and restricted RBAC remain external prerequisites. Shared pods are intentionally denied egress by that baseline. Generated UDP adds a port-specific ingress exception; it does not guarantee source filtering. Verify policies with live tests. The deployment service account can change workloads and policies; trusted PR review is essential. Keep per-challenge namespaces and administrator-controlled network policies on the production-hardening roadmap.
- Metadata hidden ≠ network hidden. No automated shared network release gate is implemented. Do not make real competition services reachable ahead of release. Static/instanced release scheduling is supported via native metadata, but verify behavior with staging. Shared release scheduling is rejected by the compact interface.
- Runtime FLAG exists in private Git and generated config. No real flag is included in local Compose environment, but author application source may contain data; do not bake real flags into images or handouts. Keep registry and logs private. The literal flag scan is not secret scanning. A file-backed flag does not eliminate the private generated runtime value for online challenges.
- Chrome worker is deployed on 10.0.47.4; actual Chrome job completed. Browser handler source is public when released, flags must not be hardcoded. Do not admit untrusted browser jobs before network isolation testing. Firefox and instanced bots are deferred. Blockchain VM remains separate. Raw TCP and per-team UDP deferred.
- Mutable image tags are used with Konata's image-change rollouts (same working design as current deployment). Base-image tags are starter choices, not immutable digests. Pin reviewed image digests/revisions for production as appropriate. The original V3 artifact was tested offline. The repository CI exercises the native schema using Konata 0.0.33. Offline unit tests cover generated YAML structure, local Compose plans, and guardrails, not runtime security.

## Native Konata escape hatch

Use a native `kona.yaml` (without `challenge.yaml`) for complex cases. The official docs support regex or custom flag providers, precompressed attachments, multi-stage build exports, multiple endpoints, multiple pods, and custom deployments. Use documented fields rather than extending the generator for every niche case. Example fragments: `docs/NATIVE.md`. Keep registry, cluster, existing platform token and port settings consistent. Require infra review before using this escape hatch.

## Future CRD design (not installed)

SEKAI's shared Challenge controller reconciles workloads, exposure, isolation and release timing; it is more than a YAML generator. Their GKE resource types and per-instance IP approach do not match OpenScaler. Keep rCTF's existing instancer for dynamic challenges. If implementing AlphaCTF SharedChallenge later, use a small controller to reconcile Deployment, Service, Traefik route, admin-owned NetworkPolicy, health status, and ownership-based cleanup. Pre-provision before release, gate network access until release, ensure policy exceptions are narrow, isolate namespaces, handle restart/drift and deletion. Leave author format unchanged by adding a compiler backend. No CRD is necessary until runtime reconciliation is a real requirement.

Sources: https://rctf.osec.io/integrations/konata.md ; https://es3n1n.eu/posts/sekaictf-2026-infra-writeup/ ; https://github.com/project-sekai-ctf/sekaictf-2026 ; https://github.com/project-sekai-ctf/konata/blob/master/kona/schema/models.py

## v3 exposure option

Existing generated configurations are unchanged when the optional `exposure` field is omitted. Web templates accept `exposure: tcp-ssl`, using the already configured TCP entrypoint and external port 9305; no additional Kubernetes CRD or gateway is installed. Normal Web uses 9092. The instance operator emits tcp-ssl endpoints and the platform's existing port mapping remains necessary. Check a harmless HTTP echo application through the TCP entrypoint, including custom diagnostic Host and forwarded-header values, and verify HTTP/2 ALPN where required. The deployed Pwn test does not establish Web protocol compatibility by itself. Local tests do not emulate Traefik TLS. For shared-web-bot, review the handler URL when opting into TCP-SSL. No public raw TCP or TLS passthrough support is added.

Do not deploy the kit's template directories themselves. When updating an existing kit, review local modifications before copying; no automatic migration is performed. Before merging native configurations, independently validate schema and review all runtime privileges, resource limits, ports and handouts. CI generator checks only managed challenges. Never give unreviewed pull requests deployment credentials.

For an already deployed shared challenge, changing exposure creates a different Kubernetes route kind. Konata applying the new route does not guarantee removal of the old route; have infra explicitly remove the obsolete IngressRoute or IngressRouteTCP after validating the replacement. Do not assume an exposure change revokes the old public endpoint. For instanced challenges, stop/recreate existing test instances and check their new endpoints.
