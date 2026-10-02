import { describe, expect, test } from 'claude-code/testing'

const NOW = 1_000_000

const file = (id: string, state: string, age: number, cwd = '/w/proj-a') =>
  JSON.stringify({ session_id: id, name: `name-${id}`, state, cwd, updated_at: NOW - age })

// 他セッションの状態ファイルと `claude agents --json` を差し替えて、ペインを描く
const setup = (
  on: any,
  files: Record<string, string>,
  agents: { sessionId: string; name: string; kind?: string }[],
  rateLimits: { kind: string; percentUsed: number }[] = [{ kind: 'five_hour', percentUsed: 10 }],
  panes: { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean }[] = [],
) => {
  on('process.run', async () => ({
    value: { exitCode: 0, stdout: JSON.stringify(agents), stderr: '' },
  }))
  on('ui.panes', async () => ({ value: panes }))
  on('session.id', async () => ({ value: 'self' }))
  on('env.get', async () => ({ value: '/home/x' }))
  on('clock.now', async () => ({ value: NOW * 1000 }))
  on('fs.list', async () => ({
    value: Object.keys(files).map(name => ({ name, kind: 'file', size: 1, mtimeMs: 0, isLink: false })),
  }))
  on('fs.read', async (_$: any, e: any) => ({ value: files[e.path.split('/').pop()!] }))
  on('session.usage', async () => ({
    value: {
      startedAt: 0,
      context: { percent: 42 },
      rateLimits,
      cost: { usd: 1.5 },
    },
  }))
}

const mount = ($: any, surface: 'terminal' | 'desktop') =>
  $.ui.mount({
    plugin: 'session-hub',
    surface,
    component: 'Pane',
    requestId: 'sessions-pane',
    props: { title: 'Sessions', isFocused: false, bodyColumns: 60, placement: 'inline' },
  })

describe('session-hub', () => {
  test('ペインは他セッションの状態を出す', async ($, on) => {
    setup(
      on,
      {
        'a.json': file('a', 'processing', 5),
        'b.json': file('b', 'waiting_input', 9, '/w/proj-b/.claude/worktrees/wt'),
        'self.json': file('self', 'processing', 1),
        'gone.json': file('gone', 'processing', 3), // agents に載っていない
        'fin.json': file('fin', 'done', 120), // done は 60 秒で外れる
      },
      [
        { sessionId: 'a', name: 'title-a' },
        { sessionId: 'b', name: 'title-b', kind: 'background' },
        { sessionId: 'fin', name: 'title-fin' },
      ],
    )
    const resumed: { command: string; args: string }[] = []
    on('command.run', async (_$: any, e: any) => {
      resumed.push({ command: e.command, args: e.args })

      return { text: '' }
    })

    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await mount($, surface)
      expect(await ui.find({ type: 'Button', key: 'peer-a', text: /title-a/ })).toBeDefined()
      // バックグラウンドのセッションは押せない表示だけ
      expect(await ui.find({ type: 'Button', key: 'peer-b' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /title-b/ })).toBeDefined()
      // プロジェクト別 (worktree は親リポジトリにまとまる)
      expect(await ui.find({ type: 'Text', text: /proj-a/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /proj-b/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /wt/ })).toBeUndefined()
      for (const key of ['peer-self', 'peer-fin', 'peer-gone']) {
        expect(await ui.find({ type: 'Button', key })).toBeUndefined()
      }
      // 名前を押すと /resume <id> が走る
      await $.ui.press({ plugin: 'session-hub', key: 'peer-a', surface })
      expect(resumed.at(-1)).toEqual({ command: 'resume', args: 'a' })
      await ui.unmount()
    }
  })

  test('15 分以上更新が無くても、生きていれば出す。5 件を超えたら更新が新しい順に残す', async ($, on) => {
    const ids = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'old']
    // 更新の新しい順に c1..c6、いちばん古いのが 15 分以上止まった old
    const ages = [10, 20, 30, 40, 50, 60, 5000]
    const files: Record<string, string> = {}
    ids.forEach((id, i) => (files[`${id}.json`] = file(id, 'waiting_input', ages[i])))
    setup(
      on,
      files,
      ids.map(id => ({ sessionId: id, name: `title-${id}`, kind: 'interactive' })),
    )

    const ui = await mount($, 'terminal')
    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5']) {
      expect(await ui.find({ type: 'Button', key: `peer-${id}` })).toBeDefined()
    }
    for (const id of ['c6', 'old']) {
      expect(await ui.find({ type: 'Button', key: `peer-${id}` })).toBeUndefined()
    }
    await ui.unmount()
  })

  test('15 分以上更新が無いセッションも、他に押し出されなければ出る', async ($, on) => {
    setup(on, { 'old.json': file('old', 'waiting_input', 5000) }, [
      { sessionId: 'old', name: 'title-old', kind: 'interactive' },
    ])

    const ui = await mount($, 'terminal')
    expect(await ui.find({ type: 'Button', key: 'peer-old' })).toBeDefined()
    await ui.unmount()
  })

  // バンドは Sessions ボタンと、制限に達したときのリセット案内。確認 → /limit-reset の順
  const band = ($: any, surface: 'terminal' | 'desktop' = 'terminal') =>
    $.ui.mount({
      plugin: 'session-hub',
      surface,
      component: 'AbovePrompt',
      props: {
        hasSurvey: false,
        isWorking: false,
        maxRows: 10,
        bodyColumns: 80,
        scroll: { offset: 0, bodyRows: 10 },
        view: {},
      },
    })

  for (const [kind, text] of [
    ['five_hour', /5 時間制限に達しました/],
    ['seven_day', /1 週間制限に達しました/],
  ] as const) {
    test(`${kind} に達したらバンドに案内を出し、確認してから /limit-reset を実行する`, async ($, on) => {
      setup(on, {}, [], [{ kind, percentUsed: 100 }])
      const ran: string[] = []
      on('command.run', async (_$: any, e: any) => {
        ran.push(e.command)

        return { text: '' }
      })

      const ui = await band($)
      expect(await ui.find({ type: 'Text', text })).toBeDefined()
      // 押しただけでは実行されない
      await $.ui.press({ plugin: 'session-hub', key: 'reset', surface: 'terminal' })
      expect(ran).toEqual([])
      expect(await ui.find({ type: 'Button', key: 'reset-yes' })).toBeDefined()
      // 「やめる」で戻る
      await $.ui.press({ plugin: 'session-hub', key: 'reset-no', surface: 'terminal' })
      expect(ran).toEqual([])
      expect(await ui.find({ type: 'Button', key: 'reset' })).toBeDefined()
      // 「はい」で実行
      await $.ui.press({ plugin: 'session-hub', key: 'reset', surface: 'terminal' })
      await $.ui.press({ plugin: 'session-hub', key: 'reset-yes', surface: 'terminal' })
      expect(ran).toEqual(['limit-reset'])
      await ui.unmount()
    })
  }

  test('両方に達していれば 1 週間制限の案内を優先する', async ($, on) => {
    setup(on, {}, [], [
      { kind: 'five_hour', percentUsed: 100 },
      { kind: 'seven_day', percentUsed: 100 },
    ])
    const ui = await band($)
    expect(await ui.find({ type: 'Text', text: /1 週間制限に達しました/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /5 時間制限に達しました/ })).toBeUndefined()
    await ui.unmount()
  })

  test('制限に達していなくても Sessions ボタンを出し、押すとペインを開く。リセット案内は出さない', async ($, on) => {
    setup(on, {}, [], [{ kind: 'seven_day', percentUsed: 99.9 }])
    const opened: string[] = []
    on('ui.open', async (_$: any, e: any) => {
      opened.push(e.id)

      return { value: undefined }
    })
    const ui = await band($)
    expect(await ui.find({ type: 'Button', key: 'reset' })).toBeUndefined()
    await $.ui.press({ plugin: 'session-hub', key: 'open-sessions', surface: 'terminal' })
    expect(opened).toEqual(['sessions-pane'])
    await ui.unmount()
  })

  const paneOf = (isPlaced: boolean) => [
    { id: 'sessions-pane', title: 'Sessions', isShown: true, isFocused: false, isPlaced },
  ]

  test('待機中 (未配置) のペインでは Sessions ボタンを隠さない', async ($, on) => {
    setup(on, {}, [], [{ kind: 'seven_day', percentUsed: 10 }], paneOf(false))
    const ui = await band($)
    expect(await ui.find({ type: 'Button', key: 'open-sessions' })).toBeDefined()
    await ui.unmount()
  })

  test('ペインが出ているあいだは Sessions ボタンを隠し、リセット案内だけ残す', async ($, on) => {
    setup(on, {}, [], [{ kind: 'seven_day', percentUsed: 100 }], paneOf(true))
    const ui = await band($)
    expect(await ui.find({ type: 'Button', key: 'open-sessions' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'reset' })).toBeDefined()
    await ui.unmount()
  })
})
