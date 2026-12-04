#include "inkhibit/server/server.hpp"
#include "inkhibit/server/auth.hpp"

#include "inkhibit/album/store.hpp"
#include "inkhibit/album/image.hpp"
#include "inkhibit/album/rotation.hpp"
#include "inkhibit/album/rotation_worker.hpp"

#ifdef INKHIBIT_HAS_DISPLAY
#include "inkhibit/album/rotation_display.hpp"
#include "inkhibit/display_guard.hpp"
#endif

#include <httplib.h>

#include <memory>
#include <atomic>
#include <exception>
#include <iostream>
#include <string>
#include <thread>
#include <vector>
#include <optional>
#include <filesystem>
#include <stdexcept>
#include <charconv>
#include <chrono>
#include <system_error>

#include <arpa/inet.h>
#include <net/if.h>
#include <netinet/in.h>
#include <ifaddrs.h>
#include <unistd.h>
#include <pthread.h>
#include <signal.h>
#include <time.h>

namespace{

    class RotationThread {
        public:
            explicit RotationThread(inkhibit::album::RotationWorker& worker)
                : worker_(worker),
                thread_([this] {
                        try {
                        worker_.run();
                        } catch (const std::exception& error) {
                        std::cerr
                        << "inkhibit-server: Rotation worker stopped: "
                        << error.what() << '\n';
                        } catch (...) {
                        std::cerr
                        << "inkhibit-server: Rotation worker stopped "
                        << "with an unknown error\n";
                        }
                        })
            {
            }

            ~RotationThread() {
                stop_and_join();
            }

            RotationThread(const RotationThread&) = delete;
            RotationThread& operator=(const RotationThread&) = delete;

            void stop_and_join() {
                if (thread_.joinable()) {
                    worker_.request_stop();
                    thread_.join();
                }
            }

        private:
            inkhibit::album::RotationWorker& worker_;
            std::thread thread_;
    };

    struct Options {
        std::string bind = "0.0.0.0";
        int port = 8080;
        std::string web_root = "web";
        std::optional<std::string> album_root;
        std::string pin_dir;
        std::string auth_dir;
        std::string auth_origin;
    };

    void print_usage() {
        std::cout
            << "Usage: inkhibit-server "
            << "[--bind ADDRESS] [--port PORT] [--web-root DIR] [--album-root DIR]\n"
            << "                [--pin-dir DIR | --auth-dir DIR --auth-origin https://HOST]\n"
            << "       inkhibit-server --set-password DIR | --reset-pin DIR\n\n"
            << "Serves the Inkhibit gallery and API over HTTP.\n"
            << "Defaults: --bind 0.0.0.0 --port 8080 --web-root web\n"
            << "Use --bind 127.0.0.1 to accept connections from this machine only.\n"
            << "--album-root DIR enables the album API (read-only for guests).\n"
            << "Use --pin-dir DIR on a trusted LAN, or HTTPS admin sign-in with a loopback bind and reverse proxy.\n"
            << "Press Ctrl+C to stop the server.\n";
    }


    // Accepts 1-65535 written as plain decimal digits.
    bool parse_port(const std::string& text, int& port) {
        if (text.empty() || text.size() > 5) {
            return false;
        }

        int value = 0;
        for (const char digit : text) {
            if (digit < '0' || digit > '9') {
                return false;
            }
            value = value * 10 + (digit - '0');
        }

        if (value < 1 || value > 65535) {
            return false;
        }

        port = value;
        return true;
    }

    //every option takes a value. Returns false for anything unrecognized.
    bool parse_options(int argc, char** argv, Options& options){
        //skipping arg[0]
        for (int i = 1; i < argc; i += 2){
            if(i + 1 >= argc){
                return false;
            }

            const std::string name = argv[i];
            const std::string value = argv[i + 1];


            if (name == "--bind"){
                options.bind = value;
            }
            else if (name == "--port"){
                if (!parse_port(value, options.port)){
                    return false;
                }
            }
            else if (name == "--web-root"){
                options.web_root = value;
            }
            else if (name == "--album-root") {
                if (value.empty()) {
                    return false;
                }
                options.album_root = value;
            }
            else if (name == "--pin-dir" && !value.empty()) {
                options.pin_dir = value;
            }
            else if (name == "--auth-dir" && !value.empty()) {
                options.auth_dir = value;
            }
            else if (name == "--auth-origin" && !value.empty()) {
                options.auth_origin = value;
            }
            else {
                return false;
            }
        }   //end of for loop

        return options.auth_dir.empty() == options.auth_origin.empty()
            && (options.auth_dir.empty() || (options.pin_dir.empty() && options.bind == "127.0.0.1"));

    }   //end of parse_options

    // Addresses a browser can use to reach a server bound to all interfaces.
    std::vector<std::string> reachable_urls(int port) {
        std::vector<std::string> urls;
        const std::string suffix = ":" + std::to_string(port) + "/";

        char host[256] = {};
        if (gethostname(host, sizeof host - 1) == 0 && host[0] != '\0') {
            std::string name = host;
            // A bare name like "bippy" is announced by mDNS as "bippy.local".
            if (name.find('.') == std::string::npos) {
                name += ".local";
            }
            urls.push_back("http://" + name + suffix);
        }

        ifaddrs* interfaces = nullptr;
        if (getifaddrs(&interfaces) == 0) {
            for (const ifaddrs* entry = interfaces; entry; entry = entry->ifa_next) {
                if (!entry->ifa_addr || entry->ifa_addr->sa_family != AF_INET
                        || !(entry->ifa_flags & IFF_UP)
                        || (entry->ifa_flags & IFF_LOOPBACK)) {
                    continue;
                }

                const auto* ipv4 =
                    reinterpret_cast<const sockaddr_in*>(entry->ifa_addr);
                char address[INET_ADDRSTRLEN] = {};
                if (inet_ntop(AF_INET, &ipv4->sin_addr, address, sizeof address)) {
                    urls.push_back("http://" + std::string(address) + suffix);
                }
            }
            freeifaddrs(interfaces);
        }

        urls.push_back("http://127.0.0.1" + suffix);
        return urls;

    }   //end of reachable_urls

}   //end of namespace inkhibit
    //


int main(int argc, char** argv) {
    if (argc == 2 && std::string(argv[1]) == "--help") {
        print_usage();
        return 0;
    }
    if (argc == 3 && std::string(argv[1]) == "--set-password") {
        try {
            inkhibit::AdminAuth::set_password(argv[2]);
            std::cout << "Admin password saved. Restart the service to apply it.\n";
            return 0;
        } catch (const std::exception& error) {
            std::cerr << "inkhibit-server: " << error.what() << '\n';
            return 1;
        }
    }

    if (argc == 3 && std::string(argv[1]) == "--reset-pin") {
        try {
            inkhibit::PinAuth::reset(argv[2]);
            std::cout << "PIN cleared. Start Inkhibit and choose Set up PIN.\n";
            return 0;
        } catch (const std::exception& error) {
            std::cerr << "inkhibit-server: " << error.what() << '\n';
            return 1;
        }
    }

    Options options;
    if (!parse_options(argc, argv, options)) {
        print_usage();
        return 2;
    }

    // Block termination signals before any thread starts, so every thread
    // inherits the mask. Only the waiter thread below receives them.
    sigset_t signals;
    sigemptyset(&signals);
    sigaddset(&signals, SIGINT);
    sigaddset(&signals, SIGTERM);

    if (pthread_sigmask(SIG_BLOCK, &signals, nullptr) != 0) {
        std::cerr << "inkhibit-server: Could not block termination signals.\n";
        return 1;
    }

    try {
        std::optional<inkhibit::album::AlbumStore> album;
        std::unique_ptr<inkhibit::album::RotationWorker> rotation;
        std::optional<inkhibit::AdminAuth> auth;
        std::optional<inkhibit::PinAuth> pin_auth;
        httplib::Server server;

        inkhibit::configure_server(server, options.web_root);

        const auto& credential_dir = options.pin_dir.empty() ? options.auth_dir : options.pin_dir;
        if (!credential_dir.empty()) {
            namespace fs = std::filesystem;
            const auto web_root = fs::canonical(options.web_root);
            for (auto path = fs::weakly_canonical(fs::absolute(credential_dir));;
                    path = path.parent_path()) {
                if (path == web_root) throw std::runtime_error("Auth directory must be outside the web root");
                if (path == path.root_path()) break;
            }
            if (options.pin_dir.empty()) auth.emplace(credential_dir, options.auth_origin);
            else pin_auth.emplace(credential_dir);
        }

        std::vector<std::string> allowed_hosts;
        if (auth) allowed_hosts.push_back(auth->authority());
        for (const auto& url : reachable_urls(options.port)) {
            // Remove "http://" and the final slash.
            const auto authority = url.substr(7, url.size() - 8);
            allowed_hosts.push_back(authority);

            // Browsers omit the default HTTP port.
            if (options.port == 80) {
                allowed_hosts.push_back(
                        authority.substr(0, authority.size() - 3));
            }
        }

        const auto valid_album_host =
            [allowed_hosts](const httplib::Request& request) {
                if (request.get_header_value_count("Host") != 1) {
                    return false;
                }

                auto authority = request.get_header_value("Host");
                // DNS names are case-insensitive.
                for (char& c : authority) {
                    if (c >= 'A' && c <= 'Z') {
                        c = static_cast<char>(c - 'A' + 'a');
                    }
                }

                for (auto allowed : allowed_hosts) {
                    for (char& c : allowed) {
                        if (c >= 'A' && c <= 'Z') {
                            c = static_cast<char>(c - 'A' + 'a');
                        }
                    }
                    if (authority == allowed) {
                        return true;
                    }
                }
                return false;
            };

        if (pin_auth) {
            pin_auth->add_routes(server, valid_album_host);
        } else if (auth) {
            auth->add_routes(server);
        } else {
            server.Get("/api/auth", [](const auto&, auto& response) {
                response.set_header("Cache-Control", "no-store");
                response.set_content("{\"available\":false,\"signedIn\":false}\n", "application/json");
            });
        }

        const auto require_admin = [&auth, &pin_auth](const auto& request, auto& response) {
            if (pin_auth) return pin_auth->authorize(request, response, true);
            if (auth) return auth->authorize(request, response);
            response.status = 401;
            return false;
        };
        const auto require_reader = [&pin_auth](const auto& request, auto& response) {
            return !pin_auth || pin_auth->authorize(request, response, false);
        };

        if (options.album_root) {
            namespace fs = std::filesystem;

            const auto web_root = fs::canonical(options.web_root);
            const auto album_root = 
                fs::weakly_canonical(fs::absolute(*options.album_root));

            // Reject the web root itself and any album directory beneath it.
            for (auto path = album_root;; path = path.parent_path()) {
                if (path == web_root) {
                    throw std::runtime_error("Album root must be outside the web root");
                }
                if (path == path.root_path()) {
                    break;
                }
            }

            album.emplace(album_root);

#ifdef INKHIBIT_HAS_DISPLAY
            rotation = std::make_unique<inkhibit::album::RotationWorker>(
                    *album,
                    album_root,
                    [album_root](
                        inkhibit::album::ImageId id,
                         const std::atomic<bool>& stop_requested,
                         const inkhibit::album::RotationDisplayControl& control) {
                     return inkhibit::album::display_rotation_image(
                             album_root, id, stop_requested, control);
                    },
                    [](const std::string& message) {
                    std::cerr << "inkhibit-server: Rotation: "
                    << message << '\n';
                    });
#endif

            server.Get("/api/frame",
                    [&rotation, valid_album_host, require_reader](const httplib::Request& request,
                        httplib::Response& response) {
                    if (!valid_album_host(request)) {
                        response.status = 403;
                        return;
                    }
                    if (!require_reader(request, response)) return;
                    response.set_header("Cache-Control", "no-store");
                    if (!rotation) {
                        response.status = 404;
                        return;
                    }
                     const auto status = rotation->status();
                     const auto boolean = [](bool value) { return value ? "true" : "false"; };
                     using Phase = inkhibit::album::RotationPhase;
                     const char* phase = status.phase == Phase::cooldown ? "cooldown"
                         : status.phase == Phase::refreshing ? "refreshing"
                         : status.phase == Phase::preparing ? "preparing" : "idle";
                     const char* panel = "unknown";
                     std::string cooldown_ms = "null";
#ifdef INKHIBIT_HAS_DISPLAY
                     try {
                         using Readiness = inkhibit::PanelReadiness;
                         const auto hardware = inkhibit::DisplayGuard::status();
                         if (hardware.readiness == Readiness::ready) {
                             panel = "ready";
                         } else if (hardware.readiness == Readiness::cooldown) {
                             panel = "cooldown";
                             cooldown_ms = std::to_string(hardware.remaining_ms);
                         } else if (hardware.readiness == Readiness::recovery_required) {
                             panel = "recovery";
                         }
                     } catch (const std::exception&) {
                         // A failed advisory read must not disable frame controls.
                     }
#endif
                    const auto displayed = status.displayed
                        ? "\"" + std::to_string(*status.displayed) + "\"" : "null";
                     const bool manual_only = status.next_change
                         == inkhibit::album::paused_rotation_deadline;
                     const auto next_change = status.next_change && !manual_only
                        ? std::to_string(std::chrono::duration_cast<std::chrono::seconds>(
                            status.next_change->time_since_epoch()).count()) : "null";
                    response.set_content(std::string("{\"ready\":") + boolean(status.ready)
                        + ",\"busy\":" + boolean(status.busy)
                        + ",\"error\":" + boolean(status.error)
                        + ",\"canNext\":" + boolean(status.can_next)
                         + ",\"canPrevious\":" + boolean(status.can_previous)
                         + ",\"canCancel\":" + boolean(status.can_cancel)
                         + ",\"intervalPending\":" + boolean(status.interval_pending)
                         + ",\"shuffle\":" + boolean(status.shuffle)
                         + ",\"shufflePending\":" + boolean(status.shuffle_pending)
                         + ",\"canReshuffle\":" + boolean(status.can_reshuffle)
                         + ",\"orderPending\":" + boolean(status.order_pending)
                         + ",\"phase\":\"" + phase + "\""
                         + ",\"panel\":\"" + panel + "\""
                         + ",\"cooldownRemainingMs\":" + cooldown_ms
                         + ",\"displayed\":" + displayed
                         + ",\"manualOnly\":" + boolean(manual_only)
                        + ",\"nextChange\":" + next_change
                        + ",\"intervalSeconds\":" + std::to_string(status.interval.count())
                        + "}\n", "application/json");
                    });

            server.Post(R"(/api/frame/(next|previous|interval|shuffle|reshuffle|cancel))",
                    [&rotation, valid_album_host, require_admin](const httplib::Request& request,
                        httplib::Response& response) {
                    // A cross-origin browser cannot send the custom header
                    // without a CORS preflight, which this server does not allow.
                    if (!valid_album_host(request)
                            || request.get_header_value_count("X-Inkhibit-Frame") != 1
                            || request.get_header_value("X-Inkhibit-Frame") != "1") {
                        response.status = 403;
                        return;
                    }
                    if (!require_admin(request, response)) return;
                    if (!rotation) {
                        response.status = 404;
                        return;
                    }
                    const auto action = request.matches[1].str();
                    bool accepted;
                    if (action == "interval") {
                        using Clock = std::chrono::system_clock;
                        std::chrono::seconds::rep count = 0;
                        const auto* end = request.body.data() + request.body.size();
                        const auto parsed = std::from_chars(request.body.data(), end, count);
                        const std::chrono::seconds interval{count};
                        if (parsed.ec != std::errc{} || parsed.ptr != end
                                || interval < inkhibit::album::minimum_rotation_interval
                                || interval > std::chrono::duration_cast<std::chrono::seconds>(
                                     Clock::duration::max())) {
                            response.status = 400;
                            response.set_content("Enter an interval of at least 3 minutes that fits the frame clock.\n",
                                "text/plain");
                            return;
                        }
                        accepted = rotation->request_interval(interval);
                     } else if (action == "shuffle") {
                         if (request.body != "on" && request.body != "off") {
                             response.status = 400;
                             response.set_content("Send on or off.\n", "text/plain");
                             return;
                         }
                         accepted = rotation->request_shuffle(request.body == "on");
                     } else if (action == "reshuffle") {
                         accepted = rotation->request_reshuffle();
                     } else if (action == "cancel") {
                         accepted = rotation->request_cancel();
                     } else {
                        accepted = rotation->request_navigation(action == "next"
                            ? inkhibit::album::RotationDirection::next
                            : inkhibit::album::RotationDirection::previous);
                    }
                    response.status = accepted ? 202 : 409;
                    });

            server.Get("/api/frame/order",
                    [&rotation, valid_album_host, require_reader](const httplib::Request& request,
                        httplib::Response& response) {
                    if (!valid_album_host(request)) {
                        response.status = 403;
                        return;
                    }
                    if (!require_reader(request, response)) return;
                    response.set_header("Cache-Control", "no-store");
                    if (!rotation) {
                        response.status = 404;
                        return;
                    }
                    const auto status = rotation->status();
                    if (!status.ready) {
                        response.status = 503;
                        return;
                    }
                    const auto ids = rotation->order();
                    std::string body = "{\"images\":[";
                    for (std::size_t i = 0; i < ids.size(); ++i) {
                        if (i != 0) body += ',';
                        body += '"' + std::to_string(ids[i]) + '"';
                    }
                    body += "],\"pending\":";
                    body += status.order_pending ? "true" : "false";
                    body += "}\n";
                    response.set_content(body, "application/json");
                    });

            server.Post("/api/frame/order",
                    [&rotation, valid_album_host, require_admin](const httplib::Request& request,
                        httplib::Response& response) {
                    if (!valid_album_host(request)
                            || request.get_header_value_count("X-Inkhibit-Frame") != 1
                            || request.get_header_value("X-Inkhibit-Frame") != "1") {
                        response.status = 403;
                        return;
                    }
                    if (!require_admin(request, response)) return;
                    if (!rotation) {
                        response.status = 404;
                        return;
                    }
                    // Comma-separated image IDs, in the new album order.
                    std::vector<inkhibit::album::ImageId> order;
                    const auto* cursor = request.body.data();
                    const auto* end = cursor + request.body.size();
                    bool valid = cursor != end;
                    while (valid) {
                        inkhibit::album::ImageId id = 0;
                        const auto parsed = std::from_chars(cursor, end, id);
                        valid = parsed.ec == std::errc{} && id != 0 && *cursor != '0';
                        if (!valid) break;
                        order.push_back(id);
                        cursor = parsed.ptr;
                        if (cursor == end) break;
                        valid = *cursor == ',';
                        ++cursor;
                    }
                    if (!valid) {
                        response.status = 400;
                        response.set_content("Send comma-separated image IDs.\n", "text/plain");
                        return;
                    }
                    response.status = rotation->request_order(std::move(order)) ? 202 : 409;
                    });

            server.Get("/api/album",
                    [&store = *album, valid_album_host, require_reader](const httplib::Request& request,
                        httplib::Response& response) {
                    // Loopback binding alone doesn't stop browser DNS rebinding.
                    if (!valid_album_host(request)) {
                        response.status = 403;
                        return;
                    }
                    if (!require_reader(request, response)) return;
                    const auto ids = store.list();
                    std::string body = "{\"images\":[";
                    for (std::size_t i = 0; i < ids.size(); ++i) {
                        if (i != 0) {
                            body += ',';
                        }

                        body += '"' + std::to_string(ids[i]) + '"';

                    }
                    body += "]}\n";
                    response.set_content(body, "application/json");
                });


            server.set_payload_max_length(inkhibit::album::max_png_bytes);

            server.Post("/api/album",
                    [&store = *album, valid_album_host, &rotation, require_admin](const httplib::Request& request,
                        httplib::Response& response) {
                    if (!valid_album_host(request)) {
                        response.status = 403;
                        return;
                    }
                    if (!require_admin(request, response)) return;
                    if (request.get_header_value_count("Content-Type") != 1
                            || request.get_header_value("Content-Type") != "image/png") {
                        response.status = 415;
                        return;
                    }

                    const std::vector<std::uint8_t> png(
                            request.body.begin(), request.body.end());

                    inkhibit::album::ImageId id;
                    try {
                    id = store.add(png);
                    } catch (const std::invalid_argument& error) {
                        response.status = 400;
                        response.set_content(error.what(), "text/plain");
                        return;
                    } catch (const std::exception& error) {
                        std::cerr << "inkhibit-server: Album upload failed: "
                            << error.what() << '\n';
                        response.status = 500;
                        response.set_content("Could not save album image\n", "text/plain");
                        return;
                    }

                    if (rotation){
                        rotation->notify_album_changed();
                    }

                    response.status = 201;
                    response.set_content(
                            "{\"id\":\"" + std::to_string(id) + "\"}\n",
                            "application/json");
                    });

            server.Get(R"(/api/album/([^/]+))",
                    [&store = *album, valid_album_host, require_reader](const httplib::Request& request,
                        httplib::Response& response) {
                    if (!valid_album_host(request)) {
                        response.status = 403;
                        return;
                    }
                    if (!require_reader(request, response)) return;
                    const auto text = request.matches[1].str();
                    const char* end = text.data() + text.size();
                    inkhibit::album::ImageId id = 0;
                    const auto result = std::from_chars(text.data(), end, id);

                    if (result.ec != std::errc{} || result.ptr != end
                            || id == 0 || text.front() == '0') {
                        response.status = 400;
                        response.set_content("Invalid album image ID\n", "text/plain");
                        return;
                    }

                    try {
                        const auto png = store.read_png(id);
                        if (!png) {
                            response.status = 404;
                            return;
                        }

                        response.set_header("Cache-Control", "no-store");
                        response.set_header("X-Content-Type-Options", "nosniff");
                        response.set_content(*png, "image/png");
                    } catch (const std::exception& error) {
                        std::cerr << "inkhibit-server: Album image read failed: "
                            << error.what() << '\n';
                        response.status = 500;
                        response.set_content("Could not read album image\n", "text/plain");
                    }
                    });

            server.Delete(R"(/api/album/([^/]+))",
                    [&store = *album, valid_album_host, &rotation, require_admin](const httplib::Request& request,
                        httplib::Response& response) {
                    if (!valid_album_host(request)) {
                        response.status = 403;
                        return;
                    }
                    if (!require_admin(request, response)) return;
                    const auto text = request.matches[1].str();
                    const char* end = text.data() + text.size();
                    inkhibit::album::ImageId id = 0;
                    const auto result = std::from_chars(text.data(), end, id);

                    if (result.ec != std::errc{} || result.ptr != end
                            || id == 0 || text.front() == '0') {
                        response.status = 400;
                        response.set_content("Invalid album image ID\n", "text/plain");
                        return;
                    }

                    try {
                        const bool removed = store.remove(id);
                        response.status = removed ? 204 : 404;

                        if (removed && rotation) {
                            rotation->notify_album_changed();
                        }

                    } catch (const std::exception& error) {
                        std::cerr << "inkhibit-server: album deletion failed: "
                            << error.what() << '\n';
                        response.status = 500;
                        response.set_content("could not remove album image\n", "text/plain");
                    }
                    });
        }

        if (!server.bind_to_port(options.bind, options.port)) {
            std::cerr
                << "inkhibit-server: Could not listen on "
                << options.bind << ':' << options.port << '\n';
            return 1;
        }

        std::optional<RotationThread> rotation_thread;
        if (rotation) {
            rotation_thread.emplace(*rotation);
        }

        std::atomic<bool> finished{false};
        std::atomic<int> received{0};

        std::thread waiter([&] {
                const timespec interval{0, 100'000'000};

                while (!finished) {
                const int number = sigtimedwait(&signals, nullptr, &interval);
                if (number > 0) {
                received = number;

                if (rotation) {
                rotation->request_stop();
                }

                server.stop();
                return;
                }
                }
                });


        bool listened = false;
        std::exception_ptr failure;

        try {
            // prints the link
            std::cout << "Serving " << options.web_root << " on port " << options.port;
            if (options.bind == "0.0.0.0") {
                std::cout << " (all network interfaces):\n";
                for (const auto& url : reachable_urls(options.port)) {
                    std::cout << "  " << url << '\n';
                }
            } else {
                std::cout << " at http://" << options.bind << ':' << options.port << "/\n";
            }
            std::cout << "Press Ctrl+C to stop.\n" << std::flush;

            listened = server.listen_after_bind();
        } catch (...) {
            failure = std::current_exception();
        }

        if (rotation) {
            rotation->request_stop();
        }

        finished = true;
        waiter.join();

        if (rotation_thread) {
            rotation_thread->stop_and_join();
        }

        if (failure) {
            std::rethrow_exception(failure);
        }

        if (received != 0) {
            std::cout << "Server stopped.\n";
            return 128 + received;
        }

        if (!listened) {
            std::cerr << "inkhibit-server: Server stopped unexpectedly.\n";
            return 1;
        }

        return 0;
    } catch (const std::exception& error) {
        std::cerr << "inkhibit-server: " << error.what() << '\n';
        return 1;
    }
}
