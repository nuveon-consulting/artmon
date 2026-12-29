#!/usr/bin/env bash
# Install and verify the local artmon-desktop development tools.
# Prefers Homebrew for Node.js, npm, TypeScript, and GitVersion.
# Electron is installed with npm: the Homebrew electron cask is disabled
# because it does not pass the macOS Gatekeeper check.
# ART login uses an Electron window.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="${ROOT}/artmon-desktop"

log() {
  printf '%s\n' "$*"
}

fail() {
  printf 'setup-dev: %s\n' "$*" >&2
  exit 1
}

have() {
  command -v "$1" >/dev/null 2>&1
}

load_brew() {
  if have brew; then
    return
  fi
  if [[ -x /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
    return
  fi
  if [[ -x /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
    return
  fi
  fail "Homebrew is required. Install it from https://brew.sh and re-run this script."
}

brew_install_formula() {
  local formula="$1"
  if brew list --formula "${formula}" >/dev/null 2>&1; then
    log "${formula} is already installed via Homebrew."
    return
  fi
  log "Installing ${formula} with Homebrew..."
  brew install "${formula}"
}

require_cmd() {
  local cmd="$1"
  have "${cmd}" || fail "${cmd} is not available after setup."
}

install_electron() {
  if [[ -f "${DESKTOP_DIR}/package.json" ]]; then
    log "Installing artmon-desktop npm packages, including Electron..."
    (cd "${DESKTOP_DIR}" && npm install)
    return
  fi

  if have electron; then
    log "electron is already available on PATH."
    return
  fi

  log "artmon-desktop/package.json is not present yet."
  log "Installing Electron globally with npm so local development can start."
  npm install -g electron
}

verify() {
  require_cmd node
  require_cmd npm
  require_cmd tsc
  require_cmd gitversion
  require_cmd electron

  log
  log "Local development tools:"
  log "  node        $(node --version)"
  log "  npm         $(npm --version)"
  log "  tsc         $(tsc --version)"
  log "  gitversion  $(gitversion --version)"
  log "  electron    $(electron --version)"
}

main() {
  load_brew
  log "Using Homebrew at $(command -v brew)"

  brew_install_formula node
  brew_install_formula typescript
  brew_install_formula gitversion

  require_cmd node
  require_cmd npm
  require_cmd tsc
  require_cmd gitversion

  install_electron
  verify

  log
  log "Setup complete."
}

main "$@"
