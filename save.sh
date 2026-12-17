#!/usr/bin/env bash
# Copies the files of this repo back from ~/.config/herdr-app, after editing them there. A new file
# of mine (another mod, a theme) has to be copied into the repo by hand once; after that it is
# kept up to date here. On a Mac the app's keys.json is saved as keys.mac.json, so the Mac's
# shortcuts never replace the Linux ones.
set -euo pipefail

repository="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

keys="keys.json"
if [ "$(uname)" = "Darwin" ]; then keys="keys.mac.json"; fi

# Copies a file from the app folder over its copy in the repo.
save_file() {
  local installed_as="$1" file="$2"
  if [ ! -f "$source/$installed_as" ]; then
    echo "missing in the app folder: $installed_as"
    return
  fi
  if cmp -s "$source/$installed_as" "$repository/$file"; then return; fi
  cp -p "$source/$installed_as" "$repository/$file"
  echo "saved $file"
}

while IFS= read -r file; do
  save_file "$file" "$file"
done < <(cd "$repository" && find layouts themes mods settings.json programs.json -type f | sort)

save_file keys.json "$keys"

git -C "$repository" status --short
