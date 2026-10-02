# session-hub

Claude Code の mod（Function Hooks）。`~/.claude/mods/session-hub/` に置かれ、`claude/settings.json` の
`env.CLAUDE_CODE_PLUGIN_DIRS` が読み込む（`install.sh` が配置する）。

- **`/sessions`**: 他セッションの一覧ペイン。セッション起動時に自動で開く(閉じたら `/sessions` で開き直す)。
  - 元データは `claude agents --json`（生きているセッション・名前・種類）と
    `~/.claude/agent-status/*.json`（状態。`claude/agent-status.sh` が書く）。
  - プロジェクト（cwd のリポジトリ名、worktree は親にまとめる）ごとに最大 5 件、更新が新しい順。
  - 止まっているセッションの名前は押すと `/resume`。バックグラウンドで動いているものは
    `/resume` できない（別プロジェクトも見つからない）ので、表示だけ。
- **バンド（AbovePrompt）**: ペインが出ていないあいだ `Sessions` ボタンを出し、押すとペインを開く（狭い端末でも表示される）。5 時間 / 1 週間制限に達したときは、続けて確認つきの `/limit-reset` 案内を出す。
  A（リセット権）と B（週の枠を使った 5h リセット）はどちらも `/limit-reset` で、どちらが動くかは
  Claude Code 側が決める。mod は案内の文言を変えるだけ。

## 開発

型は `.claude-plugin/types/`（エンジンが生成。git 管理外）にある。

```
claude plugin validate claude/mods/session-hub
claude plugin test claude/mods/session-hub
```

詳しい背景は [`features/src/macha-features/README.md`](../../../features/src/macha-features/README.md) の
「他セッションの状態表示」を参照。
