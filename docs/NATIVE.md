# Advanced native Konata patterns (review required)

These are fragments, not complete challenge configs. They follow the official Konata documentation, and are not exercised by the simple author compiler. Do not name this file kona.yaml.

## Export a built handout

```yaml
deployment:
  images:
    - path: challenge
      name: pwn-example
      tag: latest
      registryName: challenges
      platform: linux/amd64
      target: challenge
      exports:
        - stage: out
          src: /out
          dst: ./dist
```

Review the Dockerfile output stage and resulting attachment paths. Keep generated public handouts separate from private flags and solve scripts. Validate exports and attachment order on a harmless test before production.

## Multiple accepted flags

```yaml
flags:
  rctf:
    - 'Alphactf{one}'
    - file: flag.txt
```

## Case-insensitive validation

```yaml
flags:
  rctf:
    - provider: flags/regex
      config:
        pattern: '^Alphactf\{example\}$'
        flags: i
```

Review provider configuration against the installed rCTF revision. Never allow an overly broad pattern.

## Temporarily skip deployment

```yaml
discovery:
  skip: true
```

The detector can still select this directory by filename. Konata skips the sync, even if the deployment job summary says `Deployed`. This setting applies to new syncs. Removing a live challenge or restricting its network access requires a separate maintainer action.

## Native multi-pod and multi-endpoint instances

From the repository root, run `python tools/challenge.py check CATEGORY/SLUG --konata` on the native challenge directory. This checks the YAML against the pinned Konata schema. Runtime template expansion, referenced files, and deployment behavior still require review.

See the official Konata instancer section and SEKAI's `web/EnD/kona.yaml`. A native `instancerConfig` describes pods, ports and exposed endpoints; rCTF creates instance resources. For shared services use standard Kubernetes manifests (Deployment, Service and Traefik route) rather than SEKAI's custom Challenge kind. Review any network, writable storage, resource, and privilege exceptions explicitly.

## Select exposure independently of workload

For an instance, a native endpoint is declared under `instancerConfig.expose`:

```yaml
expose:
  - kind: https # normal HTTP routing; use tcp-ssl when HTTP bytes must be preserved
    hostPrefix: example
    containerName: frontend # pod name, not a sidecar container name
    containerPort: 8080
    title: Frontend
```

The named pod must declare the matching service port under `config.pods[].ports`. Add more pod entries for separate network namespaces, and expose only those endpoints needed by players. Use distinct host prefixes for each public endpoint. The operator creates internal services and host aliases from pod names; its implementation at AlphaCTF's pinned revision overwrites PodSpec hostAliases, so do not assume Docker Compose network aliases or cluster DNS work unchanged. Keep egress disabled by default. Same-pod containers share localhost and can share emptyDir volumes; different pods do not share emptyDir. Inspect startup, internal service resolution, state isolation, cleanup and resource consumption with two test teams. For specialized deployments, generate a standard scaffold first, then remove the generated header and challenge.yaml before maintaining kona.yaml by hand; never keep two sources of truth. Review native config with infra before merging.

Reference: https://rctf.osec.io/integrations/instancer ; https://doc.traefik.io/traefik/reference/routing-configuration/kubernetes/crd/tcp/ingressroutetcp/
