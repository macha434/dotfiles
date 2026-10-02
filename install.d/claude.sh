#!/usr/bin/env bash
# Claude Code のユーザー設定を ~/.claude/ に配置する。
# Claude Code は自分が動いている環境のホームを見るため OS ごとの分岐は無い (vscode.sh と違う)。
# keybindings.json はモデルピッカーの enter を「このセッションのみ」にし、既定の書き戻しで配置元 (dotfiles リポジトリ側) が汚れるのを防ぐ (s キーは従来どおり)。

install_file "$DOTFILES_ROOT/claude/statusline-command.sh" \
             "$HOME/.claude/statusline-command.sh"
install_file "$DOTFILES_ROOT/claude/agent-status.sh" \
             "$HOME/.claude/agent-status.sh"
install_file "$DOTFILES_ROOT/claude/settings.json" \
             "$HOME/.claude/settings.json"
install_file "$DOTFILES_ROOT/claude/keybindings.json" \
             "$HOME/.claude/keybindings.json"
install_file "$DOTFILES_ROOT/claude/agents/vscode-keybind.md" \
             "$HOME/.claude/agents/vscode-keybind.md"

# mod は claude/mods/<名前>/ を ~/.claude/mods/<名前>/ に置く。読み込みは settings.json の
# env.CLAUDE_CODE_PLUGIN_DIRS。.claude-plugin/types はエンジンが生成するので配らない。
while IFS= read -r mod_file; do
    install_file "$mod_file" "$HOME/.claude/mods/${mod_file#"$DOTFILES_ROOT"/claude/mods/}"
done < <(find "$DOTFILES_ROOT/claude/mods" -type f ! -path '*/.claude-plugin/types/*' | sort)

if [ "${DRY_RUN:-0}" != 1 ] && ! command -v jq >/dev/null 2>&1; then
    warn "jq が無い。ステータスラインは値が入らずプレースホルダーのままになる"
fi
