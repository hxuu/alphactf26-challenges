#include "dispatch.hpp"
#include "event_ca.hpp"
#include "routes.h"
#include "terminal.h"
#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/classes/tls_options.hpp>
#include <godot_cpp/classes/x509_certificate.hpp>

using namespace godot;

namespace {
constexpr char event_host[] = "34.155.151.210";
constexpr char event_name[] = "dispatch.ghostline.internal";
constexpr char alphabet[] = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

bool decimal(const String &value, int digits) {
    if (value.is_empty() || value.length() > digits) return false;
    for (int i = 0; i < value.length(); ++i)
        if (value[i] < '0' || value[i] > '9') return false;
    return true;
}
}

void HarbourDispatch::_bind_methods() {
    ClassDB::bind_method(D_METHOD("begin"), &HarbourDispatch::begin);
    ClassDB::bind_method(D_METHOD("retry"), &HarbourDispatch::retry);
    ClassDB::bind_method(D_METHOD("flush", "force"), &HarbourDispatch::flush);
    ClassDB::bind_method(D_METHOD("enqueue", "inputs", "event"), &HarbourDispatch::enqueue);
    ClassDB::bind_method(D_METHOD("is_local"), &HarbourDispatch::is_local);
    ClassDB::bind_method(D_METHOD("has_failed"), &HarbourDispatch::has_failed);
    ClassDB::bind_method(D_METHOD("at_checkpoint"), &HarbourDispatch::at_checkpoint);
    ClassDB::bind_method(D_METHOD("busy"), &HarbourDispatch::busy);
    ClassDB::bind_method(D_METHOD("pending_count"), &HarbourDispatch::pending_count);
    ClassDB::bind_method(D_METHOD("crossing_count"), &HarbourDispatch::crossing_count);
    ClassDB::bind_method(D_METHOD("session_number"), &HarbourDispatch::session_number);
    ClassDB::bind_method(D_METHOD("acknowledged_ticks"), &HarbourDispatch::acknowledged_ticks);
    ADD_SIGNAL(MethodInfo("receipt", PropertyInfo(Variant::INT, "audit"), PropertyInfo(Variant::STRING, "flag")));
    ADD_SIGNAL(MethodInfo("problem", PropertyInfo(Variant::STRING, "message"), PropertyInfo(Variant::BOOL, "expired")));
    ADD_SIGNAL(MethodInfo("recovered"));
    ADD_SIGNAL(MethodInfo("ready_to_drive", PropertyInfo(Variant::INT, "session_seed")));
}

void HarbourDispatch::_ready() {
    address = String("https://") + event_host;
    OS *os = OS::get_singleton();
    String config = os->get_executable_path().get_base_dir().path_join("server-url.txt");
    if (FileAccess::file_exists(config))
        address = FileAccess::get_file_as_string(config).strip_edges();
    PackedStringArray args = os->get_cmdline_user_args();
    int option = args.find("--server");
    if (option >= 0 && option + 1 < args.size()) address = args[option + 1];
    address = address.trim_suffix("/");
    host = address.get_slice("/", 2).get_slice(":", 0).to_lower();
    backoff = memnew(Timer);
    backoff->set_one_shot(true);
    add_child(backoff);
    backoff->connect("timeout", callable_mp(this, &HarbourDispatch::resume_request));
}

void HarbourDispatch::begin() {
    if (http) {
        http->disconnect("request_completed", callable_mp(this, &HarbourDispatch::received));
        http->cancel_request();
        http->queue_free();
    }
    http = memnew(HTTPRequest);
    add_child(http);
    http->set_timeout(7.0);
    http->set_max_redirects(0);
    http->set_body_size_limit(2048);
    http->connect("request_completed", callable_mp(this, &HarbourDispatch::received));
    backoff->stop();
    token = pending = sent = "";
    active = interrupted = Request::idle;
    failed = retrying = false;
    tick = checkpoint = 0;
    crossings.clear();

    String authority = address.get_slice("/", 2);
    if (host.is_empty() || authority.contains("@") || address.contains("?") || address.contains("#") ||
        (!address.begins_with("https://") && !(address.begins_with("http://") && is_local()))) {
        fail("Use an HTTPS event address or a local practice server.", true);
        return;
    }
    if (host == event_host) {
        Ref<X509Certificate> ca;
        ca.instantiate();
        if (ca->load_from_string(event_ca_pem) != OK) {
            fail("Could not load the dispatch certificate.", true);
            return;
        }
        http->set_tls_options(TLSOptions::client(ca, event_name));
    }
    post(Request::session, "");
}

void HarbourDispatch::post(Request kind, const String &body) {
    const char *endpoint = kind == Request::drive ? "drive" : kind == Request::finish ? "finish" : "session";
    PackedStringArray headers;
    headers.push_back("Content-Type: text/plain");
    active = kind;
    if (http->request(address + "/v9/" + endpoint, headers, HTTPClient::METHOD_POST, body) != OK)
        fail("Could not connect to dispatch.", false);
}

void HarbourDispatch::fail(const String &message, bool expired) {
    interrupted = active;
    active = Request::idle;
    failed = true;
    emit_signal("problem", message, expired);
}

void HarbourDispatch::retry() {
    if (!failed) return;
    failed = false;
    retrying = true;
    resume_request();
}

void HarbourDispatch::resume_request() {
    if (interrupted == Request::session || token.is_empty()) begin();
    else if (interrupted == Request::finish) finish();
    else flush(true);
}

void HarbourDispatch::enqueue(int inputs, int event) {
    pending += String::chr("0123456789abcdef"[inputs & 15]);
    if (event >= CHECKPOINT_OK) checkpoint = event;
    flush(at_checkpoint());
}

void HarbourDispatch::flush(bool force) {
    if (busy() || failed || token.is_empty() || pending.is_empty() || !backoff->is_stopped()) return;
    if (!force && pending.length() < 4) return;
    if (sent.is_empty()) sent = pending.left(16);
    post(Request::drive, token + " " + String::num_int64(tick) + " " + sent);
}

void HarbourDispatch::record_crossing(Vector4i sample, bool correct) {
    crossings.push_back({sample, correct});
}

void HarbourDispatch::finish() {
    if (crossings.size() != TERMINAL_LEVELS) {
        fail("The run is missing a signal record. Start a new session.", true);
        return;
    }
    String body = token;
    for (const Crossing &crossing : crossings) {
        const Vector4i &s = crossing.sample;
        if (s.z < 0 || s.z >= 3600 || s.w < 0 || s.w >= 1024) {
            fail("A signal reading could not be verified. Start a new session.", true);
            return;
        }
        body += " " + String::num_int64(s.x) + "," + String::num_int64(s.y) + "," + String::num_int64(s.z)
                + (crossing.correct ? ",1," : ",0,") + String::chr(alphabet[s.w >> 5]) + String::chr(alphabet[s.w & 31]);
    }
    post(Request::finish, body);
}

void HarbourDispatch::received(int result, int status, const PackedStringArray &, const PackedByteArray &body) {
    if (result != HTTPRequest::RESULT_SUCCESS) {
        fail("Dispatch is unreachable. Check the connection and retry.", false);
        return;
    }
    Request kind = active;
    if (status == 429) {
        interrupted = kind;
        active = Request::idle;
        backoff->start(0.22);
        return;
    }
    if (status != 200) {
        if (kind == Request::finish && status == 422)
            fail("The crossing manifest differs from the recorded drive. Start a new session.", true);
        else if (status == 409 || status == 410)
            fail("Session expired. Start a new run.", true);
        else fail("Dispatch rejected the request (" + String::num_int64(status) + ").", false);
        return;
    }
    auto fields = body.get_string_from_ascii().split(" ", false);
    active = interrupted = Request::idle;
    if (kind == Request::session) {
        if (fields.size() != 3 || fields[0] != "READY" || fields[1].length() != 48 ||
            !fields[1].is_valid_hex_number() || !decimal(fields[2], 10) || fields[2].to_int() > INT32_MAX) {
            fail("Invalid session receipt.", true);
            return;
        }
        token = fields[1];
        ++session_count;
        emit_signal("ready_to_drive", fields[2].to_int());
        return;
    }
    if (kind == Request::finish) {
        if (fields.size() != 2 || fields[0] != "FINISH" || !fields[1].begins_with("Alphactf{") || !fields[1].ends_with("}")) {
            fail("Invalid finish receipt.", true);
            return;
        }
        checkpoint = 0;
        emit_signal("receipt", MANIFEST_DONE, fields[1]);
        return;
    }
    if (kind != Request::drive || fields.size() != 4 || fields[0] != "ACK" || !decimal(fields[1], 12) ||
        fields[1].to_int() != tick + sent.length() || !decimal(fields[2], 2) || fields[2].to_int() > TERMINAL_LEVELS ||
        !decimal(fields[3], 1) || fields[3].to_int() > MANIFEST_DONE) {
        fail("The run is out of sync. Start a new run.", true);
        return;
    }
    tick += sent.length();
    pending = pending.substr(sent.length());
    sent = "";
    int audit = fields[3].to_int();
    if (retrying) {
        retrying = false;
        emit_signal("recovered");
    }
    if (at_checkpoint() && pending.is_empty()) {
        int expected = crossing_count() - (audit == CHECKPOINT_RETRY ? 4 : 0);
        if (audit != checkpoint || expected < 0 || fields[2].to_int() != expected) {
            fail("Invalid checkpoint receipt. Start a new run.", true);
            return;
        }
        if (audit == MANIFEST_DONE) {
            finish();
            return;
        }
        crossings.resize(expected);
        checkpoint = 0;
        emit_signal("receipt", audit, "");
    } else if (audit >= CHECKPOINT_OK) {
        fail("Unexpected checkpoint receipt. Start a new run.", true);
        return;
    }
    flush(at_checkpoint());
}
