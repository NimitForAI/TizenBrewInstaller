#!/bin/bash
# TBINSTALLER-1: .app entry point. Starts the installer service, which opens the UI in the browser.
# If it is already running, the service sees the busy port, reopens the UI and exits.
DIR="$(cd "$(dirname "$0")" && pwd)"
export TBI_IDLE_EXIT=1
exec "$DIR/tizenbrew-installer" >>"$HOME/Library/Logs/TizenBrewInstaller.log" 2>&1
