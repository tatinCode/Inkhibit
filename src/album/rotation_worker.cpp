#include "inkhibit/album/rotation_worker.hpp"

#include "inkhibit/album/rotation_step.hpp"
#include "inkhibit/album/rotation_store.hpp"

#include <stdexcept>
#include <utility>
#include <chrono>
#include <random>
#include <exception>

namespace inkhibit::album {

    RotationWorker::RotationWorker(
            AlbumStore& store,
            const std::filesystem::path& album_root,
            RotationDisplay display,
            RotationErrorHandler report_error)
        : store_(store),
        album_root_(std::filesystem::absolute(album_root)),
        display_(std::move(display)),
        report_error_(std::move(report_error)){
            if (!display_) {
                throw std::invalid_argument(
                        "Rotation worker requires a display callback");
            }

            if (!report_error_) {
                throw std::invalid_argument(
                        "Rotation worker requires an error handler");
            }
        }

    void RotationWorker::request_stop(){
        {
            const std::lock_guard<std::mutex> lock(mutex_);
            stop_requested_.store(true);
        }

        changed_.notify_one();
    }

    void RotationWorker::notify_album_changed(){
        {
            const std::lock_guard<std::mutex> lock(mutex_);
            album_changed_ = true;
        }

        changed_.notify_one();
    }

    RotationStatus RotationWorker::status() const {
        const std::lock_guard<std::mutex> lock(mutex_);
        return status_;
    }

    bool RotationWorker::request_navigation(RotationDirection direction) {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.ready || status_.busy
                || !(direction == RotationDirection::next
                    ? status_.can_next : status_.can_previous)) {
            return false;
        }
        command_ = RotationCommand{direction, std::nullopt};
        status_.busy = true;
        changed_.notify_one();
        return true;
    }

    bool RotationWorker::request_interval(std::chrono::seconds interval) {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.ready || status_.busy) {
            return false;
        }
        command_ = RotationCommand{std::nullopt, interval};
        status_.busy = true;
        changed_.notify_one();
        return true;
    }

    void RotationWorker::run() {
        RotationStepState state;
        std::mt19937 random{std::random_device{}()};

        RotationStepCallbacks callbacks;

        callbacks.list_images = [this] {
            return store_.list();
        };

        callbacks.load_state = [this] {
            return load_rotation_state(album_root_);
        };

        callbacks.save_state = [this](const RotationState& rotation) {
            save_rotation_state(album_root_, rotation);
        };

        callbacks.display = [this](ImageId id, const std::atomic<bool>& stop) {
            {
                const std::lock_guard<std::mutex> lock(mutex_);
                status_.busy = true;
            }
            return display_(id, stop);
        };

        callbacks.now = [] {
            return std::chrono::system_clock::now();
        };

        const auto publish_status = [&](bool error) {
            RotationStatus snapshot;
            snapshot.error = error;
            if (state.rotation) {
                const auto& rotation = *state.rotation;
                snapshot.ready = !state.save_pending;
                snapshot.interval = rotation.settings.interval;
                if (rotation.history_position) {
                    snapshot.displayed = rotation.history[*rotation.history_position];
                }
                snapshot.can_next = !rotation.order.empty()
                    && (rotation.order.size() > 1 || rotation.order.front() != snapshot.displayed);
                snapshot.can_previous = previous_rotation_target(rotation).has_value();
                if (snapshot.can_next) snapshot.next_change = rotation.next_change;
            }
            const std::lock_guard<std::mutex> lock(mutex_);
            snapshot.busy = command_.has_value();
            status_ = snapshot;
        };

        const auto recover = [&](const char* error) {
            publish_status(true);
            report_error_(error);
            std::unique_lock<std::mutex> lock(mutex_);
            return changed_.wait_for(lock, std::chrono::seconds{5},
                [this] { return stop_requested_.load(); });
        };

        for (;;) {
            RotationCommand command;
            // Clear notifications before inspecting the album. Changes arriving
            // during the step stay recorded and prevent a missed wake-up.
            {
                const std::lock_guard<std::mutex> lock(mutex_);
                album_changed_ = false;
                if (command_) {
                    command = *command_;
                    command_.reset();
                }
            }

            try {
                const auto result = run_rotation_step(
                        state, callbacks, random, stop_requested_, command);

                if (result == RotationStepResult::stopped) {
                    return;
                }
                publish_status(false);

                if (result == RotationStepResult::displayed) {
                    // Re-evaluate: a single-image album should become idle,
                    // while a larger album should wait for its new deadline.
                    continue;
                }

                std::unique_lock<std::mutex> lock(mutex_);

                const auto wake_requested = [this] {
                    return stop_requested_.load() || album_changed_ || command_.has_value();
                };

                 if (result == RotationStepResult::waiting
                         && state.rotation->next_change != paused_rotation_deadline) {
                    changed_.wait_until(
                            lock, state.rotation->next_change.value(),
                            wake_requested);
                } else {
                    changed_.wait(lock, wake_requested);
                }
            } catch (const std::exception& error) {
                if (recover(error.what())) return;
            } catch (...) {
                if (recover("Unknown rotation worker error")) return;
            }
        }
    }

} // namespace inkhibit::album
