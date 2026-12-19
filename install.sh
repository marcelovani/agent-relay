#!/usr/bin/env bash
# Installs the agent relay for Claude Code and Codex on this machine:
#   1. links skills/agent-relay and skills/relay-chat into both agents' skill folders;
#   2. writes ~/.config/agent-relay/config.json (chats folder, your name, and the path to relay.mjs).
# Safe to re-run, also through the installed link. A real folder already at a
# skill path is moved to ~/.config/agent-relay/backups; an old link is replaced.
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: install.sh [--chats-dir DIR] [--name NAME] [--channel release|main]
       install.sh --update

  --chats-dir DIR   where transcripts are saved (default: ~/agent-relay/chats,
                    or the value already in the config file)
  --name NAME       your name in transcripts (default: git config user.name)
  --channel CH      release: use the newest release and move to new ones by
                    itself, once a day (default for a new install).
                    main: follow whatever this clone has checked out; never
                    move it (kept for an install from before channels).
  --update          move to the newest release now, then exit
EOF
}

# -P: when run through the installed link, link to the real folder, not to the link.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
config_dir="$HOME/.config/agent-relay"
config="$config_dir/config.json"
chats_dir=""
name=""
channel=""

while [ $# -gt 0 ]; do
  case "$1" in
    --chats-dir) chats_dir="${2:?--chats-dir needs a folder}"; shift 2 ;;
    --name) name="${2:?--name needs a value}"; shift 2 ;;
    --channel) channel="${2:?--channel needs release or main}"; shift 2 ;;
    --update) exec node "$here/relay.mjs" --update ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node 20 or later, then re-run." >&2
  exit 1
fi
major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 20 ]; then
  echo "Node $major found; the relay needs Node 20 or later." >&2
  exit 1
fi
for cli in claude codex; do
  command -v "$cli" >/dev/null 2>&1 || echo "Warning: '$cli' is not on PATH. The relay needs both CLIs, signed in." >&2
done

# Keep earlier choices on a re-run unless new ones are given.
read_config() {
  # shellcheck disable=SC2016 # the quoted text is JavaScript, not shell
  CONFIG="$config" KEY="$1" node -e '
    try {
      process.stdout.write(JSON.parse(require("fs").readFileSync(process.env.CONFIG, "utf8"))[process.env.KEY] || "");
    } catch {
      console.error(`The config at ${process.env.CONFIG} is not valid JSON. Fix or delete it, then re-run.`);
      process.exit(1);
    }'
}
# set -e doesn't stop on a failed substitution inside `||`, hence the explicit exits.
if [ -f "$config" ]; then
  if [ -z "$chats_dir" ]; then chats_dir="$(read_config chatsDir)" || exit 1; fi
  if [ -z "$name" ]; then name="$(read_config developer)" || exit 1; fi
  # An install from before channels has none: keep it on its branch.
  if [ -z "$channel" ]; then channel="$(read_config channel)" || exit 1; channel="${channel:-main}"; fi
fi
[ -n "$channel" ] || channel="release"
case "$channel" in release|main) ;; *) echo "--channel must be release or main" >&2; exit 2 ;; esac
[ -n "$chats_dir" ] || chats_dir="$HOME/agent-relay/chats"
[ -n "$name" ] || name="$(git config user.name 2>/dev/null || true)"
[ -n "$name" ] || name="${USER:-Developer}"

# Transcripts are private: a new chats folder is readable by you only.
if [ ! -d "$chats_dir" ]; then mkdir -p "$chats_dir" && chmod 700 "$chats_dir"; fi
mkdir -p "$config_dir"
chats_dir="$(cd "$chats_dir" && pwd)"
# Merge into the existing config, so keys set by hand (such as presets) survive a re-run.
CHATS_DIR="$chats_dir" DEVELOPER="$name" RELAY="$here/relay.mjs" CHANNEL="$channel" node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const config = { ...saved, chatsDir: process.env.CHATS_DIR, developer: process.env.DEVELOPER,
    relayPath: process.env.RELAY, channel: process.env.CHANNEL };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
' "$config"
echo "Config: $config (chats in $chats_dir, name $name, channel $channel)"

# The release channel starts on the newest release; later ones arrive by themselves.
if [ "$channel" = "release" ]; then node "$here/relay.mjs" --update; fi


# Backups go outside the skills folders, where they would load as a second copy of the skill.
backup_dir="$config_dir/backups"

link_skill() {
  local source="$1" target="$2"
  mkdir -p "$(dirname "$target")"
  # Already this folder (for example a copy installed there by `npx skills add`): leave it.
  if [ -d "$target" ] && [ "$(cd "$target" && pwd -P)" = "$source" ]; then
    echo "$target is already this folder; left as it is"
    return
  fi
  if [ -L "$target" ]; then
    rm "$target"
  elif [ -e "$target" ]; then
    local agent base backup n=2
    agent="$(basename "$(dirname "$(dirname "$target")")")"
    base="$backup_dir/agent-relay-from-${agent#.}-$(date +%Y%m%d%H%M%S)"
    backup="$base"
    while [ -e "$backup" ]; do backup="$base-$n"; n=$((n + 1)); done
    mkdir -p "$backup_dir"
    mv "$target" "$backup"
    echo "Moved the existing $target to $backup"
  fi
  ln -s "$source" "$target"
  echo "Linked $target -> $source"
}

link_skill "$here/skills/agent-relay" "$HOME/.agents/skills/agent-relay"
link_skill "$here/skills/agent-relay" "$HOME/.claude/skills/agent-relay"
link_skill "$here/skills/relay-chat" "$HOME/.agents/skills/relay-chat"
link_skill "$here/skills/relay-chat" "$HOME/.claude/skills/relay-chat"

echo "Done. Start a new Claude Code or Codex session, then try: ask Codex what it thinks of <something>."
