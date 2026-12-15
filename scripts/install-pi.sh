#!/usr/bin/env bash
set -euo pipefail

die() {
    printf '%s\n' "$*" >&2
    exit 1
}

[[ $EUID -eq 0 ]] || die "Run with sudo: sudo bash scripts/install-pi.sh"
[[ $# -le 1 ]] || die "Usage: sudo bash scripts/install-pi.sh [build-directory]"

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
build_dir=${1:-"$repo/build"}
server=$build_dir/inkhibit-server
[[ -x "$server" ]] || die "Build the hardware server first: bash scripts/build-test-pi.sh"
if ! dependencies=$(readelf -d -- "$server") || [[ $dependencies != *'[liblgpio.so'* ]]; then
    die "Expected an inkhibit-server linked to liblgpio. Build with INKHIBIT_BUILD_HARDWARE=ON."
fi

for group in gpio spi; do
    getent group "$group" >/dev/null || die "Missing Raspberry Pi device group: $group"
done

state=$(systemctl show --property=ActiveState --value inkhibit.service)
case "$state" in
    inactive|failed) ;;
    *) die "Stop Inkhibit first: sudo systemctl stop inkhibit" ;;
esac

if ! id inkhibit >/dev/null 2>&1; then
    useradd --system --user-group --home-dir /var/lib/inkhibit \
        --shell /usr/sbin/nologin inkhibit
fi
[[ $(id -u inkhibit) -ne 0 && $(id -gn inkhibit) == inkhibit ]] \
    || die "The inkhibit account must be non-root with primary group inkhibit."

prefix=/opt/inkhibit
install -d -m 0755 "$prefix" "$prefix/releases"
release=$(mktemp -d "$prefix/releases/local.XXXXXXXX")
trap 'rm -rf -- "$release"' EXIT
install -m 0755 "$server" "$release/inkhibit-server"
install -d -m 0755 "$release/web"
install -m 0644 "$repo/web/"{index.html,app.js,styles.css} "$release/web/"
chmod 0755 "$release"

install -m 0644 "$repo/packaging/inkhibit.service" /etc/systemd/system/inkhibit.service
ln -s "releases/${release##*/}" "$release/current-link"
mv -Tf "$release/current-link" "$prefix/current"
trap - EXIT
systemctl daemon-reload

printf '%s\n' "Installed $release. Saved data was not changed." \
    "On a trusted LAN, start Inkhibit with: sudo systemctl enable --now inkhibit" \
    "Open http://$(hostname -s).local:8080/ and choose Set up PIN on the first visit."

if [[ -n $(systemctl show --property=DropInPaths --value inkhibit.service) ]]; then
    printf '%s\n' "Existing systemd overrides were kept. They may override the new PIN-mode defaults."
fi
