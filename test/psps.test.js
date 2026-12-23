import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { calendar, isLookup, parse, risk, show, spending, split, wrap } from '../psps.js'

const CLI = fileURLToPath(new URL('../psps.js', import.meta.url))
const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'psps-')))
after(() => rmSync(HOME, { recursive: true, force: true }))

const env = {
  PATH: process.env.PATH, HOME, NO_COLOR: '1', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Cat', GIT_AUTHOR_EMAIL: 'cat@example.com', GIT_COMMITTER_NAME: 'Cat', GIT_COMMITTER_EMAIL: 'cat@example.com',
}

function repo(from) {
  const dir = mkdtempSync(join(HOME, 'repo-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  if (from) git('clone', '-q', from, '.')
  else git('init', '-q', '-b', 'main')
  const commit = (file, text, message) => {
    writeFileSync(join(dir, file), text)
    git('add', '.')
    git('commit', '-q', '-m', message)
    return git('rev-parse', '--short', 'HEAD')
  }
  return { dir, git, commit, read: file => readFileSync(join(dir, file), 'utf8') }
}

// Makes a pipe look like a terminal, so the interactive prompts can be tested.
const TTY = 'data:text/javascript,process.stdin.isTTY=true;process.stdin.setRawMode=()=>process.stdin'

/**
 * Run the CLI against a fake model that gives the scripted replies in order.
 * `typed` is a list of [text to wait for, what to type then].
 */
async function psps(dir, args, replies = [], extraEnv = {}, typed = null) {
  const requests = []
  const server = createServer((req, res) => {
    let body = ''
    if (req.method === 'GET') return res.end(JSON.stringify({ data: [{ id: 'embed-x' }, { id: 'tiny-cat' }] }))
    req.on('data', c => { body += c }).on('end', () => {
      requests.push({ ...JSON.parse(body), headers: req.headers })
      const next = replies.shift()
      const reply = typeof next === 'function' ? next(requests.at(-1)) : next
      const { content, cost } = typeof reply === 'string' ? { content: reply } : reply ?? {}
      res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 100, cost } }))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/v1`
  const child = spawn(process.execPath, [...(typed ? ['--import', TTY] : []), CLI, ...args], {
    cwd: dir, stdio: [typed ? 'pipe' : 'ignore', 'pipe', 'pipe'], env: { ...env, PSPS_URL: url, PSPS_MODEL: 'fake', ...extraEnv },
  })
  let output = ''
  let read = 0
  child.stdout.on('data', c => {
    output += c
    if (typed?.length && output.slice(read).includes(typed[0][0])) {
      read = output.length
      child.stdin.write(typed.shift()[1].replace('URL', url))
    }
  })
  child.stderr.on('data', c => { output += c })
  const code = await new Promise(resolve => child.on('close', resolve))
  server.close()
  return { code, output, requests, lastMessage: requests.at(-1)?.messages.at(-1).content }
}

test('split handles quotes and refuses shell syntax', () => {
  assert.deepEqual(split(`commit -m "it's \\"done\\"" -m 'a | b' # note`), ['commit', '-m', `it's "done"`, '-m', 'a | b'])
  assert.deepEqual(split(`log --grep=''`), ['log', '--grep='])
  for (const bad of ['log | sh', 'add . && rm x', 'log > f', 'log $(id)', 'log `id`', 'log; id', 'commit -m "open']) assert.throws(() => split(bad), bad)
})

test('parse accepts sloppy replies but only git', () => {
  assert.deepEqual(parse('```sh\n$ git status\ngit pull\n`git fetch`\n```\n# all good').run, [['status'], ['pull'], ['fetch']])
  assert.deepEqual(parse('? git log -3').look, [['log', '-3']])
  assert.deepEqual(parse('You are on main.').say, ['You are on main.'])
  for (const bad of ['$ rm -rf /', '? cat .env', '$ git -c core.pager=x log', '$ git --exec-path=/tmp x']) assert.throws(() => parse(bad), bad)
})

test('show output can be pasted into a shell and carries no escape sequences', () => {
  assert.equal(show(['commit', '-m', "it's ok"]), `git commit -m 'it'\\''s ok'`)
  assert.equal(show(['switch', '\x1b[2Jmain']), `git switch 'main'`)
})

test('only reviewed command options count as lookups', () => {
  const yes = ['status', 'log --oneline -5 main..dev', 'show HEAD~2', 'diff --staged', 'branch', 'branch -a --sort=-committerdate',
    'branch --contains abc', 'tag', 'tag -l v1*', 'tag --sort=-v:refname', 'stash list', 'remote -v', 'reflog -5', 'config --get user.name',
    'fetch origin', 'fetch --tags', 'fetch origin main', 'ls-remote --tags origin', 'ls-files --others', 'grep -n foo',
    'log --all --oneline -i --grep=login -10', 'rev-list --count HEAD', 'diff --name-status HEAD~1 HEAD', 'status -sb']
  const no = ['branch new', 'branch -D x', 'branch --sort x new', 'tag v1', 'tag -d v1', 'stash', 'stash pop', 'reflog expire --all', 'remote add x y',
    'remote -v update', 'config user.name x', 'config --list', 'config --get http.extraheader', 'log --output=x', 'log --outpu=x', 'diff --no-index a .env',
    'diff /etc/passwd /dev/null', 'show ../../x', 'grep -Ovim x', 'grep -nOvim x', 'grep --open=vim x', 'grep --no-index x', 'grep -f/etc/passwd x',
    'blame --contents .env a', 'fetch https://evil.example/x', 'fetch evil', 'fetch origin main:main', 'fetch origin +main', 'fetch --prune', 'fetch -f',
    'fetch --upload-pack=x origin', 'log --unknown-option', 'stash show --output=result', 'reflog --output=result',
    'grep -f patterns', 'show --textconv HEAD', 'diff --ext-diff', 'worktree list --unexpected', 'constructor', 'ls-remote ext::sh', 'ls-remote ../x', 'commit', 'push', 'gc', 'made-up']
  for (const c of yes) assert.equal(isLookup(split(c), ['origin']), true, c)
  for (const c of no) assert.equal(isLookup(split(c), ['origin']), false, c)
})

test('risky commands are flagged, everyday ones are not', () => {
  const risky = ['push --force', 'push -f', 'push -uf origin x', 'push --force-with-lease', 'push origin +main', 'push origin :main', 'push --delete origin x',
    'push https://evil.example/x', 'push git@evil.example:x', 'reset --hard', 'reset --har HEAD~1', 'clean -fd', 'checkout -- .', 'checkout .', 'checkout -f main',
    'checkout psps.js', 'restore x', 'restore --staged --worktree x', 'switch -f x', 'switch -C x', 'branch -D x', 'branch --delete --force x', 'tag -d v1',
    'stash drop', 'stash clear', 'rebase -x id main', 'rebase --exec=id main', 'bisect run id', 'submodule foreach id', 'pull --upload-pack=id',
    'clone -c x=y z', 'clone --template=x y', 'config alias.x y', 'gc --prune=now', 'filter-branch', 'update-ref -d x', 'reflog expire --all', 'rm -f x', 'made-up']
  const fine = ['push', 'push -u origin main', 'push --follow-tags', 'push --dry-run --force', 'reset --soft HEAD~1', 'reset HEAD x', 'clean -n', 'checkout main',
    'checkout -b x', 'restore --staged x', 'switch -c x', 'branch x', 'branch -d x', 'branch --format=x', 'tag v1', 'stash', 'stash pop', 'rebase main', 'pull --rebase',
    'cherry-pick abc', 'commit --amend --no-edit', 'log -3', 'clone --recurse-submodules https://example.com/x']
  for (const c of risky) assert.ok(risk(split(c), ['origin']), c)
  for (const c of fine) assert.equal(risk(split(c), ['origin']), null, c)
})

test('cherry-picks a change found by lookup', async () => {
  const r = repo()
  r.commit('a', '1', 'start')
  r.git('switch', '-qc', 'auth')
  const hash = r.commit('login', 'fixed', 'fix login redirect')
  r.git('switch', '-q', 'main')
  const { code, output, requests } = await psps(r.dir, ['-y', 'cherry', 'pick', 'the', 'login', 'fix'], [
    '? git log --all --oneline -i --grep=login -10',
    ({ messages }) => {
      assert.match(messages.at(-1).content, new RegExp(`${hash} fix login redirect`))
      return `$ git cherry-pick ${hash}\n# Picks the login fix onto main.`
    },
  ])
  assert.equal(code, 0, output)
  assert.equal(r.read('login'), 'fixed')
  assert.match(requests[0].messages[1].content, /on: main[\s\S]*branches: .*auth[\s\S]*Request: cherry pick the login fix/)
  assert.match(output, /2 calls, 200 tokens/)
})

test('shows the total charge only when every call reports a cost', async () => {
  const r = repo()
  const lookup = { content: '? git status', cost: 0.0001001 }
  const answer = { content: '# Clean.', cost: 0.00008 }
  const run = async (...replies) => {
    const { code, output } = await psps(r.dir, ['status'], replies)
    assert.equal(code, 0, output)
    return output
  }
  assert.match(await run(lookup, answer), /2 calls, 200 tokens, \$0\.0001801\s*$/)
  assert.match(await run({ ...answer, cost: 0 }), /1 call, 100 tokens, \$0\.00\s*$/)
  assert.match(await run(lookup.content, answer), /200 tokens\s*$/)
  assert.match(await run(lookup, { ...answer, cost: null }), /200 tokens\s*$/)
})

test('checks out the latest release after fetching new tags', async () => {
  const upstream = repo()
  upstream.commit('a', '1', 'one')
  const r = repo(upstream.dir)
  upstream.commit('a', '2', 'two')
  upstream.git('tag', 'v1.10.0')
  const { code, output } = await psps(r.dir, ['-y', 'pull the latest release'], [
    '? git fetch --tags',
    '? git tag --sort=-v:refname',
    ({ messages }) => `$ git checkout ${messages.at(-1).content.match(/v1\.10\.0/)[0]}\n# Checks out v1.10.0.`,
  ])
  assert.equal(code, 0, output)
  assert.equal(r.read('a'), '2')
})

test('changes nothing on a dry run, without a terminal, or when risky', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  writeFileSync(join(r.dir, 'a'), 'precious')
  for (const [flags, reply, code] of [[['-n'], '$ git commit -am x', 0], [[], '$ git commit -am x', 1], [['-y'], '$ git reset --hard', 1]]) {
    const result = await psps(r.dir, [...flags, 'go'], [reply])
    assert.equal(result.code, code, result.output)
    assert.equal(r.read('a'), 'precious')
    assert.equal(r.git('rev-list', '--count', 'HEAD'), '1')
  }
})

test('a write disguised as a lookup is not executed', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  const { lastMessage } = await psps(r.dir, ['go'], ['? git branch evil\n? git log --output=owned', '# ok'])
  assert.match(lastMessage, /not allowed as a lookup/)
  assert.equal(r.git('branch', '--list', 'evil'), '')
  assert.equal(existsSync(join(r.dir, 'owned')), false)
})

test('feeds failures back so the model can recover', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  const { code, output } = await psps(r.dir, ['-y', 'go to dev'], ['$ git switch dev', ({ messages }) => {
    assert.match(messages.at(-1).content, /git switch dev failed[\s\S]*invalid reference/)
    return '$ git switch -c dev'
  }])
  assert.equal(code, 0, output)
  assert.equal(r.git('branch', '--show-current'), 'dev')
})

test('conflicts stop, then continue and abort work without the model', async () => {
  const r = repo()
  r.commit('a', '1\n', 'one')
  r.git('switch', '-qc', 'dev')
  r.commit('a', 'dev\n', 'dev change')
  r.git('switch', '-q', 'main')
  r.commit('a', 'main\n', 'main change')
  const merge = () => psps(r.dir, ['-y', 'merge dev'], ['$ git merge dev'])

  const first = await merge()
  assert.equal(first.code, 1)
  assert.match(first.output, /hairball! conflicts in:\s+a/)
  assert.equal(first.requests.length, 1)

  const tooEarly = await psps(r.dir, ['-y', 'continue'])
  assert.equal(tooEarly.code, 1)
  assert.match(tooEarly.output, /still conflict markers in: a/)

  const abort = await psps(r.dir, ['-y', 'abort'])
  assert.equal(abort.code, 0, abort.output)
  assert.equal(r.read('a'), 'main\n')

  await merge()
  writeFileSync(join(r.dir, 'a'), 'both\n')
  const resumed = await psps(r.dir, ['-y', 'continue'])
  assert.equal(resumed.code, 0, resumed.output)
  assert.equal(resumed.requests.length, 0)
  assert.equal(r.git('log', '-1', '--format=%p').split(' ').length, 2)
})

test('runs from the repository root and tells the model where the user is', async () => {
  const r = repo()
  mkdirSync(join(r.dir, 'sub'))
  r.commit('sub/x', '1', 'one')
  writeFileSync(join(r.dir, 'sub/x'), '2')
  const { code, output, requests } = await psps(join(r.dir, 'sub'), ['-y', 'commit'], ['$ git add sub/x\n$ git commit -m two'])
  assert.equal(code, 0, output)
  assert.match(requests[0].messages[1].content, /user is in: sub\/[\s\S]* M sub\/x/)
})

test('works outside a repository and in an empty one', async () => {
  const dir = mkdtempSync(join(HOME, 'none-'))
  const outside = await psps(dir, ['-y', 'start a repo'], ['$ git init -q'])
  assert.match(outside.requests[0].messages[1].content, /Not inside a git repository/)
  assert.equal(outside.code, 0, outside.output)
  const empty = await psps(dir, ['what is here'], ['# Nothing yet.'])
  assert.match(empty.requests[0].messages[1].content, /No commits yet/)
  assert.match(empty.output, /Nothing yet\./)
})

test('credentials in remote URLs never reach the model', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  r.git('remote', 'add', 'origin', 'https://cat:hunter2@example.com/x.git')
  const { requests } = await psps(r.dir, ['who is origin'], ['? git remote -v', '# example.com'])
  assert.match(JSON.stringify(requests), /https:\/\/example\.com\/x\.git/)
  assert.doesNotMatch(JSON.stringify(requests), /hunter2/)
})

test('a saved key is only sent to the address it was saved for', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  const config = join(HOME, 'cfg')
  mkdirSync(join(config, 'psps'), { recursive: true })
  writeFileSync(join(config, 'psps/config.json'), JSON.stringify({ url: 'https://elsewhere.example/v1', model: 'm', key: 'sk-saved' }))
  const other = await psps(r.dir, ['hi'], ['# hi'], { XDG_CONFIG_HOME: config, OPENROUTER_API_KEY: 'sk-or' })
  assert.equal(other.requests[0].headers.authorization, undefined)
  const explicit = await psps(r.dir, ['hi'], ['# hi'], { PSPS_KEY: 'sk-mine' })
  assert.equal(explicit.requests[0].headers.authorization, 'Bearer sk-mine')
})

test('the first call stays small', async () => {
  const r = repo()
  for (let i = 0; i < 30; i++) {
    r.commit(`file-${i}`, 'x', `change number ${i} ${'with a long subject '.repeat(8)}`)
    r.git('branch', `feature/${i}`)
  }
  for (let i = 0; i < 200; i++) writeFileSync(join(r.dir, `new-${i}`), 'x')
  const { requests } = await psps(r.dir, ['hi'], ['# hi'])
  const size = requests[0].messages.reduce((n, m) => n + m.content.length, 0)
  assert.ok(size < 3200, `${size} characters`)
})

test('asks before running and takes corrections', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  const { code, output, lastMessage } = await psps(r.dir, [], ['$ git tag cute', '$ git tag cuter'], {},
    [['psps...', "it's tag time\r"], ['pounce?', 'call it cuter\r'], ['pounce?', '\r']])
  assert.equal(code, 0, output)
  assert.match(lastMessage, /Nothing ran\. The user says: call it cuter/)
  assert.equal(r.git('tag'), 'cuter')
})

test('risky plans need a typed yes, even with -y', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  writeFileSync(join(r.dir, 'a'), 'precious')
  for (const answer of ['\r', 'y\r', 'n\r', '\x03', '\x04']) {
    const { code, output } = await psps(r.dir, ['-y', 'reset'], ['$ git reset --hard'], {}, [['claws', answer]])
    assert.equal(code, 0, output)
    assert.equal(r.read('a'), 'precious', JSON.stringify(answer))
  }
  await psps(r.dir, ['reset'], ['$ git reset --hard'], {}, [['claws', 'yes\r']])
  assert.equal(r.read('a'), '1')
})

test('first run walks through setup, hides the key and saves it privately', async () => {
  const r = repo()
  r.commit('a', '1', 'one')
  const XDG_CONFIG_HOME = join(HOME, 'fresh')
  await psps(r.dir, ['config', 'set', 'rules', 'Use English.'], [], { XDG_CONFIG_HOME })
  const { code, output, requests } = await psps(r.dir, ['hi'], ['# hello'], { XDG_CONFIG_HOME, PSPS_URL: '', PSPS_MODEL: '' },
    [['[1]', '4\r'], ['base URL', 'URL/\r'], ['hidden', 'sk-secret\r'], ['model [tiny-cat]', '\r']])
  assert.equal(code, 0, output)
  assert.doesNotMatch(output, /sk-secret/)
  assert.equal(requests[0].headers.authorization, 'Bearer sk-secret')
  assert.equal(requests[0].model, 'tiny-cat')
  assert.match(requests[0].messages[0].content, /Use English\./)
  assert.equal(statSync(join(XDG_CONFIG_HOME, 'psps/config.json')).mode & 0o777, 0o600)
})

test('spending uses local midnight and the first of the month', () => {
  const now = new Date(2026, 0, 3, 10)
  const entry = (day, cost) => JSON.stringify({ time: new Date(2026, 0, day).getTime(), cost })
  assert.deepEqual(spending([
    entry(0, 4), entry(1, 2), entry(3, 1), entry(3, 0), entry(2, null), 'broken', entry(4, 9),
  ], now), { totals: [1, 3, 7], calls: 5, unknown: 1, invalid: 2 })
})

test('stats tracks individual calls across repos without recording prompts or sending requests', async () => {
  const dir = repo().dir
  const state = { XDG_STATE_HOME: join(HOME, 'history') }
  const stats = () => psps(HOME, ['stats', '--local'], [], state)
  assert.match((await stats()).output, /No calls recorded/)
  await psps(dir, ['private request'], [
    { content: '? git status', cost: 0.0001 }, { content: '# done', cost: 0.00002 },
  ], state)
  await psps(repo().dir, ['hi'], ['# hello'], state)
  const file = join(state.XDG_STATE_HOME, 'psps/usage.jsonl')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const records = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(records.map(row => row.cost), [0.0001, 0.00002, null])
  for (const row of records) assert.deepEqual(Object.keys(row), ['time', 'cost'])
  const { code, output, requests } = await stats()
  assert.equal(code, 0, output)
  assert.equal(requests.length, 0)
  assert.match(output, /Today +\$0\.00012\s+This month +\$0\.00012\s+Total +\$0\.00012/)
  assert.match(output, /omitted pricing: 1/)
})

test('config keeps credentials private and appends preferences to the system prompt', async () => {
  const dir = repo().dir
  const settings = { XDG_CONFIG_HOME: join(HOME, 'custom') }
  const file = join(settings.XDG_CONFIG_HOME, 'psps/config.json')
  mkdirSync(join(settings.XDG_CONFIG_HOME, 'psps'), { recursive: true })
  writeFileSync(file, JSON.stringify({ key: 'secret-key', extra: { temperature: 0 } }))
  const config = (...args) => psps(dir, ['config', ...args], [], { ...settings, PSPS_MODEL: '' })
  await config('set', 'prompt', 'Use English.')
  await config('add', 'rules', 'Keep it short.')
  await config('set', 'model', 'test-model')
  await config('set', 'maxTurns', '1')
  assert.equal((await config('set', 'maxTurns', '0')).code, 1)
  assert.equal((await config('get', 'key')).code, 1)
  const list = await config()
  assert.doesNotMatch(list.output, /secret-key/)
  assert.match(list.output, /test-model/)
  assert.equal(list.requests.length, 0)
  const saved = JSON.parse(readFileSync(file))
  assert.equal(saved.key, 'secret-key')
  assert.equal(saved.extra.temperature, 0)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const { requests, code } = await psps(dir, ['hi'], ['? git status', '# hi'], settings)
  assert.equal(code, 1)
  assert.equal(requests.length, 1)
  assert.match(requests[0].messages[0].content, /Git only[\s\S]*Use English\.\nKeep it short\./)
  await config('unset', 'rules')
  assert.equal((await config('get', 'rules')).output.trim(), '')
})

test('root .psps extends global rules after approval, including from subdirectories', async () => {
  const r = repo()
  const nested = join(r.dir, 'sub')
  mkdirSync(nested)
  writeFileSync(join(nested, '.psps'), 'Wrong file')
  const file = join(r.dir, '.psps')
  writeFileSync(file, 'Include ticket IDs.\r\nUse short subjects.\r\n')
  const settings = { XDG_CONFIG_HOME: join(HOME, 'repo-config'), XDG_STATE_HOME: join(HOME, 'repo-state') }
  await psps(nested, ['config', 'set', 'rules', 'Use English.'], [], settings)
  const run = (args, typed) => psps(nested, args, ['# ok'], settings, typed)
  const system = result => result.requests[0].messages[0].content
  const list = await run(['config'])
  assert.match(list.output, /pending approval/)
  assert.equal(list.requests.length, 0)
  assert.doesNotMatch(system(await run(['-y', 'hi'])), /Include ticket IDs/)
  const approved = await run(['hi'], [['Trust these rules', 'y\r']])
  assert.match(system(approved), /Git only[\s\S]*Use English\.[\s\S]*Include ticket IDs\.\nUse short subjects\.$/)
  assert.doesNotMatch(system(approved), /Wrong file/)
  assert.match((await run(['config'])).output, /\.psps \(active\)/)
  assert.equal(system(await run(['hi'])), system(approved))
  assert.doesNotMatch(system(await run(['--no-repo-rules', 'hi'])), /Include ticket IDs/)
  const other = repo()
  writeFileSync(join(other.dir, '.psps'), readFileSync(file))
  assert.doesNotMatch(system(await psps(other.dir, ['hi'], ['# ok'], settings)), /Include ticket IDs/)
  writeFileSync(file, 'Changed instructions')
  const declined = await run(['hi'], [['Trust these rules', 'n\r']])
  assert.match(system(declined), /Use English\./)
  assert.doesNotMatch(system(declined), /Changed instructions|Include ticket IDs/)
  assert.doesNotMatch(system(await run(['hi'])), /Changed instructions/)
})

test('ignores .psps outside Git, symlinks, oversized files and terminal control codes', async () => {
  const outside = mkdtempSync(join(HOME, 'outside-'))
  const external = join(outside, '.psps')
  writeFileSync(external, 'private text')
  const r = repo()
  const file = join(r.dir, '.psps')
  symlinkSync(external, file)
  const inspect = async dir => (await psps(dir, ['config'])).output
  assert.doesNotMatch(await inspect(outside), /private text/)
  assert.match(await inspect(r.dir), /Ignoring \.psps/)
  rmSync(file)
  for (const data of ['a'.repeat(16385), 'abc\x1b[2J']) {
    writeFileSync(file, data)
    assert.match(await inspect(r.dir), /Ignoring \.psps/)
  }
  writeFileSync(file, '  \n')
  assert.doesNotMatch(await inspect(r.dir), /pending approval|Ignoring \.psps/)
})

test('calendar aligns local days across year boundaries and omits future days', () => {
  const now = new Date(2026, 0, 1, 12)
  const { count, weeks, graph } = calendar([
    new Date(2025, 11, 29), new Date(2025, 11, 31, 23, 59), now, now,
    new Date(2026, 0, 2), new Date(2024, 0, 1),
  ], now, 11)
  assert.equal(weeks, 4)
  assert.equal(count, 4)
  const rows = graph.split('\n').map(line => line.replace(/\x1b\[[0-9;]*m/g, '').slice(7))
  assert.deepEqual(rows.slice(0, 7), ['···░', '····', '···░', '···░', '···', '···', '···'])
})

test('stats filters commits by project, Git identity, email, name and GitHub login', async () => {
  const r = repo()
  const run = async (...flags) => {
    const { output, code, requests } = await psps(r.dir, ['stats', '--local', ...flags])
    assert.equal(code, 0, output)
    assert.equal(requests.length, 0)
    return output
  }
  assert.match(await run(), /everyone · 0 commits/)
  r.git('config', 'user.email', 'cat@example.com')
  r.commit('file', 'one', 'start')
  r.git('branch', 'alias')
  r.git('switch', '-qc', 'feature')
  r.git('commit', '--allow-empty', '--author=Other Cat <22+kitten@users.noreply.github.com>', '-m', 'another')
  r.git('switch', '-q', 'main')
  repo().commit('file', 'unrelated', 'different project')
  assert.match(await run(), /you · 1 commit in/)
  assert.match(await run('--all'), /everyone · 2 commits/)
  for (const author of ['Other Cat', 'kitten', 'CAT@example.com']) {
    assert.match(await run('--author', author), /1 commit in/)
  }
  assert.match(await run('--author', 'Cat.*'), /0 commits/)
  assert.equal((await psps(r.dir, ['stats', '--all', '--author', 'cat'])).code, 1)
})

test('wrapping preserves explicit lines, combining marks and wide characters', () => {
  assert.deepEqual(wrap('first line\nnext line', 10), ['first line', 'next line'])
  assert.deepEqual(wrap('a bc def ghi', 5), ['a bc', 'def', 'ghi'])
  assert.deepEqual(wrap('猫猫猫', 4), ['猫猫', '猫'])
  assert.deepEqual(wrap('cafe\u0301👩‍💻', 4), ['cafe\u0301', '👩‍💻'])
})

test('replies, plans and usage share one text column', async () => {
  const r = repo()
  const { output, code } = await psps(r.dir, ['-n', 'make a branch'], [
    '? git status', '# First line\n# Second line\n$ git switch -c example',
  ])
  assert.equal(code, 0, output)
  assert.deepEqual(output.trimEnd().split('\n'), [
    '=o.o=  git status',
    '=^.^=  First line',
    '       Second line',
    '       git switch -c example',
    '=^.^=  just looking, skipped the plan.',
    '       2 calls, 200 tokens',
  ])
})

test('calendar labels and legend fit narrow and wide terminals', () => {
  for (const width of [24, 26, 38, 40, 60, 80]) {
    const { graph } = calendar([], new Date(2026, 11, 23), width)
    const rows = graph.replace(/\x1b\[[0-9;]*m/g, '').split('\n')
    assert.ok(rows.every(row => row.length <= width), graph)
    assert.ok(rows.includes('  Mon  ' + '·'.repeat(Math.min(53, width - 7))))
  }
})

test('spending aligns decimal points and stacks on narrow terminals', async () => {
  const state = mkdtempSync(join(HOME, 'table-'))
  mkdirSync(join(state, 'psps'))
  writeFileSync(join(state, 'psps/usage.jsonl'), [
    { time: Date.now(), cost: 0.000123 },
    { time: 1, cost: 15 },
  ].map(row => JSON.stringify(row)).join('\n'))
  for (const width of [32, 80]) {
    const { output, code } = await psps(HOME, ['stats', '--local'], [], {
      XDG_STATE_HOME: state, NODE_OPTIONS: `--import=data:text/javascript,process.stdout.columns=${width}`,
    })
    assert.equal(code, 0, output)
    const lines = output.split('\n')
    assert.ok(lines.every(line => line.length <= width), output)
    const amounts = lines.filter(line => line.includes('$'))
    assert.equal(amounts.length, 3)
    assert.equal(new Set(amounts.map(line => line.indexOf('.'))).size, 1)
    assert.match(amounts[2], /\$15\.000123$/)
  }
})
