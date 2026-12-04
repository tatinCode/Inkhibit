# Inkhibit

Inkhibit is a Raspberry Pi-powered, six-color e-ink art frame. The goal is to
convert photographs and artwork for the display and manage a gallery through a
self-hosted web interface.

## Current status

The display foundation is working on a **Raspberry Pi Zero 2 W** running
**Raspberry Pi OS Lite 64-bit**, with a **Waveshare 4-inch e-Paper HAT+ (E),
Spectra 6**, using the model-specific `EPD_4in0e` driver.

- `inkhibit-display` shows JPEG and PNG images. It performs one update, puts
  the panel to sleep, releases GPIO/SPI resources, and starts a persistent
  180-second cooldown. A process lock prevents concurrent updates.
- `inkhibit-preview` saves a 600 × 400 PPM preview from the same framebuffer
  without accessing the panel.
- `inkhibit-server` serves the browser gallery over HTTP, with a
  `/api/health` endpoint and an opt-in persistent album API. On Pi hardware
  builds, album mode also rotates the album on the panel automatically.
- The maintainer has verified the test pattern and dithered image display on
  the physical panel, including automatic cooldown waiting and cancellation.
- The maintainer verified on the Pi that an image uploaded through the album
  API appeared on the panel automatically, and that restarting the server with
  that single image did not refresh it again.

With `--album-root`, the [browser gallery](web/README.md) lists, uploads, and
removes artwork from the server album. Originals stay in the browser; only
processed PNGs are uploaded. Selecting a gallery image or running the browser
slideshow does not change what is on the panel.

See [the project plan](docs/PLAN.md#current-progress) for milestone status and
the next implementation steps.

## Automated tests (no hardware required)

Requirements: Linux, CMake 3.18 or newer, a C11 compiler, and a C++17 compiler.

Run from the repository root on Arch Linux or Raspberry Pi OS:

```sh
cmake -S . -B build-tests \
  -DINKHIBIT_BUILD_HARDWARE=OFF \
  -DBUILD_TESTING=ON &&
cmake --build build-tests --parallel 2 &&
ctest --test-dir build-tests --output-on-failure
```

The tests compile the actual adapter, panel driver, and C++ wrapper against fake
lgpio functions and simulated monotonic/boot clocks. They require no lgpio
installation, root permissions, connected display, or real sleeps. Each CTest
case runs in its own process; lock and cooldown tests also launch independent
child processes with temporary state directories. The server build needs
`pkg-config` and the libsodium development headers (`libsodium-dev` on Debian).

Coverage includes:

- Resource lifecycle and all seven initialization-failure stages.
- GPIO/SPI errors, bounded BUSY waits, interrupted sleeps, and first-error
  preservation through cleanup.
- Kernel-owned chip select, framebuffer validation and transmission, refresh
  sequencing, deep sleep, and one-shot wrapper behavior.
- Process locking, persistent cooldowns, interrupted sessions, boot changes,
  malformed and negative timestamps, and invalid state-file paths.
- Automatic cooldown waiting, retry with a fresh display session, and
  cancellation without refreshing the panel.
- JPEG and PNG decoding, transparency, all eight JPEG EXIF orientations,
  canvas fitting, six-color quantization, and native framebuffer packing.
- Floyd–Steinberg dithering, PPM preview output, and preview CLI behavior.
- HTTP server health and static files, refusal of path traversal and symlink
  escapes, port conflicts and quick restarts, and server CLI options, startup
  URLs, and signal shutdown.
- Album PNG validation, persistent numeric ordering, deletion without ID reuse,
  write failures, and concurrent additions. Real-server tests exercise album
  uploads, listing across restarts, deletion, Host checks, storage-path
  restrictions, and upload limits including chunked requests.
- Rotation ordering, shuffle queues, history navigation, album
  reconciliation, deadlines, and the versioned `.rotation-state` file.
- The rotation step's save-before-refresh ordering, single refresh for an
  overdue deadline, and save/clock/display failure recovery without a repeated
  refresh.
- The rotation worker thread with a real album and state file: first display,
  resuming a saved deadline, waking on uploads, retry backoff, and shutdown.
- The panel adapter, compiled against a fake display: frame preparation,
  cooldown retries, and cancellation before but never during a refresh.

Server CLI tests run a test-only copy of the server built without panel
support, so test uploads never refresh the physical panel, even on the Pi.

The unchecked vendor branch and the C++ sources also receive compile-only
checks. CTest uses fake hardware even when the hardware targets are enabled;
the physical smoke test below is a separate manual operation.

## Build and test on the Raspberry Pi

### Prepare the Pi

Install the build tools, libsodium, and the lgpio development package:

```sh
sudo apt update
sudo apt install build-essential cmake pkg-config libsodium-dev liblgpio-dev
```

Enable SPI through `sudo raspi-config` under **Interface Options**, reboot if
required, and verify the device nodes:

```sh
ls -l /dev/gpiochip0 /dev/spidev0.0
```

The adapter uses gpiochip 0 and SPI bus 0, device 0, at 10 MHz in mode 0.

### Configure, compile, and run automated tests

From the repository root on the Pi:

```sh
cmake -S . -B build \
  -DINKHIBIT_BUILD_HARDWARE=ON \
  -DBUILD_TESTING=ON &&
cmake --build build --parallel 2 &&
ctest --test-dir build --output-on-failure
```

Two build jobs suit the Zero 2 W's 512 MB RAM; use `--parallel 1` if memory is
tight. Files that include the large `httplib.h` header need the most memory; if
the build is killed or the Pi stops responding, rerun it with `--parallel 1`. Set `-DBUILD_TESTING=OFF` to omit test targets and compile checks.

`cmake -S . -B build` alone only configures the project. Hardware support defaults
to OFF in a fresh build directory; subsequent configurations reuse cached
settings unless explicitly overridden. Building and running CTest do not refresh
the panel.

### Run the physical smoke test

After a successful build, view the usage text without accessing the hardware:

```sh
./build/inkhibit-display-test --help
```

Perform one physical update:

```sh
sudo ./build/inkhibit-display-test
```

Expected result in landscape orientation:

- Bars from left to right: **black, white, yellow, red, blue, green**.
- A black outer border and white inner border.
- A white square containing an upright black **L** in the upper-left corner.

Flickering during the e-ink refresh is normal. On successful shutdown, the
program prints:

```text
Update complete. Panel slept and resources were released.
```

An immediate second invocation of `inkhibit-display-test` should report
`Display cooldown active` and exit without updating the panel. Allow at least
**180 seconds after successful shutdown** before another refresh. During an
update, SIGINT/SIGTERM requests allow the panel operation and cleanup to finish
before the program exits.

## Display an image or save a preview

After a hardware-enabled build on the Pi, display a JPEG or PNG from the
repository root. Run one of these commands:

```sh
# Floyd–Steinberg dithering is the default.
sudo ./build/inkhibit-display painting.jpg

# Use nearest-color conversion instead.
sudo ./build/inkhibit-display --dither nearest painting.png
```

If a cooldown is active, `inkhibit-display` reports the remaining time, waits
automatically, and checks again before refreshing. Press **Ctrl+C** while
waiting to cancel the pending update. If a refresh has already started, the
program lets the panel operation and cleanup finish before exiting.

Both commands fit the image inside the 600 × 400 landscape canvas, preserving
its aspect ratio without upscaling. Margins are white, and transparent PNG
pixels are composited over white. JPEGs are rotated or mirrored according to
their EXIF orientation before fitting; missing or unusable orientation
metadata leaves the stored pixel order intact.

To compare methods without a display, use the build from
[Automated tests](#automated-tests-no-hardware-required):

```sh
./build-tests/inkhibit-preview painting.jpg dithered.ppm
./build-tests/inkhibit-preview --dither nearest painting.jpg nearest.ppm
```

On the Pi, the hardware-enabled build also provides `./build/inkhibit-preview`.
Previewing needs no `sudo` and does not start a cooldown. The binary P6 PPM
uses RGB approximations of the six panel colors, so its colors may look
different from the panel's.

## Serve the web gallery

`inkhibit-server` serves the files in `web/` and answers `GET /api/health`
with `{"status":"ok"}`. It doesn't access the panel, so it needs no `sudo`.
From the repository root:

```sh
./build/inkhibit-server          # on the Pi
./build-tests/inkhibit-server    # on the development machine
```

On startup it lists addresses you can open, for example:

```text
Serving web on port 8080 (all network interfaces):
  http://bippy.local:8080/
  http://192.168.1.42:8080/
  http://127.0.0.1:8080/
Press Ctrl+C to stop.
```

Open the `.local` hostname from another device on the same network. Some
Android devices and some routers don't support `.local` names; use the
listed IP address instead. Press **Ctrl+C**, or send SIGTERM, to stop the
server.

Options:

| Option | Default | Meaning |
| --- | --- | --- |
| `--bind ADDRESS` | `0.0.0.0` | Address to listen on. `0.0.0.0` accepts connections on every network interface. |
| `--port PORT` | `8080` | TCP port, 1–65535. |
| `--web-root DIR` | `web` | Directory to serve. Relative paths are resolved from the current directory. |
| `--album-root DIR` | Disabled | Enable the persistent album API using this directory, which must be outside the web root. On hardware builds, also rotates the album on the panel. |

**Run Inkhibit only on a trusted home LAN.** The Pi service uses
[PIN access](#set-up-or-reset-the-pin). A manual run without auth options
is read-only. Use `--bind 127.0.0.1` to accept
connections from the Pi itself only. Files are served only from inside the web
root: `..` paths and symlinks that point outside it are refused. A second
server cannot start on a port that is already in use.

For a permanent Pi setup, use the [systemd service](#run-on-boot-with-systemd)
instead of leaving an SSH session open.

### Run on boot with systemd

On Raspberry Pi OS, [enable SPI](#build-and-test-on-the-raspberry-pi) and check that
`/dev/gpiochip0` and `/dev/spidev0.0` are available to the `gpio` and `spi` groups
respectively. Stop any manually started Inkhibit server or display CLI before
switching to the service. From the repository root:

```bash
bash scripts/build-test-pi.sh
sudo bash scripts/install-pi.sh
sudo systemctl enable --now inkhibit
sudo journalctl -u inkhibit -n 40 --no-pager
```

The service runs as the non-root `inkhibit` account and serves the PIN-protected
gallery on port 8080. **Enable it only on a trusted LAN.**
Open `http://<pi-hostname>.local:8080/` or an address listed in the journal.
If the Pi's address changes after startup, restart the service so it picks up
the new address for the album API.

The installer copies the binary and browser files into a release directory
under `/opt/inkhibit/releases` and points `/opt/inkhibit/current` at it. The
service doesn't use the checkout. `StateDirectory=inkhibit` gives the service
account ownership of `/var/lib/inkhibit`, including existing album and display
state when migrating from a manual setup. Don't delete or replace this
directory: it holds the album, rotation settings, and the panel cooldown.

To install a new local build, build it first, then run
`sudo systemctl stop inkhibit`, rerun the installer, and run
`sudo systemctl start inkhibit`. Updates are manual. A stop cancels a pending
cooldown wait and gives an active refresh up to five minutes to finish.

On the Pi, verify that rebooting brings back the gallery and saved interval.
After unlocking, queue **Next** during a hardware cooldown and stop the service. The
panel should stay unchanged. Use `journalctl -u inkhibit` to check for device
permission or shutdown errors.

To uninstall the service and its installed releases, run:

```bash
sudo bash scripts/uninstall-pi.sh
```

This stops the service, disables it at boot, and removes `/opt/inkhibit`.
It keeps `/var/lib/inkhibit`, the `inkhibit` service account, and the source
checkout, so a later reinstall can reuse your album, settings, and cooldown
state.

### Set up or reset the PIN

On first boot, open `http://<pi-hostname>.local:8080/`, choose a PIN of 4–12
digits, and confirm it. The first person who finishes setup claims the frame.
Do this promptly on a network you trust. Future visits prompt for the PIN once
per page load or tab, not once per action. Use the on-screen keypad or type
with a physical keyboard. Until you unlock, the server does
not serve photos, album data, or frame status. **Lock** ends your tab's access,
and an unlock expires after one hour. No cookies or remembered login are used.

This is a guard against casual access, not network encryption. Someone who can
intercept your HTTP traffic can copy the PIN or temporary session. Don't reuse
a PIN from another device, expose the server to the internet, or make it
reachable from guest Wi-Fi.

If you forgot the PIN or someone set it before you, reset it from the Pi
terminal or over SSH:

```sh
sudo systemctl stop inkhibit
sudo -u inkhibit /opt/inkhibit/current/inkhibit-server --reset-pin /var/lib/inkhibit/auth
sudo systemctl start inkhibit
```

Open the page again and choose a new PIN. The reset revokes access without
erasing photos, rotation settings, or the hardware cooldown. Inkhibit stores
an Argon2id hash in its private auth directory, not the PIN itself.

For a hardware-free test, run the following and open <http://127.0.0.1:8080>:

```sh
./build-tests/inkhibit-server --bind 127.0.0.1 --album-root ./build-tests/dev-album \
  --pin-dir ./build-tests/dev-pin
```

### Enable admin sign-in

The earlier HTTPS account mode remains available as an alternative. It
allows guests to view the Frame and Gallery, with admin sign-in for writes.
An existing systemd override for HTTPS stays in place when upgrading. PIN mode
does not silently replace an existing HTTPS password or account.

1. Use `sudo systemctl edit inkhibit` to bind the backend to loopback and set
   the exact HTTPS address you will open in the browser:

   ```ini
   [Service]
   ExecStart=
   ExecStart=/opt/inkhibit/current/inkhibit-server --bind 127.0.0.1 --web-root /opt/inkhibit/current/web --album-root /var/lib/inkhibit/album --auth-dir /var/lib/inkhibit/auth --auth-origin https://bippy.local
   ```

2. Configure an HTTPS reverse proxy **on the same Pi**. For example, in the
   Caddyfile (replace `bippy.local` in both configurations if needed):

   ```caddyfile
   https://bippy.local {
       tls internal
       reverse_proxy 127.0.0.1:8080 {
           header_up X-Forwarded-Proto https
       }
   }
   ```

   Only set that upstream header on the HTTPS listener; let HTTP redirect to
   HTTPS. Preserve the browser's `Host` and `Origin` headers. Trust the proxy's
   local CA certificate on each device from which you plan to browse the HTTPS
   site, including your phone. Don't bypass certificate warnings or expose the
   proxy or backend to the internet.

3. Reload the proxy, then `sudo systemctl restart inkhibit`. Open
   `https://bippy.local` and choose **Set up account** in the header. Pick a
   display name, username, and password of at least 12 characters. Setup
   signs you in automatically. The next time, use **Sign in** with that
   username and password.

   **Set up the account promptly on a trusted LAN.** Until an account exists,
   anyone who can reach the configured HTTPS address can claim it. An existing
   password-only installation still uses **Sign in** with its original password
   and does not reopen setup.

**Remember me** keeps the browser signed in for 30 days, including after a
service restart. Without it, the session ends when the browser discards its
session cookies, when the service restarts, or after 24 hours, whichever comes
first. **Sign out** revokes the current session without closing the gallery.

If you forget the password, change it from the Pi terminal as the service
account, then restart Inkhibit to revoke existing sign-ins:

```sh
sudo systemctl stop inkhibit
sudo -u inkhibit /opt/inkhibit/current/inkhibit-server --set-password /var/lib/inkhibit/auth
sudo systemctl start inkhibit
```

The auth directory must be private and outside the web root. Inkhibit creates
it if missing and stores an Argon2id password hash, not the password.

For a local hardware-free build, use the same flags with a private directory
owned by the user running the server, and point a local HTTPS proxy at its
loopback port. The plain HTTP address is read-only.

### Persistent album API

Album mode is optional. **On a Pi hardware build, it also drives the panel:**
uploading images to the album makes them appear on the frame (see
[Timed album rotation](#timed-album-rotation)). Development-machine builds have
no panel support and only store images. Run from the repository root, using a
private directory writable by the server account:

```sh
./build/inkhibit-server --bind 127.0.0.1 --port 8081 \
  --album-root ./build/dev-album
```

On a development machine, substitute `./build-tests/inkhibit-server` and an
album directory under `build-tests/`. Relative paths are resolved from the
current working directory. The server creates missing album directories but
rejects the web root itself and album directories beneath it, including through
symlinks. Do not place a static `api/` directory inside the web root, because
static GET files are checked before API handlers.

In PIN mode, all album and frame reads and writes require a valid
`Authorization: Bearer …` header returned by PIN setup or login. The server
does not accept a cookie or query parameter in its place. In optional HTTPS
account mode, guest reads remain available and changes require an admin session.
There is no album quota. The bind address is not
restricted when only `--album-root` is supplied; use
`--bind 127.0.0.1` for local testing and do not expose this API to the internet.
Open an address printed by the server, such as `http://bippy.local:8080/`,
the Pi's IPv4 address, or `127.0.0.1` when browsing on the same machine.
Album routes check the Host header against the hostname and IPv4 addresses
discovered at startup, with the configured port. `localhost` is not an alias
for `127.0.0.1` here. Restart the server if its addresses change. The Host
check is not authentication: a network client can set the header itself.
Admin writes also require `X-Inkhibit-Admin: 1` and the configured `Origin`;
frame commands retain their existing `X-Inkhibit-Frame: 1` header.

| Request | Successful response |
| --- | --- |
| `POST /api/album` | `201 Created`, `{"id":"1"}` |
| `GET /api/album` | `200 OK`, `{"images":["1","2"]}` in numeric insertion order |
| `GET /api/album/1` | `200 OK`, original stored PNG bytes (`image/png`) |
| `DELETE /api/album/1` | `204 No Content`, empty body |

Uploads are raw PNG bytes (not multipart form data), with exactly one
`Content-Type: image/png` header. Images must decode to **600 × 400** and be
at most **2 MiB**. They need not use the six-color palette; storage does not
resize, dither, or modify their bytes. JPEG, HEIC, and PPM files must be converted
before upload. The body limit applies to the listener while album mode is on
and is enforced for fixed-length and chunked requests.

From another terminal **on the Pi**, with prepared `first.png` and `second.png`:

```sh
curl -i -H 'Content-Type: image/png' --data-binary @first.png \
  http://127.0.0.1:8081/api/album
curl -i -H 'Content-Type: image/png' --data-binary @second.png \
  http://127.0.0.1:8081/api/album
curl -fsS http://127.0.0.1:8081/api/album
```

Stop and restart the server with the same album directory, then list it again
to check persistence. Delete an image using an ID returned by the server:

```sh
curl -i -X DELETE http://127.0.0.1:8081/api/album/2
curl -fsS http://127.0.0.1:8081/api/album
```

IDs are JSON strings to preserve 64-bit precision in browsers. They are
positive decimal integers without leading zeros and are not reused after
deletion. Repeating a successful delete returns `404`; malformed or overflowing
IDs return `400`. Uploads return `400` for invalid images, `413` for oversized
bodies, `415` for unsupported content types, and `500` for storage failures.
Without `--album-root`, these API routes return `404`.

Use only one server/store instance per album directory. Threads can share that
instance, but separate processes are not coordinated. Files are published using
temporary-file renames so partial PNG writes are not listed; sudden power-loss
durability is not guaranteed. Do not manually edit the `.next-id` counter.

### Timed album rotation

On a Pi hardware build, `inkhibit-server --album-root DIR` runs a background
worker that shows the album on the panel:

- **First start** shows the first image as soon as the hardware cooldown
  permits. The default and minimum interval are **3 minutes**. Automatic
  changes are scheduled from the previous refresh's completion.
- **Restarts resume** the saved order and deadline instead of refreshing
  again. If the deadline passed while the server was stopped, the frame
  advances **once**, not once per missed interval.
- **An empty album** leaves the panel unchanged. **A single image** is shown
  once and is not refreshed again, including after restarts; the e-ink panel
  keeps it without power.
- **Uploads** wake the worker, so the first image in an empty album appears
  without waiting. New images join the rotation in upload order.
- **Deleting the image on screen** leaves it displayed until the next
  scheduled change. If you empty the album and then upload a replacement,
  it is eligible right away, subject to the cooldown.
- **Ctrl+C or SIGTERM** cancels a pending cooldown wait, but a refresh already
  in progress always finishes, followed by panel sleep, before the server exits.

Under **Your frame**, the gallery shows the last successfully displayed image
and the next scheduled change. **Next** and **Previous** request a real panel
update through the worker. **Previous** is available only when an earlier image
is still in the album. A pending request can wait for the hardware cooldown;
it does not interrupt or bypass a refresh. Gallery selection and the separate
browser preview slideshow do not send frame commands.
A queued photo deleted during cooldown is skipped rather than refreshed.
The **Panel** badge shows whether the display is ready, cooling down, queued,
or refreshing. Its countdown comes from the hardware guard and is separate
from the next automatic change. A recovery countdown starts on the next
refresh attempt, not when the browser reads status.
Choose **Cancel pending change** while the frame is waiting for cooldown to
leave the panel unchanged and restart the automatic countdown. Cancellation
does not reset the hardware cooldown and is unavailable once a refresh starts.

Save an interval in minutes, hours, days, or 30-day months. Changing a saved
interval starts a new countdown from when the worker applies it. Existing
saved intervals are preserved until changed. If a deadline would exceed the
clock's range, automatic rotation pauses, but **Next** and **Previous** still
work when available. Saving a normal interval restores automatic rotation.
If the frame is busy, the latest interval save is queued and applied after
the current update ends, including when the update is cancelled.

**Shuffle** mixes the upcoming photos and future cycles. Turning it off puts
the remaining photos back in album order without replaying photos already
used in the cycle. **Reshuffle upcoming** mixes only the current queue and
requires shuffle to be on with at least two photos remaining. The mode and
queue survive a restart. Neither control changes display history, triggers a
refresh, or resets the automatic countdown or hardware cooldown. If a frame
update is pending, the queue change waits until that update ends.

**Edit** in the Gallery sets the album order. Drag a photo by holding it;
on a touch screen, press and hold the photo first. **Move up** and **Move
down** work with a keyboard. The order changes only on **Save**. The **×** in
a photo's corner removes it from the album as soon as you confirm; **Cancel**
does not bring it back. With
shuffle off, the photos still upcoming in this cycle follow the new order and
photos already shown are not replayed; later cycles use the full order. With
shuffle on, the shuffled queue is kept and the order applies once shuffle is
turned off. Saving never refreshes the panel, changes history, or resets
either countdown, and the order survives a restart. If a photo is uploaded or
removed elsewhere while you edit, the save is refused so you can start again
from the latest album.

The hardware build exposes `GET /api/frame` and
`POST /api/frame/{next,previous,interval,shuffle,reshuffle,cancel}` when album mode is enabled,
plus `GET` and `POST /api/frame/order`.
Status includes `phase` (`idle`, `preparing`, `cooldown`, or `refreshing`),
`canCancel`, `intervalPending`, `shuffle`, `shufflePending`, `canReshuffle`,
and `orderPending`.
The advisory hardware status is reported
as `panel` (`ready`, `cooldown`, `recovery`, or `unknown`) with
`cooldownRemainingMs` when a cooldown deadline is known.
Commands require `X-Inkhibit-Frame: 1`; the interval body is a decimal count
of seconds. The shuffle body is `on` or `off`; reshuffle needs no body.
`GET /api/frame/order` returns `{"images":[...],"pending":false}` with string
IDs in album order. The order body is the same IDs, comma-separated, and must
include every image exactly once; otherwise the server returns `409`.
When automatic rotation is paused, frame status reports
`manualOnly: true` and `nextChange: null`. `202 Accepted` means the worker
queued the request, not that it has finished; `409 Conflict` means the action was
unavailable. These endpoints are for trusted-LAN use only.

Display or storage errors are logged as `inkhibit-server: Rotation:
...` and retried after five seconds. A refresh that completed is never
repeated because saving its result failed.

Rotation state is saved in `DIR/.rotation-state`, a versioned text file
replaced atomically. Do not edit it while the server is running. A malformed
file is reported and left untouched rather than overwritten.

**The server account must be able to write `/var/lib/inkhibit/`**, which holds
the display lock and cooldown state shared with `inkhibit-display`. If earlier
`sudo` runs created those files as root, the worker logs a permission error
every five seconds and never refreshes. For manual testing, give your account ownership without
deleting the files, so the cooldown is preserved:

```sh
sudo mkdir -p /var/lib/inkhibit/album
sudo chown "$(id -un):$(id -gn)" /var/lib/inkhibit /var/lib/inkhibit/album
sudo chown "$(id -un):$(id -gn)" /var/lib/inkhibit/display.lock \
  /var/lib/inkhibit/display.state   # only if these files already exist
```

Then run the server without `sudo`:

```sh
./build/inkhibit-server --album-root /var/lib/inkhibit/album
```

Open a printed address on your trusted LAN, prepare an image in the browser,
and click **Add to gallery**. The systemd service manages its own state
directory permissions; don't change them to run a separate manual server.
Avoid running `inkhibit-display` while the server is rotating. They share the
same lock, so they never refresh at the same time. However, whichever starts
second is refused: `inkhibit-display` exits with an error, and the worker logs
it and retries after five seconds. A manual refresh also starts the cooldown
the worker waits for, and the next rotation replaces the manual image.

## GPIO ownership and persistent state

GPIO numbers below use BCM numbering:

| Signal | GPIO | Owner |
| --- | --- | --- |
| RST | 17 | Adapter output |
| DC | 25 | Adapter output |
| PWR | 18 | Adapter output |
| BUSY | 24 | Adapter input; LOW means busy, HIGH means ready |
| CE0 / CS | 8 | Kernel SPI driver |
| MOSI / SCLK | 10 / 11 | SPI peripheral |

**The kernel controls CE0 around SPI transfers.** The adapter leaves GPIO 8
unclaimed and treats the vendor's manual CS writes as no-ops. On the validated
Pi configuration, `gpioinfo` reports GPIO 8 with consumer `spi0 CS0`; this is
expected. Trying to claim that line as an ordinary output caused the original
`GPIO busy (lgpio error -79)` failure.

Sessions use `/var/lib/inkhibit/` by default:

- `display.lock`: a nonblocking exclusive `flock` prevents concurrent sessions.
- `display.state`: a boot-ID-tagged active/idle record and boot-clock deadline,
  persisted through an atomic file replacement.

An unfinished session, invalid state record, or changed boot ID records a
**180-second recovery cooldown** before any hardware initialization.
Subsequent attempts observe the same deadline rather than restarting it. State
timestamps are parsed strictly with `std::from_chars`, including rejection of
negative values. Oversized or nonregular state files are rejected before
hardware initialization.

With no saved state, the guard rejects updates until system uptime reaches
180 seconds. The image command waits automatically; if the pattern test
reports a cooldown, retry it after the reported wait. Preserve the state
directory between runs so the cooldown remains effective across separate
invocations.
