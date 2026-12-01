#ifndef INKHIBIT_ALBUM_ROTATION_WORKER_HPP
#define INKHIBIT_ALBUM_ROTATION_WORKER_HPP

#include "inkhibit/album/store.hpp"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <filesystem>
#include <functional>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace inkhibit::album {

    enum class RotationDisplayResult {
        displayed,
        cancelled,
        postponed // User cancelled the pending refresh, not shutting down.
    };

    // May throw on failure.
    // Cancellation is allowed before refresh starts, never during refresh.
    // Return displayed only after a successful refresh.
    using RotationDisplay = std::function<RotationDisplayResult(
            ImageId id,
            const std::atomic<bool>& stop_requested)>;

    struct RotationDisplayControl {
        // Claim the next refresh attempt; false if cancelled or stopping.
        std::function<bool()> begin_attempt;
        // Report a hardware cooldown and wait a bounded chunk; false if interrupted.
        std::function<bool(std::chrono::milliseconds)> wait_for_cooldown;
    };

    using ControlledRotationDisplay = std::function<RotationDisplayResult(
            ImageId id, const std::atomic<bool>& stop_requested,
            const RotationDisplayControl& control)>;

    // Receives recoverable errors. Must not throw.
    using RotationErrorHandler = std::function<void(const std::string&)>;

    enum class RotationDirection { next, previous };
    enum class RotationPhase { idle, preparing, cooldown, refreshing };

    struct RotationCommand {
        std::optional<RotationDirection> direction;
        std::optional<std::chrono::seconds> interval;
        std::optional<bool> shuffle = std::nullopt;
        // Applied after shuffle; ignored if it no longer matches the album.
        std::optional<std::vector<ImageId>> order = std::nullopt;
        // Applied after order; ignored when shuffle is off.
        bool reshuffle = false;
    };

    struct RotationStatus {
        bool ready = false;
        bool busy = false;
        bool error = false;
        bool can_next = false;
        bool can_previous = false;
        bool can_cancel = false;
        bool interval_pending = false;
        bool shuffle = false;
        // A shuffle change or reshuffle is queued until the pending update ends.
        bool shuffle_pending = false;
        bool can_reshuffle = false;
        // A saved album order is queued until the pending update ends.
        bool order_pending = false;
        RotationPhase phase = RotationPhase::idle;
        std::optional<ImageId> displayed;
        std::optional<std::chrono::system_clock::time_point> next_change;
        std::chrono::seconds interval{};
    };

    class RotationWorker {
        public:
            RotationWorker(
                    AlbumStore& store,
                    const std::filesystem::path& album_root,
                    ControlledRotationDisplay display,
                    RotationErrorHandler report_error);

            RotationWorker(const RotationWorker&) = delete;
            RotationWorker& operator=(const RotationWorker&) = delete;

            // Blocking entry point: call exactly once, on a dedicated thread.
            // The caller must join that thread before destroying this object,
            // the AlbumStore, or anything captured by the callbacks.
            void run();

            // Thread-safe. Wakes the worker and cancels waiting, not an active refresh.
            void request_stop();

            // Thread-safe. Call after a successful album upload or deletion.
            void notify_album_changed();

            RotationStatus status() const;
            // One navigation at a time; the latest interval save is queued separately.
            bool request_navigation(RotationDirection direction);
            bool request_interval(std::chrono::seconds interval);
            // Queued like interval saves. Neither refreshes the panel or
            // changes the automatic deadline or hardware cooldown.
            bool request_shuffle(bool shuffle);
            bool request_reshuffle();
            // Must be a permutation of the current album order().
            bool request_order(std::vector<ImageId> order);
            // The applied album order; empty until the state is loaded.
            std::vector<ImageId> order() const;
            bool request_cancel();

        private:
            AlbumStore& store_;
            std::filesystem::path album_root_;
            ControlledRotationDisplay display_;
            RotationErrorHandler report_error_;

            std::atomic<bool> stop_requested_{false};
            mutable std::mutex mutex_;
            std::condition_variable changed_;
            bool album_changed_ = false;
            RotationStatus status_;
            std::optional<RotationDirection> navigation_;
            std::optional<std::chrono::seconds> pending_interval_;
            std::optional<bool> pending_shuffle_;
            bool reshuffle_requested_ = false;
            std::optional<std::vector<ImageId>> pending_order_;
            std::vector<ImageId> order_;
            bool cancel_requested_ = false;

            bool settings_pending() const;
    };

} // namespace inkhibit::album

#endif
