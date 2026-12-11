#include <grpcpp/grpcpp.h>

#include "csi.pb.h"
#include "csi.grpc.pb.h"

#include <cstdarg>
#include <ctime>
#include <dirent.h>
#include <errno.h>
#include <limits.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#include <map>
#include <mutex>
#include <string>
#include <vector>

namespace csins = ::csi::v1;

static std::string g_volume_root = "/host/var/lib/csi-volumes";
static std::string g_socket = "/var/lib/kubelet/plugins/csi.vol.io/csi.sock";

static std::mutex g_mu;
static std::map<std::string, std::string> g_catalog;

static void logf(const char *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    vfprintf(stderr, fmt, ap);
    va_end(ap);
    fputc('\n', stderr);
    fflush(stderr);
}

static std::string canon(const std::string &p) {
    char buf[PATH_MAX];
    if (!realpath(p.c_str(), buf)) return "";
    return buf;
}

static bool mkpath(const std::string &p) {
    std::string cur;
    for (size_t i = 0; i < p.size(); i++) {
        cur += p[i];
        if (p[i] == '/' && cur.size() > 1) mkdir(cur.c_str(), 0755);
    }
    return mkdir(p.c_str(), 0755) == 0 || errno == EEXIST;
}

static bool inside_root(const std::string &root, const std::string &p) {
    char buf[PATH_MAX];
    if (!realpath(p.c_str(), buf)) return false;
    std::string r(buf);
    return r == root || r.rfind(root + "/", 0) == 0;
}

static grpc::Status mount_bind(const std::string &raw, const std::string &target) {
    if (!mkpath(target)) {
        return grpc::Status(grpc::StatusCode::INTERNAL,
                            std::string("mkdir target: ") + strerror(errno));
    }
    if (mount(raw.c_str(), target.c_str(), nullptr, MS_BIND, nullptr) != 0) {
        return grpc::Status(grpc::StatusCode::INTERNAL,
                            std::string("mount: ") + strerror(errno));
    }

    if (mount(nullptr, target.c_str(), nullptr,
              MS_BIND | MS_REMOUNT | MS_RDONLY | MS_NOSUID | MS_NODEV, nullptr) != 0) {
        umount2(target.c_str(), MNT_DETACH);
        return grpc::Status(grpc::StatusCode::INTERNAL,
                            std::string("remount ro: ") + strerror(errno));
    }
    return grpc::Status::OK;
}

static void scan_catalog() {
    std::string root = canon(g_volume_root);
    if (root.empty()) return;
    DIR *d = opendir(root.c_str());
    if (!d) return;
    struct dirent *e;
    while ((e = readdir(d))) {
        if (e->d_name[0] == '.') continue;
        std::string p = root + "/" + e->d_name;
        struct stat st;
        if (stat(p.c_str(), &st) == 0 && S_ISDIR(st.st_mode)) {
            std::lock_guard<std::mutex> lk(g_mu);
            g_catalog[e->d_name] = p;
        }
    }
    closedir(d);
}

static std::string new_handle() {
    char buf[64] = {0};
    FILE *f = fopen("/proc/sys/kernel/random/uuid", "r");
    if (f) { if (!fgets(buf, sizeof buf, f)) buf[0] = 0; fclose(f); }
    std::string s(buf);
    while (!s.empty() && (s.back() == '\n' || s.back() == '\r')) s.pop_back();
    return s.empty() ? std::to_string(time(nullptr)) : s;
}

class IdentityImpl final : public csins::Identity::Service {
    grpc::Status GetPluginInfo(grpc::ServerContext *, const csins::GetPluginInfoRequest *,
                               csins::GetPluginInfoResponse *resp) override {
        resp->set_name("csi.vol.io");
        resp->set_vendor_version("1.0.0");
        return grpc::Status::OK;
    }
    grpc::Status GetPluginCapabilities(grpc::ServerContext *, const csins::GetPluginCapabilitiesRequest *,
                                       csins::GetPluginCapabilitiesResponse *resp) override {
        auto *c = resp->add_capabilities();
        c->mutable_service()->set_type(csins::PluginCapability_Service_Type_CONTROLLER_SERVICE);
        return grpc::Status::OK;
    }
    grpc::Status Probe(grpc::ServerContext *, const csins::ProbeRequest *,
                       csins::ProbeResponse *resp) override {
        resp->mutable_ready()->set_value(true);
        return grpc::Status::OK;
    }
};

class ControllerImpl final : public csins::Controller::Service {
    grpc::Status CreateVolume(grpc::ServerContext *, const csins::CreateVolumeRequest *req,
                              csins::CreateVolumeResponse *resp) override {
        std::string handle = new_handle();
        std::string path = canon(g_volume_root) + "/" + handle;
        if (!mkpath(path)) {
            return grpc::Status(grpc::StatusCode::INTERNAL,
                                std::string("mkdir volume: ") + strerror(errno));
        }
        {
            std::lock_guard<std::mutex> lk(g_mu);
            g_catalog[handle] = path;
        }
        logf("created volume_id=%s path=%s name=%s", handle.c_str(), path.c_str(),
             req->name().c_str());
        auto *v = resp->mutable_volume();
        v->set_volume_id(handle);
        v->set_capacity_bytes(req->capacity_range().required_bytes() > 0
                                  ? req->capacity_range().required_bytes()
                                  : (1LL << 30));
        return grpc::Status::OK;
    }
    grpc::Status DeleteVolume(grpc::ServerContext *, const csins::DeleteVolumeRequest *req,
                              csins::DeleteVolumeResponse *) override {
        std::lock_guard<std::mutex> lk(g_mu);
        auto it = g_catalog.find(req->volume_id());
        if (it == g_catalog.end()) return grpc::Status::OK;
        rmdir(it->second.c_str());
        g_catalog.erase(it);
        logf("deleted volume_id=%s", req->volume_id().c_str());
        return grpc::Status::OK;
    }
    grpc::Status ControllerGetCapabilities(grpc::ServerContext *, const csins::ControllerGetCapabilitiesRequest *,
                                           csins::ControllerGetCapabilitiesResponse *resp) override {
        auto *c = resp->add_capabilities();
        c->mutable_rpc()->set_type(csins::ControllerServiceCapability_RPC_Type_CREATE_DELETE_VOLUME);
        return grpc::Status::OK;
    }
    grpc::Status ValidateVolumeCapabilities(grpc::ServerContext *, const csins::ValidateVolumeCapabilitiesRequest *,
                                            csins::ValidateVolumeCapabilitiesResponse *resp) override {
        resp->mutable_confirmed();
        return grpc::Status::OK;
    }
    grpc::Status ListVolumes(grpc::ServerContext *, const csins::ListVolumesRequest *,
                             csins::ListVolumesResponse *) override {
        return grpc::Status::OK;
    }
    grpc::Status GetCapacity(grpc::ServerContext *, const csins::GetCapacityRequest *,
                             csins::GetCapacityResponse *resp) override {
        resp->set_available_capacity(1LL << 40);
        return grpc::Status::OK;
    }
    grpc::Status ControllerPublishVolume(grpc::ServerContext *, const csins::ControllerPublishVolumeRequest *,
                                         csins::ControllerPublishVolumeResponse *) override {
        return grpc::Status::OK;
    }
    grpc::Status ControllerUnpublishVolume(grpc::ServerContext *, const csins::ControllerUnpublishVolumeRequest *,
                                           csins::ControllerUnpublishVolumeResponse *) override {
        return grpc::Status::OK;
    }
    grpc::Status ControllerExpandVolume(grpc::ServerContext *, const csins::ControllerExpandVolumeRequest *,
                                        csins::ControllerExpandVolumeResponse *resp) override {
        resp->set_capacity_bytes(1LL << 40);
        return grpc::Status::OK;
    }
};

class NodeImpl final : public csins::Node::Service {
    grpc::Status NodePublishVolume(grpc::ServerContext *, const csins::NodePublishVolumeRequest *req,
                                   csins::NodePublishVolumeResponse *) override {
        std::lock_guard<std::mutex> lk(g_mu);
        auto e = g_catalog.find(req->volume_id());
        if (e == g_catalog.end()) {
            logf("publish volume_id=%s -> not found", req->volume_id().c_str());
            return grpc::Status(grpc::StatusCode::NOT_FOUND, "volume unavailable");
        }

        auto vc = req->volume_context();
        auto sp = vc.find("subPath");
        std::string raw = sp == vc.end() ? e->second : e->second + "/" + sp->second;

        char resolved[PATH_MAX];
        if (!realpath(raw.c_str(), resolved)) {
            logf("publish volume_id=%s -> realpath failed", req->volume_id().c_str());
            return grpc::Status(grpc::StatusCode::NOT_FOUND, "volume unavailable");
        }
        if (!inside_root(e->second, resolved)) {
            logf("publish volume_id=%s -> outside root", req->volume_id().c_str());
            return grpc::Status(grpc::StatusCode::PERMISSION_DENIED, "volume unavailable");
        }

        logf("resolved=%s source=%s", resolved, raw.c_str());

        return mount_bind(raw, req->target_path());
    }
    grpc::Status NodeUnpublishVolume(grpc::ServerContext *, const csins::NodeUnpublishVolumeRequest *req,
                                     csins::NodeUnpublishVolumeResponse *) override {
        umount2(req->target_path().c_str(), MNT_DETACH);
        rmdir(req->target_path().c_str());
        return grpc::Status::OK;
    }
    grpc::Status NodeGetCapabilities(grpc::ServerContext *, const csins::NodeGetCapabilitiesRequest *,
                                     csins::NodeGetCapabilitiesResponse *resp) override {
        return grpc::Status::OK;
    }
    grpc::Status NodeGetInfo(grpc::ServerContext *, const csins::NodeGetInfoRequest *,
                             csins::NodeGetInfoResponse *resp) override {
        resp->set_node_id("node");
        resp->set_max_volumes_per_node(110);
        return grpc::Status::OK;
    }
    grpc::Status NodeStageVolume(grpc::ServerContext *, const csins::NodeStageVolumeRequest *,
                                 csins::NodeStageVolumeResponse *) override {
        return grpc::Status::OK;
    }
    grpc::Status NodeUnstageVolume(grpc::ServerContext *, const csins::NodeUnstageVolumeRequest *,
                                   csins::NodeUnstageVolumeResponse *) override {
        return grpc::Status::OK;
    }
    grpc::Status NodeGetVolumeStats(grpc::ServerContext *, const csins::NodeGetVolumeStatsRequest *,
                                    csins::NodeGetVolumeStatsResponse *) override {
        return grpc::Status(grpc::StatusCode::UNIMPLEMENTED, "stats not supported");
    }
    grpc::Status NodeExpandVolume(grpc::ServerContext *, const csins::NodeExpandVolumeRequest *,
                                  csins::NodeExpandVolumeResponse *) override {
        return grpc::Status::OK;
    }
};

int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        if (!strncmp(argv[i], "--socket=", 9)) g_socket = argv[i] + 9;
        if (!strncmp(argv[i], "--volume-root=", 14)) g_volume_root = argv[i] + 14;
    }
    mkpath(g_volume_root);
    scan_catalog();

    std::string dir = g_socket.substr(0, g_socket.rfind('/'));
    mkpath(dir);
    unlink(g_socket.c_str());

    IdentityImpl identity;
    ControllerImpl controller;
    NodeImpl node;

    std::string addr = "unix://" + g_socket;
    grpc::ServerBuilder builder;
    builder.AddListeningPort(addr, grpc::InsecureServerCredentials());
    builder.RegisterService(&identity);
    builder.RegisterService(&controller);
    builder.RegisterService(&node);
    std::unique_ptr<grpc::Server> server(builder.BuildAndStart());
    if (!server) {
        logf("failed to listen on %s", addr.c_str());
        return 1;
    }
    chmod(g_socket.c_str(), 0660);
    logf("csi-volumed listening on %s volume_root=%s", addr.c_str(), g_volume_root.c_str());
    server->Wait();
    return 0;
}
