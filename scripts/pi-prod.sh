#!/usr/bin/env bash
cmake --build build --target inkhibit-server --parallel 1 &&
sudo systemctl stop inkhibit &&
sudo bash scripts/install-pi.sh &&
sudo systemctl enable --now inkhibit
