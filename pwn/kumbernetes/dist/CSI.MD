# csi-volumed

A CSI (Container Storage Interface) driver for shared datasets with
subdirectory mounts. Volumes are plain directories on the node; pods can
mount the whole volume or a single subdirectory of it via a PersistentVolume
attribute.

- Driver name: `csi.vol.io`
- StorageClass provisioner: `csi.vol.io` (see `vol-zero`)
- Lifecycle: `Persistent` (no stage/unstage), `attachRequired: false`
- Language/runtime: C++17, gRPC, single binary, no external state (the node's
  filesystem is the database)

## Concepts

| Object | What it is |
|---|---|
| Volume | A directory on the node: `/var/lib/csi-volumes/<volume-id>` |
| PV | The Kubernetes object that points at a volume (`spec.csi.volumeHandle`) |
| PVC | A user's request for storage; bound to a PV |
| subPath | Optional PV attribute (`spec.csi.volumeAttributes.subPath`) selecting a subdirectory of the volume to mount |

### Volume layout

```
node
└── /var/lib/csi-volumes/
    └── <volume-id>/          # one directory per volume
        ├── dataset-a/
        └── dataset-b/
```

The driver pod sees the node root at `/host` (read-only), so internally
volumes live at `/host/var/lib/csi-volumes/<volume-id>`. All mounts are
performed from there.

## Features

### Dynamic provisioning

PVCs using the `vol-zero` StorageClass (`volumeBindingMode: Immediate`) are
provisioned automatically: the provisioner sidecar calls `CreateVolume`, the
driver creates `/var/lib/csi-volumes/<uuid>` and returns the id as the volume
handle. `DeleteVolume` removes the directory when the PVC is deleted.

### Subdirectory mounts (subPath)

Set `volumeAttributes.subPath` on a static PV to mount a subdirectory:

```yaml
apiVersion: v1
kind: PersistentVolume
metadata: {name: shared-view}
spec:
  capacity: {storage: 1Gi}
  accessModes: [ReadWriteOnce]
  storageClassName: vol-zero
  csi:
    driver: csi.vol.io
    volumeHandle: <volume-id>
    volumeAttributes:
      subPath: dataset-a
```

A pod mounting the bound PVC sees the contents of `<volume>/dataset-a` at its
mount point. This lets many pods share one dataset while each sees only its
own slice.

## Usage

All examples assume namespace `shop-example`. Fields can be explored with
`kubectl explain pvc.spec`, `kubectl explain pv.spec.csi`, etc.

### 1. Dynamic volume (PVC -> PV provisioned automatically)

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: data, namespace: shop-example}
spec:
  storageClassName: vol-zero
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
```

```yaml
apiVersion: v1
kind: Pod
metadata: {name: app, namespace: shop-example}
spec:
  containers:
    - name: c
      image: busybox:1.36
      command: ["sleep", "3600"]
      volumeMounts: [{name: d, mountPath: /data}]   # inside the container
  volumes:                                          # at pod level
    - name: d
      persistentVolumeClaim: {claimName: data}
```

The volume id (handle) appears in the driver log line
`created volume_id=<uuid> ... name=pvc-<uuid>`; the PV name is
`pvc-<pvc-uid>`.

### 2. Static PV with subPath (mount only a subdirectory)

```yaml
apiVersion: v1
kind: PersistentVolume
metadata: {name: data-view}
spec:
  capacity: {storage: 1Gi}
  accessModes: [ReadWriteOnce]
  storageClassName: vol-zero
  csi:
    driver: csi.vol.io
    volumeHandle: <volume-id-from-log>
    volumeAttributes:
      subPath: dataset-a
```

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: data-view, namespace: shop-example}
spec:
  volumeName: data-view          # bind to the static PV above
  storageClassName: vol-zero
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
```

A pod mounting `data-view` sees `<volume>/dataset-a` at its mount point.

### 3. StorageClass and CSIDriver objects

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata: {name: vol-zero}
provisioner: csi.vol.io
volumeBindingMode: Immediate
```

```yaml
apiVersion: storage.k8s.io/v1
kind: CSIDriver
metadata: {name: csi.vol.io}
spec:
  attachRequired: false
  podInfoOnMount: false
  volumeLifecycleModes: [Persistent]
```

### Path validation

Every publish resolves the requested path with `realpath(3)` and verifies
the canonical path is the volume root or beneath it. Anything resolving
outside the volume — `..` traversal, symlinks pointing elsewhere — is rejected
at publish time with a generic `volume unavailable` error (the same error
returned for unknown volume handles, so the two cases are indistinguishable
to callers).

### Read-only enforcement

All published mounts are remounted `MS_RDONLY | MS_NOSUID | MS_NODEV`,
regardless of the PVC's access mode. The driver's own view of the node root
(`/host`) is mounted read-only.

### Logging

One line per publish on stderr (visible via `kubectl logs`):

```
resolved=/host/var/lib/csi-volumes/<id>/dataset-a source=/host/var/lib/csi-volumes/<id>/dataset-a
```

plus `created volume_id=... path=... name=...` / `deleted volume_id=...` on
the controller side, and a startup line
`csi-volumed listening on unix://... volume_root=...`.

## Architecture

```
kubelet ──gRPC──> /var/lib/kubelet/plugins/csi.vol.io/csi.sock
                     │
                     ▼
              csi-volumed (DaemonSet, privileged)
                ├── Identity service   (GetPluginInfo/Probe)
                ├── Controller service (CreateVolume/DeleteVolume)
                └── Node service       (NodePublishVolume/NodeUnpublishVolume)
                     │  volume root = /host/var/lib/csi-volumes
                     ▼
              node filesystem (/var/lib/csi-volumes/<id>)

csi-provisioner ──gRPC──> same socket (watches PVCs, calls CreateVolume)
node-driver-registrar ──> kubelet registration (plugins_registry)
```

The driver keeps an in-memory catalog of `volume-id -> path`, rebuilt by
scanning the volume root at startup. The socket is created mode `0660`
root-only; only kubelet (root) and the provisioner sidecar can reach it.

Publish flow (`NodePublishVolume`):

```
volume_id ──► catalog lookup ──► join(volume_path, subPath)
                                          │
                              realpath() ─┴─► canonical path
                                          │
                              prefix check vs volume root ──fail──► "volume unavailable"
                                          │ pass
                              log resolved= source=
                                          │
                              bind mount at target_path (kubelet pod dir), remounted ro
```

## Configuration

```
csi-volumed [--socket=/var/lib/kubelet/plugins/csi.vol.io/csi.sock]
            [--volume-root=/host/var/lib/csi-volumes]
```

| Flag | Default | Meaning |
|---|---|---|
| `--socket` | `/var/lib/kubelet/plugins/csi.vol.io/csi.sock` | gRPC listen socket (unix) |
| `--volume-root` | `/host/var/lib/csi-volumes` | where volumes are created |

## Deployment

See `deploy/`: namespace `storage` (PSA `privileged`), the `csi-volumed`
DaemonSet (mounts `/var/lib/kubelet` bidirectionally and `/` at `/host`
read-only, plus `/var/lib/csi-volumes` writable), the `csi-provisioner`
Deployment, the `node-driver-registrar` sidecar, the `CSIDriver` object, the
`vol-zero` StorageClass, and RBAC. PVs are restricted to `spec.csi.driver:
csi.vol.io` by a ValidatingAdmissionPolicy.

## Build

```
docker build -t csi-volumed:v1 driver/
```

The binary is built unoptimized with debug info and symbols intact to keep it
easy to audit and reverse.
