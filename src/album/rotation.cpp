#include "inkhibit/album/rotation.hpp"

#include <stdexcept>
#include <algorithm>
#include <utility>
#include <unordered_set>

namespace inkhibit::album {

    namespace {  //anonymous namespace
        std::optional<ImageId> current_image(const RotationState& state) {
            if (!state.history_position) {
                return std::nullopt;
            }

            return state.history.at(*state.history_position);
        }

        void shuffle_queue(std::vector<ImageId>& queue,
                std::optional<ImageId> current, std::mt19937& random)
        {
            std::shuffle(queue.begin(), queue.end(), random);

            // Avoid repeating the displayed image across a cycle boundary.
            if (queue.size() > 1 && current && queue.front() == *current) {
                std::uniform_int_distribution<std::size_t> pick(1, queue.size() - 1);
                std::swap(queue.front(), queue[pick(random)]);
            }
        }

        // Album order resuming after the last consumed image, limited to
        // pending images. Never brings back images consumed this cycle.
        std::vector<ImageId> album_order_queue(const RotationState& state,
                const std::unordered_set<ImageId>& pending)
        {
            auto queue = state.order;

            // Use the end of history, not history_position: going Previous
            // must not change where the unconsumed queue resumes.
            auto last = queue.end();
            if (!state.history.empty()) {
                last = std::find(queue.begin(), queue.end(), state.history.back());
            }

            if (last != queue.end()) {
                auto next = last;
                ++next;
                std::rotate(queue.begin(), next, queue.end());
            } else if (!state.settings.shuffle && !state.remaining.empty()) {
                // The last displayed/consumed image may have been deleted.
                const auto first = std::find(
                        queue.begin(), queue.end(), state.remaining.front());

                std::rotate(queue.begin(), first, queue.end());
            }

            queue.erase(
                    std::remove_if(
                        queue.begin(), queue.end(),
                        [&pending](ImageId id) {
                        return pending.count(id) == 0;
                        }),
                    queue.end());
            return queue;
        }

    }   //end of namespace


    void validate_rotation_state(const RotationState& state) {
        if (state.settings.interval < minimum_rotation_interval) {
            throw std::invalid_argument(
                    "Rotation interval must be at least 3 minutes");
        }
        std::unordered_set<ImageId> album_ids;
        for (const auto id : state.order) {
            if (id == 0 || !album_ids.insert(id).second) {
                throw std::invalid_argument(
                        "Rotation order must contain unique positive image IDs");
            }
        }

        std::unordered_set<ImageId> queued_ids;
        for (const auto id : state.remaining) {
            if (album_ids.count(id) == 0) {
                throw std::invalid_argument(
                        "Rotation queue contains an image outside the album order");
            }

            if (!queued_ids.insert(id).second) {
                throw std::invalid_argument(
                        "Rotation queue contains duplicate image IDs");
            }
        }

        for (const auto id : state.history) {
            if (id == 0) {
                throw std::invalid_argument(
                        "Rotation history contains an invalid image ID");
            }
        }

        if (state.history.empty()) {
            if (state.history_position) {
                throw std::invalid_argument(
                        "Empty rotation history cannot have a position");
            }
        } else {
            if (!state.history_position
                    || *state.history_position >= state.history.size()) {
                throw std::invalid_argument(
                        "Rotation history position is missing or out of range");
            }
        }
    }

    void prepare_rotation_cycle(RotationState& state, std::mt19937& random) {
        validate_rotation_state(state);

        if (!state.remaining.empty() || state.order.empty()) {
            return;
        }

        const auto current = current_image(state);

        // A single-image album should not refresh the same image repeatedly.
        if (state.order.size() == 1 && current
                && state.order.front() == *current) {
            return;
        }

        auto queue = state.order;

        if (state.settings.shuffle) {
            shuffle_queue(queue, current, random);
        } else if (current) {
            const auto found = std::find(queue.begin(), queue.end(), *current);

            if (found != queue.end()) {
                // Start after the current image, preserving custom order.
                auto next = found;
                ++next;
                std::rotate(queue.begin(), next, queue.end());
            }
        }

        state.remaining = std::move(queue);
    }

    void reshuffle_rotation(RotationState& state, std::mt19937& random) {
        validate_rotation_state(state);

        if (!state.settings.shuffle || state.remaining.size() < 2) {
            return;
        }

        auto queue = state.remaining;
        shuffle_queue(queue, current_image(state), random);
        state.remaining = std::move(queue);
    }   //end of reshuffle roatation

    void set_rotation_shuffle(RotationState& state, bool shuffle,
            std::mt19937& random) {
        validate_rotation_state(state);

        if (state.settings.shuffle == shuffle) {
            return;
        }

        auto updated = state;
        if (shuffle) {
            shuffle_queue(updated.remaining, current_image(updated), random);
        } else {
            const std::unordered_set<ImageId> pending(
                    updated.remaining.begin(), updated.remaining.end());
            updated.remaining = album_order_queue(updated, pending);
        }
        updated.settings.shuffle = shuffle;
        validate_rotation_state(updated);
        state = std::move(updated);
    }

    bool set_rotation_order(RotationState& state,
            const std::vector<ImageId>& order) {
        validate_rotation_state(state);

        if (order.size() != state.order.size()) {
            return false;
        }
        const std::unordered_set<ImageId> known(
                state.order.begin(), state.order.end());
        std::unordered_set<ImageId> seen;
        for (const auto id : order) {
            if (known.count(id) == 0 || !seen.insert(id).second) {
                return false;
            }
        }

        auto updated = state;
        updated.order = order;
        if (!updated.settings.shuffle) {
            // Upcoming images follow the new order as shown in the gallery.
            const std::unordered_set<ImageId> pending(
                    updated.remaining.begin(), updated.remaining.end());
            updated.remaining.clear();
            for (const auto id : order) {
                if (pending.count(id) != 0) {
                    updated.remaining.push_back(id);
                }
            }
        }
        validate_rotation_state(updated);
        state = std::move(updated);
        return true;
    }

    std::optional<RotationTarget> next_rotation_target(
            const RotationState& state) {
        validate_rotation_state(state);

        // After Previous, follow existing history before consuming the queue.
        if (state.history_position) {
            for (auto position = *state.history_position + 1;
                    position < state.history.size(); ++position) {
                const auto id = state.history[position];

                // Deleted images remain in history but cannot be selected.
                if (std::find(state.order.begin(), state.order.end(), id)
                        != state.order.end()
                        && id != *current_image(state)) {
                    return RotationTarget{id, position};
                }
            }
        }

        if (state.remaining.empty()) {
            return std::nullopt;
        }

        return RotationTarget{state.remaining.front(), std::nullopt};
    }

    std::optional<RotationTarget> previous_rotation_target(
            const RotationState& state) {
        validate_rotation_state(state);

        if (!state.history_position) {
            return std::nullopt;
        }

        auto position = *state.history_position;

        // Check before decrementing to avoid unsigned underflow.
        while (position > 0) {
            --position;
            const auto id = state.history[position];

            if (std::find(state.order.begin(), state.order.end(), id)
                    != state.order.end()
                    && id != *current_image(state)) {
                return RotationTarget{id, position};
            }
        }

        return std::nullopt;
    }   //end of previous rotation target

    void record_rotation_success(
            RotationState& state,
            const RotationTarget& target,
            std::chrono::system_clock::time_point completed_at) {
        validate_rotation_state(state);

        const auto matches = [&target](
                const std::optional<RotationTarget>& candidate) {
            return candidate
                && candidate->id == target.id
                && candidate->history_position == target.history_position;
        };

        if (!matches(next_rotation_target(state))
                && !matches(previous_rotation_target(state))) {
            throw std::invalid_argument(
                    "Rotation target is no longer selectable");
        }

        const auto deadline = rotation_deadline(completed_at, state.settings.interval);

        // Build a replacement so allocation failures leave state unchanged.
        auto updated = state;

        if (target.history_position) {
            // Previous or Next through existing history.
            updated.history_position = target.history_position;
        } else {
            // Queue selection: discard any abandoned forward history.
            if (updated.history_position) {
                updated.history.resize(*updated.history_position + 1);
            }

            updated.history.push_back(target.id);
            updated.remaining.erase(updated.remaining.begin());

            if (updated.history.size() > maximum_rotation_history) {
                const auto excess =
                    updated.history.size() - maximum_rotation_history;

                using Difference = std::vector<ImageId>::difference_type;
                updated.history.erase(
                        updated.history.begin(),
                        updated.history.begin() + static_cast<Difference>(excess));
            }

            updated.history_position = updated.history.size() - 1;
        }

        updated.next_change = deadline;
        state = std::move(updated);
    }   // end of record_rotation_success

    std::chrono::system_clock::time_point rotation_deadline(
            std::chrono::system_clock::time_point from,
            std::chrono::seconds interval)
    {
        using Clock = std::chrono::system_clock;
        if (interval < minimum_rotation_interval
                || interval > std::chrono::duration_cast<std::chrono::seconds>(
                    Clock::duration::max())) {
            throw std::invalid_argument("Rotation interval is out of range");
        }

        const auto delay = std::chrono::duration_cast<Clock::duration>(interval);
        return from > paused_rotation_deadline - delay
            ? paused_rotation_deadline : from + delay;
    }

    void remove_missing_rotation_images(
            RotationState& state,
            const std::vector<ImageId>& available){
        validate_rotation_state(state);

        std::unordered_set<ImageId> available_ids;
        for (const auto id : available) {
            if (id == 0 || !available_ids.insert(id).second) {
                throw std::invalid_argument(
                        "Available images must contain unique positive IDs");
            }
        }

        // Work on a copy so allocation failures leave state unchanged.
        auto updated = state;

        const auto missing = [&available_ids](ImageId id) {
            return available_ids.count(id) == 0;
        };

        updated.order.erase(
                std::remove_if(
                    updated.order.begin(), updated.order.end(), missing),
                updated.order.end());

        updated.remaining.erase(
                std::remove_if(
                    updated.remaining.begin(), updated.remaining.end(), missing),
                updated.remaining.end());

        validate_rotation_state(updated);
        state = std::move(updated);
    }   //end of remove_missing_rotation_images

    void reconcile_rotation_images(
            RotationState& state,
            const std::vector<ImageId>& available,
            std::mt19937& random){
        auto updated = state;

        // Also validates the available IDs.
        remove_missing_rotation_images(updated, available);

        std::unordered_set<ImageId> known(
                updated.order.begin(), updated.order.end());

        // Append new images in numeric order, regardless of caller ordering.
        auto sorted = available;
        std::sort(sorted.begin(), sorted.end());

        std::vector<ImageId> added;
        for (const auto id : sorted) {
            if (known.insert(id).second) {
                updated.order.push_back(id);
                added.push_back(id);
            }
        }

        if (added.empty()) {
            state = std::move(updated);
            return;
        }

        if (updated.settings.shuffle) {
            // Insert new images without disturbing the relative order of
            // images already queued.
            for (const auto id : added) {
                std::uniform_int_distribution<std::size_t> pick(
                        0, updated.remaining.size());

                using Difference = std::vector<ImageId>::difference_type;
                const auto position = static_cast<Difference>(pick(random));

                updated.remaining.insert(
                        updated.remaining.begin() + position, id);
            }
        } else {
            // Include existing pending images and new uploads, but never
            // bring back images already consumed during this cycle.
            std::unordered_set<ImageId> pending(
                    updated.remaining.begin(), updated.remaining.end());

            pending.insert(added.begin(), added.end());
            updated.remaining = album_order_queue(updated, pending);
        }

        validate_rotation_state(updated);
        state = std::move(updated);
    }

    bool rotation_change_due(
            const RotationState& state,
            std::chrono::system_clock::time_point now){
        validate_rotation_state(state);

        if (state.order.empty() || state.next_change == paused_rotation_deadline) {
            return false;
        }

        const auto current = current_image(state);

        // Avoid refreshing an already-displayed single-image album.
        if (state.order.size() == 1 && current
                && state.order.front() == *current) {
            return false;
        }

        // First display normally has no deadline. Cancellation can postpone it too.
        if (!state.next_change) {
            return true;
        }

        // A restart preserves the deadline. An overdue deadline permits
        // one attempt; successful completion will establish a new deadline.
        return now >= *state.next_change;
    }   // end of rotation_change_due

} // end of namespace inkhibit::album
