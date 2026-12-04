#ifndef INKHIBIT_SERVER_AUTH_HPP
#define INKHIBIT_SERVER_AUTH_HPP

#include <chrono>
#include <filesystem>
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

}
#endif
