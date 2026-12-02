#include "inkhibit/album/rotation_worker.hpp"

#include "inkhibit/album/rotation_step.hpp"
#include "inkhibit/album/rotation_store.hpp"

#include <algorithm>
#include <stdexcept>
#include <unordered_set>
#include <utility>
#include <chrono>
#include <random>
#include <exception>

namespace inkhibit::album {

    RotationWorker::RotationWorker(
            AlbumStore& store,
            const std::filesystem::path& album_root,
            ControlledRotationDisplay display,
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
        navigation_ = direction;
        status_.busy = true;
        status_.phase = RotationPhase::preparing;
        changed_.notify_one();
        return true;
    }

    bool RotationWorker::request_interval(std::chrono::seconds interval) {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.ready
                || interval < minimum_rotation_interval
                || interval > std::chrono::duration_cast<std::chrono::seconds>(
                    std::chrono::system_clock::duration::max())) {
            return false;
        }
        pending_interval_ = interval;
        status_.interval_pending = true;
        status_.busy = true;
        changed_.notify_one();
        return true;
    }

    bool RotationWorker::settings_pending() const {
        return pending_interval_.has_value() || pending_shuffle_.has_value()
            || reshuffle_requested_ || pending_order_.has_value();
    }

    bool RotationWorker::request_shuffle(bool shuffle) {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.ready) {
            return false;
        }
        // Keep only the latest choice. The status may lag a command the worker
        // has already taken, so always queue it; matching the saved mode is a no-op.
        pending_shuffle_ = shuffle;
        if (!shuffle) reshuffle_requested_ = false;
        status_.shuffle_pending = true;
        status_.can_reshuffle = false;
        status_.busy = true;
        changed_.notify_one();
        return true;
    }

    bool RotationWorker::request_reshuffle() {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.can_reshuffle) {
            return false;
        }
        reshuffle_requested_ = true;
        status_.shuffle_pending = true;
        status_.can_reshuffle = false;
        status_.busy = true;
        changed_.notify_one();
        return true;
    }

    bool RotationWorker::request_order(std::vector<ImageId> order) {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.ready || order.size() < 2
                || order.size() != order_.size()
                || !std::is_permutation(order.begin(), order.end(), order_.begin())) {
            return false;
        }
        std::unordered_set<ImageId> unique(order.begin(), order.end());
        if (unique.size() != order.size()) {
            return false;
        }
        pending_order_ = std::move(order);
        status_.order_pending = true;
        status_.busy = true;
        changed_.notify_one();
        return true;
    }

    std::vector<ImageId> RotationWorker::order() const {
        const std::lock_guard<std::mutex> lock(mutex_);
        return order_;
    }

    bool RotationWorker::request_cancel() {
        const std::lock_guard<std::mutex> lock(mutex_);
        if (stop_requested_.load() || !status_.can_cancel) {
            return false;
        }
        cancel_requested_ = true;
        status_.can_cancel = false;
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

        RotationDisplayControl control;
        control.begin_attempt = [this] {
            const std::lock_guard<std::mutex> lock(mutex_);
            if (cancel_requested_ || stop_requested_.load()) return false;
            status_.can_cancel = false;
            status_.phase = RotationPhase::refreshing;
            return true;
        };
        control.wait_for_cooldown = [this](std::chrono::milliseconds delay) {
            std::unique_lock<std::mutex> lock(mutex_);
            status_.phase = RotationPhase::cooldown;
            status_.can_cancel = !cancel_requested_ && !stop_requested_.load();
            return !changed_.wait_for(lock, delay, [this] {
                return cancel_requested_ || stop_requested_.load();
            });
        };
        callbacks.now = [] {
            return std::chrono::system_clock::now();
        };

        const auto make_snapshot = [&](bool error) {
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
                snapshot.shuffle = rotation.settings.shuffle;
                snapshot.can_reshuffle = snapshot.ready && rotation.settings.shuffle
                    && rotation.remaining.size() >= 2;
                if (snapshot.can_next) snapshot.next_change = rotation.next_change;
            }
            return snapshot;
        };

        callbacks.display = [&, this](ImageId id, const std::atomic<bool>& stop) {
            auto snapshot = make_snapshot(false);
            {
                const std::lock_guard<std::mutex> lock(mutex_);
                snapshot.busy = true;
                snapshot.phase = RotationPhase::preparing;
                snapshot.interval_pending = pending_interval_.has_value();
                snapshot.shuffle_pending = pending_shuffle_.has_value() || reshuffle_requested_;
                snapshot.can_reshuffle = snapshot.can_reshuffle && !snapshot.shuffle_pending;
                snapshot.order_pending = pending_order_.has_value();
                order_ = state.rotation->order;
                status_ = snapshot;
            }
            const auto result = display_(id, stop, control);
            const std::lock_guard<std::mutex> lock(mutex_);
            status_.can_cancel = false;
            status_.phase = RotationPhase::preparing;
            if (result == RotationDisplayResult::cancelled && cancel_requested_ && !stop.load()) {
                return RotationDisplayResult::postponed;
            }
            return result;
        };

        const auto publish_status = [&](bool error) {
            auto snapshot = make_snapshot(error);
            const std::lock_guard<std::mutex> lock(mutex_);
            snapshot.interval_pending = pending_interval_.has_value();
            snapshot.shuffle_pending = pending_shuffle_.has_value() || reshuffle_requested_;
            snapshot.can_reshuffle = snapshot.can_reshuffle && !snapshot.shuffle_pending;
            snapshot.order_pending = pending_order_.has_value();
            snapshot.busy = navigation_.has_value() || settings_pending();
            if (state.rotation) order_ = state.rotation->order;
            if (navigation_ || snapshot.interval_pending) snapshot.phase = RotationPhase::preparing;
            cancel_requested_ = false;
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
                command.direction = std::exchange(navigation_, std::nullopt);
                if (!command.direction) {
                    command.interval = std::exchange(pending_interval_, std::nullopt);
                    command.shuffle = std::exchange(pending_shuffle_, std::nullopt);
                    command.order = std::exchange(pending_order_, std::nullopt);
                    command.reshuffle = std::exchange(reshuffle_requested_, false);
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
                    return stop_requested_.load() || album_changed_
                        || navigation_.has_value() || settings_pending();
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
