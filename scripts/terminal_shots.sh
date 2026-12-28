#!/bin/bash
# Types commands into a real terminal window and photographs it.
# Usage: scripts/terminal_shots.sh FOLDER   (needs Xvfb, xterm, xdotool, ImageMagick)
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$1" && out=$(cd "$1" && pwd)
desk=$(mktemp -d)
mkdir "$desk/bin"
printf '#!/bin/sh\nexec node "%s/typescript/dist/cli.js" "$@"\n' "$root" > "$desk/bin/unmark-ts"
printf '#!/bin/sh\nPYTHONPATH="%s/python/src" exec python3 -m unmark "$@"\n' "$root" > "$desk/bin/unmark-py"
chmod +x "$desk"/bin/*
export PATH="$root/rust/target/release:$desk/bin:$PATH" PS1='$ ' DISPLAY=:97 LC_ALL=C.UTF-8
unset PROMPT_COMMAND

Xvfb :97 -screen 0 1500x900x24 >/dev/null 2>&1 &
trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$desk"' EXIT
for _ in $(seq 50); do xdotool getdisplaygeometry >/dev/null 2>&1 && break; sleep 0.1; done

# shoot NAME COMMAND...: a fresh window per picture, each command typed and run in turn.
shoot() {
  local name=$1; shift
  rm -rf "$desk/work" "$desk/done"; cp -r "$root/testdata/demo" "$desk/work"
  (cd "$desk" && exec xterm -u8 -fa 'DejaVu Sans Mono' -fs 12 -geometry 122x27 -bg '#12171f' -fg '#d7dde6' -e bash --norc --noprofile) &
  local terminal=$! window
  window=$(xdotool search --sync --onlyvisible --class xterm | head -1)
  xdotool windowfocus "$window" || true
  sleep 0.7
  local command
  for command in "$@"; do
    xdotool type --delay 15 -- "$command"; xdotool key Return; sleep 1.2
  done
  import -window "$window" "$out/$name.png"
  kill "$terminal"; wait "$terminal" 2>/dev/null || true
}

shoot terminal-1-clean 'echo "$RUNNER_NAME, $(uname -srm)"' 'unmark work' 'unmark -w work' 'unmark work'
shoot terminal-2-filter 'cat work/draft.md' 'unmark < work/draft.md'
shoot terminal-3-languages 'unmark work/draft.md' 'unmark-ts work/draft.md' 'unmark-py work/draft.md'
shoot terminal-4-photo "identify -format '%[EXIF:*]%c\n' work/photo.jpg" 'unmark -w work/photo.jpg' "identify -format '%[EXIF:*]%c\n' work/photo.jpg"
