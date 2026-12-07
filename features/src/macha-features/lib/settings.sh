# 起動毎に settings.json テンプレートを既存設定へマージし、statusLine を強制上書きする
#
#   $1 volume 側の設定ファイル
#   $2 $SHARE のテンプレート
#   $3 $SHARE の statusline スクリプト
#   $4 refreshInterval の秒数 (空なら付けない)
#
# 旧バージョンが volume に書いた agent-status の hook (配布を止めたスクリプトを指す) は、
# マージのたびに取り除く。ユーザー自身の hook は残す。
apply_json_config() {
    local dest=$1 template=$2 script=$3 refresh=$4
    [ -f "$template" ] || return 0
    [ -x "$script" ] || return 0

    local sl
    if [ -n "$refresh" ]; then
        sl=$(printf '{"type":"command","command":"%s","refreshInterval":%s}' "$script" "$refresh")
    else
        sl=$(printf '{"type":"command","command":"%s"}' "$script")
    fi

    if ! command -v jq >/dev/null 2>&1; then
        if [ ! -e "$dest" ]; then
            printf '{"statusLine":%s}\n' "$sl" > "$dest"
            echo "macha-features: jq が無いので $dest には statusLine しか当てられない" >&2
        fi
    else
        [ -s "$dest" ] || echo '{}' > "$dest"
        local tmp
        tmp=$(mktemp)
        if jq -s --argjson sl "$sl" '
                def is_stale: ((.command // "") | tostring | test("agent-status"));
                def strip_stale:
                    if type == "array" then
                        map(if type == "object" and (.hooks | type) == "array"
                            then .hooks |= map(select(is_stale | not))
                            else . end)
                        | map(select((type == "object" and (.hooks | type) == "array"
                                      and (.hooks | length) == 0) | not))
                    else . end;
                .[0] * .[1]
                | .statusLine = $sl
                | if (.hooks | type) == "object" then
                    .hooks |= (with_entries(.value |= strip_stale)
                              | with_entries(select((.value | type) != "array" or (.value | length) > 0)))
                    | if .hooks == {} then del(.hooks) else . end
                  else . end' \
             "$dest" "$template" > "$tmp" 2>/dev/null; then
            mv "$tmp" "$dest"
        else
            rm -f "$tmp"
            echo "macha-features: $dest が JSON として読めないので設定を当てない" >&2
            return 0
        fi
    fi
    chown "$uid:$gid" "$dest"
    chmod 600 "$dest"
}

# keybindings.json を $SHARE のテンプレートへの symlink にする
apply_claude_keybindings() {
    local dest="$STATE/claude/keybindings.json"
    local template="$SHARE/claude-keybindings.json"
    [ -f "$template" ] || return 0

    ln -sfn "$template" "$dest"
    chown -h "$uid:$gid" "$dest"
}
