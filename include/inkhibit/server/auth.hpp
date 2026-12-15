#ifndef INKHIBIT_SERVER_AUTH_HPP
#define INKHIBIT_SERVER_AUTH_HPP

#include <chrono>
#include <filesystem>
#include <functional>
#include <mutex>
#include <string>
#include <string_view>
#include <unordered_map>

#include <httplib.h>

namespace inkhibit {

class AdminAuth {
public:
    AdminAuth(std::filesystem::path directory, std::string origin);
    static void set_password(const std::filesystem::path& directory);
    void add_routes(httplib::Server& server);
    bool authorize(const httplib::Request& request, httplib::Response& response);
    const std::string& authority() const { return authority_; }

private:
    using Clock = std::chrono::system_clock;
    bool secure(const httplib::Request& request) const;
    bool same_origin_write(const httplib::Request& request) const;
    bool signed_in(const std::string& digest);
    std::string token_digest(std::string_view token) const;
    std::string session_digest(const httplib::Request& request) const;
    void login(const httplib::Request& request, httplib::Response& response);
    void setup(const httplib::Request& request, httplib::Response& response);
    void issue_session(const httplib::Request& request, httplib::Response& response, bool remember);

    std::filesystem::path directory_;
    std::string origin_;
    std::string authority_;
    std::string username_;
    std::string password_hash_;
    std::mutex mutex_;
    std::unordered_map<std::string, Clock::time_point> sessions_;
    std::chrono::steady_clock::time_point retry_at_{};
    unsigned failures_ = 0;
};

// Trusted-LAN PIN mode. Neither the browser token nor its server-side record
// survives a restart; only the hash and PIN length are stored on disk.
class PinAuth {
public:
    explicit PinAuth(std::filesystem::path directory);
    ~PinAuth();
    static void reset(const std::filesystem::path& directory);
    using HostCheck = std::function<bool(const httplib::Request&)>;
    void add_routes(httplib::Server& server, HostCheck valid_host);
    bool authorize(const httplib::Request& request, httplib::Response& response, bool write);

private:
    using Clock = std::chrono::steady_clock;
    using Sessions = std::unordered_map<std::string, Clock::time_point>;
    Sessions::iterator session(const httplib::Request& request);
    void unlock(const httplib::Request& request, httplib::Response& response, bool setup);

    std::filesystem::path directory_;
    std::string hash_;
    std::size_t pin_length_ = 0; // Legacy records acquire a length on successful unlock.
    int lock_fd_;
    std::mutex mutex_;
    Sessions sessions_;
    Clock::time_point retry_at_{};
    unsigned failures_ = 0;
};

}
#endif
