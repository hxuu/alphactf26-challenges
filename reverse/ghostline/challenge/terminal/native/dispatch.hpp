#pragma once

#include <godot_cpp/classes/http_request.hpp>
#include <godot_cpp/classes/timer.hpp>
#include <vector>

namespace godot {
class HarbourDispatch : public Node {
    GDCLASS(HarbourDispatch, Node)

    enum class Request { idle, session, drive, finish };
    struct Crossing {
        Vector4i sample;
        bool correct;
    };
    HTTPRequest *http = nullptr;
    Timer *backoff = nullptr;
    String address, host, token, pending, sent;
    int64_t tick = 0;
    int session_count = 0;
    int checkpoint = 0;
    bool failed = false;
    bool retrying = false;
    Request active = Request::idle;
    Request interrupted = Request::idle;
    std::vector<Crossing> crossings;

    void post(Request kind, const String &body);
    void finish();
    void fail(const String &message, bool expired);
    void resume_request();
    void received(int result, int status, const PackedStringArray &headers, const PackedByteArray &body);

protected:
    static void _bind_methods();

public:
    void _ready() override;
    void begin();
    void retry();
    void flush(bool force);
    void enqueue(int inputs, int event);
    void record_crossing(Vector4i sample, bool correct);
    bool is_local() const { return host == "localhost" || host == "127.0.0.1"; }
    bool has_failed() const { return failed; }
    bool at_checkpoint() const { return checkpoint != 0; }
    bool busy() const { return active != Request::idle; }
    int pending_count() const { return pending.length(); }
    int crossing_count() const { return static_cast<int>(crossings.size()); }
    int session_number() const { return session_count; }
    int64_t acknowledged_ticks() const { return tick; }
};
}
