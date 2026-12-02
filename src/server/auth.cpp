#include "inkhibit/server/auth.hpp"

#include <sodium.h>
#include <algorithm>
#include <cerrno>
#include <fstream>
#include <stdexcept>
#include <string_view>
#include <vector>
#include <sys/stat.h>
#include <unistd.h>

namespace fs = std::filesystem;
using namespace std::chrono_literals;

namespace {
constexpr std::string_view cookie_name = "__Host-inkhibit=";
constexpr auto remembered_lifetime = std::chrono::hours(24 * 30);
constexpr auto session_lifetime = std::chrono::hours(24);
constexpr std::size_t token_size = 32;
constexpr std::size_t max_sessions = 128;
constexpr std::string_view cookie_options = "; Path=/; Secure; HttpOnly; SameSite=Strict";

void init_crypto() {
    if (sodium_init() < 0) throw std::runtime_error("Could not initialize libsodium");
}

void private_directory(const fs::path& path) {
    struct stat info {};
    if (lstat(path.c_str(), &info) != 0 || !S_ISDIR(info.st_mode)
            || info.st_uid != geteuid() || (info.st_mode & 077) != 0) {
        throw std::runtime_error("Auth directory must be owned by the service user and private (0700)");
    }
}

void write_private(const fs::path& destination, const std::string& contents) {
    auto pattern = (destination.parent_path() / ".tmp-XXXXXX").string();
    const int fd = mkstemp(pattern.data());
    if (fd < 0) throw std::runtime_error("Could not create private auth file");
    std::size_t offset = 0;
    while (offset < contents.size()) {
        const auto count = write(fd, contents.data() + offset, contents.size() - offset);
        if (count < 0 && errno == EINTR) continue;
        if (count <= 0) break;
        offset += static_cast<std::size_t>(count);
    }
    const bool written = offset == contents.size() && fsync(fd) == 0;
    if (close(fd) != 0 || !written || rename(pattern.c_str(), destination.c_str()) != 0) {
        unlink(pattern.c_str());
        throw std::runtime_error("Could not save private auth file");
    }
}

std::string read_secret(const char* prompt) {
    if (!isatty(STDIN_FILENO)) throw std::runtime_error("Password setup requires an interactive terminal");
    const char* value = getpass(prompt);
    if (!value) throw std::runtime_error("Could not read password");
    std::string result(value);
    sodium_memzero(const_cast<char*>(value), result.size());
    return result;
}

bool header_is(const httplib::Request& request, const char* name, const std::string& value) {
    return request.get_header_value_count(name) == 1 && request.get_header_value(name) == value;
}

std::string encode(const unsigned char* bytes, std::size_t size) {
    std::string out(size * 2 + 1, '\0');
    sodium_bin2hex(out.data(), out.size(), bytes, size);
    out.pop_back();
    return out;
}

bool hex_token(std::string_view token) {
    return token.size() == token_size * 2 && token.find_first_not_of("0123456789abcdef") == token.npos;
}

void no_store(httplib::Response& response) {
    response.set_header("Cache-Control", "no-store");
}

void set_cookie(httplib::Response& response, const std::string& token, const std::string& age = "") {
    response.set_header("Set-Cookie", std::string(cookie_name) + token + std::string(cookie_options) + age);
}

std::time_t read_expiry(const fs::path& file) {
    std::time_t expiry = 0;
    std::ifstream input(file);
    return input >> expiry ? expiry : 0;
}
}

namespace inkhibit {

AdminAuth::AdminAuth(fs::path directory, std::string origin)
    : directory_(std::move(directory)), origin_(std::move(origin)) {
    init_crypto();
    if (origin_.compare(0, 8, "https://") != 0 || origin_.size() <= 8
            || origin_.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789.-:", 8) != std::string::npos) {
        throw std::runtime_error("Expected --auth-origin https://hostname[:port] (no trailing slash)");
    }
    authority_ = origin_.substr(8);
    private_directory(directory_);
    const auto file = directory_ / "password";
    struct stat info {};
    if (lstat(file.c_str(), &info) != 0 || !S_ISREG(info.st_mode)
            || info.st_uid != geteuid() || (info.st_mode & 077) != 0) {
        throw std::runtime_error("Run --set-password as the service user before enabling authentication");
    }
    std::ifstream input(file);
    if (!std::getline(input, password_hash_) || password_hash_.compare(0, 10, "$argon2id$") != 0
            || password_hash_.size() >= crypto_pwhash_STRBYTES) {
        throw std::runtime_error("Invalid admin password hash");
    }
}

void AdminAuth::set_password(const fs::path& directory) {
    init_crypto();
    if (mkdir(directory.c_str(), 0700) != 0 && errno != EEXIST)
        throw std::runtime_error("Could not create auth directory");
    private_directory(directory);
    auto password = read_secret("New admin password (at least 12 characters): ");
    auto confirmation = read_secret("Confirm admin password: ");
    const bool valid = password.size() >= 12 && password.size() <= 1024 && password == confirmation;
    sodium_memzero(confirmation.data(), confirmation.size());
    char hash[crypto_pwhash_STRBYTES] {};
    const bool hashed = valid && crypto_pwhash_str_alg(hash, password.data(), password.size(),
        crypto_pwhash_OPSLIMIT_INTERACTIVE, crypto_pwhash_MEMLIMIT_INTERACTIVE,
        crypto_pwhash_ALG_ARGON2ID13) == 0;
    sodium_memzero(password.data(), password.size());
    if (!hashed) throw std::runtime_error("Could not set password: check length and confirmation");
    write_private(directory / "password", std::string(hash) + '\n');
}

bool AdminAuth::secure(const httplib::Request& request) const {
    return request.remote_addr == "127.0.0.1"
        && header_is(request, "Host", authority_)
        && header_is(request, "X-Forwarded-Proto", "https");
}

bool AdminAuth::same_origin_write(const httplib::Request& request) const {
    return secure(request) && header_is(request, "Origin", origin_)
        && header_is(request, "X-Inkhibit-Admin", "1");
}

std::string AdminAuth::session_digest(const httplib::Request& request) const {
    if (request.get_header_value_count("Cookie") != 1) return {};
    const auto cookies = request.get_header_value("Cookie");
    std::string_view token;
    std::string_view remaining = cookies;
    while (!remaining.empty()) {
        const auto separator = remaining.find(';');
        auto item = remaining.substr(0, separator);
        const auto start = item.find_first_not_of(" \t");
        if (start != item.npos && item.substr(start, cookie_name.size()) == cookie_name) {
            if (!token.empty()) return {};
            token = item.substr(start + cookie_name.size());
            if (!hex_token(token)) return {};
        }
        if (separator == remaining.npos) break;
        remaining.remove_prefix(separator + 1);
    }
    return token.empty() ? std::string{} : token_digest(token);
}

std::string AdminAuth::token_digest(std::string_view token) const {
    // Replacing the salted password hash also invalidates every old token at startup.
    const std::string material = password_hash_ + std::string(token);
    unsigned char digest[token_size];
    crypto_generichash(digest, sizeof digest,
        reinterpret_cast<const unsigned char*>(material.data()), material.size(), nullptr, 0);
    return encode(digest, sizeof digest);
}

bool AdminAuth::signed_in(const std::string& digest) {
    if (digest.empty()) return false;
    const auto now = Clock::now();
    const auto session = sessions_.find(digest);
    if (session != sessions_.end()) return session->second > now;
    return read_expiry(directory_ / digest) > Clock::to_time_t(now);
}

bool AdminAuth::authorize(const httplib::Request& request, httplib::Response& response) {
    no_store(response);
    if (!same_origin_write(request)) {
        response.status = 403;
        return false;
    }
    const std::lock_guard<std::mutex> lock(mutex_);
    if (!signed_in(session_digest(request))) {
        response.status = 401;
        return false;
    }
    return true;
}

void AdminAuth::login(const httplib::Request& request, httplib::Response& response) {
    no_store(response);
    if (!same_origin_write(request)) { response.status = 403; return; }
    const auto split = request.body.find('\n');
    if (split != 1 || request.body.size() < 3 || request.body.size() > 1026
            || (request.body[0] != '0' && request.body[0] != '1')) {
        response.status = 400;
        return;
    }
    const std::lock_guard<std::mutex> lock(mutex_);
    const auto now = std::chrono::steady_clock::now();
    if (now >= retry_at_) { retry_at_ = now + 1min; failures_ = 0; }
    if (failures_ >= 5) {
        response.status = 429;
        response.set_header("Retry-After", "60");
        return;
    }
    if (crypto_pwhash_str_verify(password_hash_.c_str(), request.body.data() + 2,
            request.body.size() - 2) != 0) {
        if (++failures_ == 5) retry_at_ = std::chrono::steady_clock::now() + 1min;
        response.status = 401;
        return;
    }
    const auto previous = session_digest(request);
    if (!previous.empty()) {
        sessions_.erase(previous);
        fs::remove(directory_ / previous);
    }
    unsigned char bytes[token_size];
    randombytes_buf(bytes, sizeof bytes);
    const auto token = encode(bytes, sizeof bytes);
    const auto digest = token_digest(token);
    const auto wall_now = Clock::now();
    if (request.body[0] == '1') {
        // Bound disk usage and clean up expired entries when a login is issued.
        std::vector<std::pair<std::time_t, fs::path>> active;
        for (const auto& entry : fs::directory_iterator(directory_)) {
            if (!hex_token(entry.path().filename().string())) continue;
            const auto until = read_expiry(entry.path());
            if (until <= Clock::to_time_t(wall_now)) fs::remove(entry.path());
            else active.emplace_back(until, entry.path());
        }
        if (active.size() >= max_sessions) fs::remove(std::min_element(active.begin(), active.end())->second);
        write_private(directory_ / digest,
            std::to_string(Clock::to_time_t(wall_now + remembered_lifetime)) + '\n');
        set_cookie(response, token, "; Max-Age=2592000");
    } else {
        for (auto it = sessions_.begin(); it != sessions_.end();) {
            if (it->second <= wall_now) it = sessions_.erase(it);
            else ++it;
        }
        if (sessions_.size() >= max_sessions) sessions_.erase(sessions_.begin());
        sessions_[digest] = wall_now + session_lifetime;
        set_cookie(response, token);
    }
    response.status = 204;
}

void AdminAuth::add_routes(httplib::Server& server) {
    server.Get("/api/auth", [this](const auto& request, auto& response) {
        no_store(response);
        const std::lock_guard<std::mutex> lock(mutex_);
        const bool available = secure(request);
        const bool logged_in = available && signed_in(session_digest(request));
        response.set_content(std::string("{\"available\":") + (available ? "true" : "false")
            + ",\"signedIn\":" + (logged_in ? "true" : "false") + "}\n", "application/json");
    });
    server.Post("/api/auth/login", [this](const auto& request, auto& response) {
        login(request, response);
    });
    server.Post("/api/auth/logout", [this](const auto& request, auto& response) {
        no_store(response);
        if (!same_origin_write(request)) { response.status = 403; return; }
        const std::lock_guard<std::mutex> lock(mutex_);
        const auto digest = session_digest(request);
        if (!digest.empty()) {
            sessions_.erase(digest);
            fs::remove(directory_ / digest);
        }
        set_cookie(response, "", "; Max-Age=0");
        response.status = 204;
    });
}

}
