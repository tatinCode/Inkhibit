#!/usr/bin/env bash
set -euo pipefail

die() {
    printf '%s\n' "$*" >&2
    exit 1
}

[[ $# -eq 0 ]] || die "Usage: sudo bash scripts/uninstall-pi.sh"
[[ $EUID -eq 0 ]] || die "Run with sudo: sudo bash scripts/uninstall-pi.sh"

unit=/etc/systemd/system/inkhibit.service
if [[ -e "$unit" || -L "$unit" ]]; then
    # Wait for the service to stop before removing the executable or web files.
    systemctl stop inkhibit.service
    systemctl disable inkhibit.service
    rm -- "$unit"
else
    state=$(systemctl show --property=ActiveState --value inkhibit.service)
    case "$state" in
        inactive|failed) ;;
        *) die "Inkhibit is still running. Stop it before uninstalling." ;;
    esac
fi

systemctl daemon-reload
rm -rf --one-file-system -- /opt/inkhibit

printf '%s\n' "Uninstalled Inkhibit." \
    "Kept /var/lib/inkhibit and the inkhibit service account for reinstalling."
