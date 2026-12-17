#!/usr/bin/env bash
# Puts my own Herdr files into ~/.config/herdr-app. They are copies, not links: Herdr only
# hot-reloads real files. Edit them in the app's folder and run ./save.sh to bring the repo up to
# date, or edit the repo and run this again.
#
# Only what is mine is in here: layouts, themes, mods, keys, settings and programs. The Mac has its
# own shortcuts, built around cmd, in keys.mac.json; it is installed as keys.json there.
# Herdr's own
# files and the ones it writes (view.json, shared.json, the .d.ts files) stay where they are.
# Herdr itself is installed separately, and has to have started once so the folder exists.
set -euo pipefail

repository="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
target="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
today="$(date +%Y%m%d-%H%M%S)"

keys="keys.json"
if [ "$(uname)" = "Darwin" ]; then keys="keys.mac.json"; fi

mkdir -p "$target"

# Copies a file of the repo to its place in the app folder, keeping a backup of what was there.
install_file() {
  local file="$1" installed_as="$2"
  local source="$repository/$file"
  local destination="$target/$installed_as"
  mkdir -p "$(dirname "$destination")"

  # A link from an earlier version of this script is replaced by a real file.
  if [ -L "$destination" ]; then rm "$destination"; fi

  if [ -f "$destination" ]; then
    if cmp -s "$source" "$destination"; then return; fi
    mv "$destination" "$destination.backup-$today"
    echo "kept your old $installed_as as $installed_as.backup-$today"
  fi

  cp -p "$source" "$destination"
  echo "copied $file"
}

while IFS= read -r file; do
  install_file "$file" "$file"
done < <(cd "$repository" && find layouts themes mods settings.json programs.json -type f | sort)

install_file "$keys" keys.json

# On a Mac the system monitor needs macmon for the graphics load and the temperatures.
if [ "$(uname)" = "Darwin" ] && command -v brew >/dev/null && ! command -v macmon >/dev/null; then
  echo "installing macmon for the system monitor"
  brew install --quiet macmon
fi

echo "done. Switch to the office layout with: herdr-app do layout.switch '{\"name\":\"office\"}'"
