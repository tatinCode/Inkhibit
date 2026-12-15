#include "inkhibit/server/auth.hpp"

#include <sodium.h>
#include <algorithm>
#include <cerrno>
#include <charconv>
#include <fstream>
#include <optional>
#include <stdexcept>
#include <string_view>
#include <vector>
#include <fcntl.h>
#include <sys/file.h>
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
    if (mkdir(path.c_str(), 0700) != 0 && errno != EEXIST)
        throw std::runtime_error("Could not create auth directory");
    struct stat info {};
    if (lstat(path.c_str(), &info) != 0 || !S_ISDIR(info.st_mode)
            || info.st_uid != geteuid() || (info.st_mode & 077) != 0) {
        throw std::runtime_error("Auth directory must be owned by the service user and private (0700)");
    }
}

// On first setup publish the complete record without replacing an existing account.
bool write_private(const fs::path& destination, const std::string& contents, bool create_only = false) {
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
    const bool closed = close(fd) == 0;
    if (written && closed) {
        if (!create_only && rename(pattern.c_str(), destination.c_str()) == 0) return true;
        if (create_only) {
            const bool linked = link(pattern.c_str(), destination.c_str()) == 0;
            const bool exists = !linked && errno == EEXIST;
            unlink(pattern.c_str());
            if (linked || exists) return linked;
            throw std::runtime_error("Could not create account file");
        }
    }
    unlink(pattern.c_str());
    throw std::runtime_error("Could not save private auth file");
}

bool valid_username(std::string_view name) {
    return !name.empty() && name.size() <= 40 &&
        name.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-") == name.npos;
}

bool valid_display_name(std::string_view name) {
    return name.size() <= 160 && name.find_first_not_of(' ') != name.npos
        && std::none_of(name.begin(), name.end(), [](unsigned char c) { return c < 32 || c == 127; });
}

bool valid_hash(std::string_view hash) {
    return hash.substr(0, 10) == "$argon2id$" && hash.size() < crypto_pwhash_STRBYTES;
}

struct Account {
    std::string username;
    std::string display_name;
    std::string hash;

    std::string serialize() const {
        return username + '\n' + display_name + '\n' + hash + '\n';
    }
};

bool private_file_exists(const fs::path& path) {
    struct stat info {};
    if (lstat(path.c_str(), &info) != 0) {
        if (errno == ENOENT) return false;
        throw std::runtime_error("Could not inspect the auth file");
    }
    if (!S_ISREG(info.st_mode) || info.st_uid != geteuid() || (info.st_mode & 077) != 0
            || info.st_size > 512) {
        throw std::runtime_error("Auth files must be private regular files owned by the service user");
    }
    return true;
}

std::optional<Account> read_account(const fs::path& path) {
    if (!private_file_exists(path)) return std::nullopt;
    Account account;
    std::ifstream input(path);
    if (!std::getline(input, account.username) || !std::getline(input, account.display_name)
            || !std::getline(input, account.hash) || !valid_username(account.username)
            || !valid_display_name(account.display_name) || !valid_hash(account.hash)
            || input.peek() != std::char_traits<char>::eof()) {
        throw std::runtime_error("Invalid admin account file");
    }
    return account;
}

std::string hash_password(std::string_view password) {
    char hash[crypto_pwhash_STRBYTES] {};
    if (crypto_pwhash_str_alg(hash, password.data(), password.size(),
            crypto_pwhash_OPSLIMIT_INTERACTIVE, crypto_pwhash_MEMLIMIT_INTERACTIVE,
            crypto_pwhash_ALG_ARGON2ID13) != 0) {
        throw std::runtime_error("Could not hash admin password");
    }
    return hash;
}

bool remember_flag(std::string_view body) {
    return body.size() >= 3 && body[1] == '\n' && (body[0] == '0' || body[0] == '1');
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

std::string digest_token(std::string_view token) {
    unsigned char digest[token_size];
    crypto_generichash(digest, sizeof digest,
        reinterpret_cast<const unsigned char*>(token.data()), token.size(), nullptr, 0);
    return encode(digest, sizeof digest);
}

int lock_auth_directory(const fs::path& directory) {
    private_directory(directory);
    const int fd = open(directory.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (fd < 0) throw std::runtime_error("Could not open the PIN directory");
    if (flock(fd, LOCK_EX | LOCK_NB) != 0) {
        close(fd);
        throw std::runtime_error("Stop the running Inkhibit service before resetting the PIN");
    }
    return fd;
}

bool pin_write(const httplib::Request& request) {
    if (request.get_header_value_count("Host") != 1) return false;
    const auto host = request.get_header_value("Host");
    return header_is(request, "X-Inkhibit-Admin", "1")
        && (header_is(request, "Origin", "http://" + host)
            || header_is(request, "Origin", "https://" + host));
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
    if (private_file_exists(directory_ / "pin"))
        throw std::runtime_error("This directory uses PIN authentication; start with --pin-dir");
    if (const auto account = read_account(directory_ / "account")) {
        username_ = account->username;
        password_hash_ = account->hash;
    } else if (private_file_exists(directory_ / "password")) {
        std::ifstream input(directory_ / "password");
        if (!std::getline(input, password_hash_) || !valid_hash(password_hash_))
            throw std::runtime_error("Invalid admin password hash");
    }
}

void AdminAuth::set_password(const fs::path& directory) {
    init_crypto();
    private_directory(directory);
    if (private_file_exists(directory / "pin"))
        throw std::runtime_error("This directory uses PIN authentication; use --reset-pin instead");
    auto account = read_account(directory / "account");
    auto password = read_secret("New admin password (at least 12 characters): ");
    auto confirmation = read_secret("Confirm admin password: ");
    const bool valid = password.size() >= 12 && password.size() <= 1024 && password == confirmation;
    sodium_memzero(confirmation.data(), confirmation.size());
    std::string hash;
    try {
        if (valid) hash = hash_password(password);
    } catch (...) {
        sodium_memzero(password.data(), password.size());
        throw;
    }
    sodium_memzero(password.data(), password.size());
    if (!valid) throw std::runtime_error("Could not set password: check length and confirmation");
    if (account) {
        account->hash = std::move(hash);
        write_private(directory / "account", account->serialize());
    } else {
        write_private(directory / "password", hash + '\n');
    }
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
    if (password_hash_.empty() || digest.empty()) return false;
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
    const std::lock_guard<std::mutex> lock(mutex_);
    if (password_hash_.empty()) { response.status = 409; return; }
    const std::string_view body = request.body;
    if (!remember_flag(body) || body.size() > 1067) { response.status = 400; return; }
    auto password = body.substr(2);
    std::string_view username;
    if (!username_.empty()) {
        const auto split = password.find('\n');
        if (split == password.npos) { response.status = 400; return; }
        username = password.substr(0, split);
        password.remove_prefix(split + 1);
        if (!valid_username(username)) { response.status = 400; return; }
    }
    if (password.empty() || password.size() > 1024) { response.status = 400; return; }
    const auto now = std::chrono::steady_clock::now();
    if (now >= retry_at_) { retry_at_ = now + 1min; failures_ = 0; }
    if (failures_ >= 5) {
        response.status = 429;
        response.set_header("Retry-After", "60");
        return;
    }
    const bool correct_password = crypto_pwhash_str_verify(password_hash_.c_str(),
        password.data(), password.size()) == 0;
    if (!correct_password || username != username_) {
        if (++failures_ == 5) retry_at_ = std::chrono::steady_clock::now() + 1min;
        response.status = 401;
        return;
    }
    issue_session(request, response, body[0] == '1');
}

void AdminAuth::setup(const httplib::Request& request, httplib::Response& response) {
    no_store(response);
    if (!same_origin_write(request)) { response.status = 403; return; }
    const std::lock_guard<std::mutex> lock(mutex_);
    if (!password_hash_.empty()) { response.status = 409; return; }
    const std::string_view body = request.body;
    if (!remember_flag(body) || body.size() > 1228) { response.status = 400; return; }
    const auto user_end = body.find('\n', 2);
    if (user_end == body.npos) { response.status = 400; return; }
    const auto name_end = body.find('\n', user_end + 1);
    if (name_end == body.npos) { response.status = 400; return; }
    const auto username = body.substr(2, user_end - 2);
    const auto name = body.substr(user_end + 1, name_end - user_end - 1);
    const auto password = body.substr(name_end + 1);
    if (!valid_username(username) || !valid_display_name(name)
            || password.size() < 12 || password.size() > 1024
            || std::any_of(password.begin(), password.end(), [](unsigned char c) { return c < 32 || c == 127; })) {
        response.status = 400;
        return;
    }
    const Account account{std::string(username), std::string(name), hash_password(password)};
    if (!write_private(directory_ / "account", account.serialize(), true)) {
        response.status = 409;
        return;
    }
    username_ = account.username;
    password_hash_ = account.hash;
    issue_session(request, response, body[0] == '1');
}

// The caller holds mutex_ and has verified or just created the account.
void AdminAuth::issue_session(const httplib::Request& request, httplib::Response& response, bool remember) {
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
    if (remember) {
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
            + ",\"signedIn\":" + (logged_in ? "true" : "false")
            + ",\"setupRequired\":" + (available && password_hash_.empty() ? "true" : "false")
            + ",\"usernameRequired\":" + (available && !username_.empty() ? "true" : "false")
            + "}\n", "application/json");
    });
    server.Post("/api/auth/login", [this](const auto& request, auto& response) {
        login(request, response);
    });
    server.Post("/api/auth/setup", [this](const auto& request, auto& response) {
        setup(request, response);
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

PinAuth::PinAuth(fs::path directory)
    : directory_(std::move(directory)), lock_fd_(lock_auth_directory(directory_)) {
    try {
        init_crypto();
        if (private_file_exists(directory_ / "pin")) {
            std::ifstream input(directory_ / "pin");
            if (!std::getline(input, hash_) || !valid_hash(hash_))
                throw std::runtime_error("Invalid PIN hash; use --reset-pin locally");
            if (std::string length; std::getline(input, length)) {
                const auto end = length.data() + length.size();
                const auto parsed = std::from_chars(length.data(), end, pin_length_);
                if (parsed.ec != std::errc{} || parsed.ptr != end || pin_length_ < 4 || pin_length_ > 12
                        || input.peek() != std::char_traits<char>::eof())
                    throw std::runtime_error("Invalid PIN length; use --reset-pin locally");
            }
        } else if (private_file_exists(directory_ / "account") || private_file_exists(directory_ / "password")) {
            throw std::runtime_error("Existing HTTPS credentials; keep the previous auth configuration or explicitly reset authentication locally");
        }
    } catch (...) {
        close(lock_fd_);
        throw;
    }
}

PinAuth::~PinAuth() {
    close(lock_fd_);
}

void PinAuth::reset(const fs::path& directory) {
    // Do not remove legacy HTTPS credentials or any unrelated state.
    const int fd = lock_auth_directory(directory);
    try {
        if (private_file_exists(directory / "account") || private_file_exists(directory / "password"))
            throw std::runtime_error("This directory has HTTPS credentials; no PIN was reset");
        fs::remove(directory / "pin");
    } catch (...) {
        close(fd);
        throw;
    }
    close(fd);
}

PinAuth::Sessions::iterator PinAuth::session(const httplib::Request& request) {
    if (request.get_header_value_count("Authorization") != 1) return sessions_.end();
    const auto header = request.get_header_value("Authorization");
    constexpr std::string_view prefix = "Bearer ";
    if (header.compare(0, prefix.size(), prefix) != 0) return sessions_.end();
    const auto token = std::string_view(header).substr(prefix.size());
    if (!hex_token(token)) return sessions_.end();
    const auto found = sessions_.find(digest_token(token));
    if (found != sessions_.end() && found->second <= Clock::now()) {
        sessions_.erase(found);
        return sessions_.end();
    }
    return found;
}

bool PinAuth::authorize(const httplib::Request& request, httplib::Response& response, bool write) {
    no_store(response);
    if (write && !pin_write(request)) { response.status = 403; return false; }
    const std::lock_guard<std::mutex> lock(mutex_);
    if (session(request) == sessions_.end()) { response.status = 401; return false; }
    return true;
}

void PinAuth::unlock(const httplib::Request& request, httplib::Response& response, bool setup) {
    const auto& pin = request.body;
    if (pin.size() < 4 || pin.size() > 12 || pin.find_first_not_of("0123456789") != pin.npos) {
        response.status = 400;
        return;
    }
    const std::lock_guard<std::mutex> lock(mutex_);
    if (setup != hash_.empty()) { response.status = 409; return; }
    const auto now = Clock::now();
    if (setup) {
        auto hash = hash_password(pin);
        if (!write_private(directory_ / "pin", hash + '\n' + std::to_string(pin.size()) + '\n', true)) {
            response.status = 409;
            return;
        }
        hash_ = std::move(hash);
        pin_length_ = pin.size();
    } else {
        if (failures_ >= 5) {
            if (now < retry_at_) {
                response.set_header("Retry-After", "60");
                response.status = 429;
                return;
            }
            failures_ = 0;
        }
        if (crypto_pwhash_str_verify(hash_.c_str(), pin.data(), pin.size()) != 0) {
            if (++failures_ == 5) retry_at_ = Clock::now() + 1min;
            response.status = 401;
            return;
        }
        failures_ = 0;
        if (pin_length_ == 0) {
            write_private(directory_ / "pin", hash_ + '\n' + std::to_string(pin.size()) + '\n');
            pin_length_ = pin.size();
        }
    }
    for (auto it = sessions_.begin(); it != sessions_.end();) {
        if (it->second <= now) it = sessions_.erase(it);
        else ++it;
    }
    if (sessions_.size() >= max_sessions) sessions_.erase(sessions_.begin());
    unsigned char bytes[token_size];
    randombytes_buf(bytes, sizeof bytes);
    const auto token = encode(bytes, sizeof bytes);
    sessions_.emplace(digest_token(token), Clock::now() + 1h);
    response.set_content("{\"token\":\"" + token + "\"}\n", "application/json");
}

void PinAuth::add_routes(httplib::Server& server, HostCheck valid_host) {
    server.Get("/api/auth", [this, valid_host](const auto& request, auto& response) {
        no_store(response);
        if (!valid_host(request)) { response.status = 403; return; }
        const std::lock_guard<std::mutex> lock(mutex_);
        response.set_content(std::string("{\"mode\":\"pin\",\"available\":true,\"setupRequired\":")
            + (hash_.empty() ? "true" : "false") + ",\"signedIn\":"
            + (session(request) == sessions_.end() ? "false" : "true")
            + (pin_length_ ? ",\"pinLength\":" + std::to_string(pin_length_) : "")
            + "}\n", "application/json");
    });
    server.Post(R"(/api/auth/(setup|login|logout))", [this, valid_host](const auto& request, auto& response) {
        no_store(response);
        if (!valid_host(request) || !pin_write(request)) { response.status = 403; return; }
        const auto action = request.matches[1].str();
        if (action != "logout") { unlock(request, response, action == "setup"); return; }
        const std::lock_guard<std::mutex> lock(mutex_);
        const auto found = session(request);
        if (found != sessions_.end()) sessions_.erase(found);
        response.status = 204;
    });
}

}
