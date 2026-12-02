#!/bin/sh
set -eu

project=$(CDPATH= cd "$(dirname "$0")/.." && pwd -P)
update=false
if [ "${1:-}" = "--update" ]; then
  update=true
  shift
fi
if [ "$#" -gt 1 ]; then
  printf '%s\n' 'Usage: scripts/install.sh [--update] [skills-directory]' >&2
  exit 2
fi

destination=${1:-"${CODEX_HOME:-"$HOME/.codex"}/skills"}
mkdir -p "$destination"
destination=$(CDPATH= cd "$destination" && pwd -P)
changed=""
for name in demo-video demo-video-profile; do
  source="$project/skills/$name"
  target="$destination/$name"
  if [ -d "$target" ] && [ ! -L "$target" ] && diff -qr "$source" "$target" >/dev/null; then
    continue
  fi
  if { [ -e "$target" ] || [ -L "$target" ]; } && [ "$update" = false ]; then
    printf 'A different installation exists at %s. Use --update to back it up and replace it.\n' "$target" >&2
    exit 1
  fi
  changed="$changed $name"
done

if [ -z "$changed" ]; then
  printf 'Demo Video skills are installed in %s\n' "$destination"
  exit 0
fi

staging=$(mktemp -d "$destination/.demo-video-install.XXXXXXXX")
cleanup() {
  rm -rf "$staging"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

for name in $changed; do
  cp -R "$project/skills/$name" "$staging/$name"
done

backup=""
for name in $changed; do
  target="$destination/$name"
  if [ -e "$target" ] || [ -L "$target" ]; then
    if [ -z "$backup" ]; then
      backup=$(mktemp -d "$(dirname "$destination")/.demo-video-backup.XXXXXXXX")
      printf 'Previous installation backup: %s\n' "$backup"
    fi
    mv "$target" "$backup/$name"
  fi
  if ! mv "$staging/$name" "$target"; then
    if [ -n "$backup" ] && { [ -e "$backup/$name" ] || [ -L "$backup/$name" ]; }; then
      mv "$backup/$name" "$target"
    fi
    exit 1
  fi
done
printf 'Installed Demo Video skills in %s\n' "$destination"
