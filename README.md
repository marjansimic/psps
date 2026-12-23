<p align="center">
  <img src="https://raw.githubusercontent.com/marjansimic/psps/main/assets/psps.svg" width="640" alt="psps: a loaf-shaped cat whose tail is a git branch">
</p>

<p align="center"><b>Call git like you call a cat.</b><br>
Say what you want, look at the plan, press Enter.<br>
  <a href="https://psps-cli.pages.dev/">Try the interactive demo</a></p>

<p align="center">
  <a href="https://github.com/marjansimic/psps/actions/workflows/test.yml"><img src="https://github.com/marjansimic/psps/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests on main"></a>
  <a href="https://github.com/marjansimic/psps/releases/latest"><img src="https://img.shields.io/github/v/release/marjansimic/psps?label=release" alt="Latest release"></a>
</p>

One file, no dependencies. Works with OpenRouter, Ollama, LM Studio and anything else that speaks the OpenAI chat API.

<p align="center">
  <img src="https://raw.githubusercontent.com/marjansimic/psps/main/assets/psps-terminal.png" width="720" alt="psps previews a cherry-pick, then shows a 53-week Git activity graph and spending by day, month and all time.">
  <br>
  <em>Example session with simulated Git activity and spending.</em>
</p>

## Install

You need Git and Node.js 20 or newer. Homebrew installs Node.js for you.

### npm

```sh
npm install -g git+https://github.com/marjansimic/psps.git
psps --setup
```

### Homebrew

```sh
brew tap marjansimic/tap
brew trust --formula marjansimic/tap/psps
brew install marjansimic/tap/psps
psps --setup
```

### Setup

Setup asks which model to use. With `OPENROUTER_API_KEY` set and no other configuration, you can skip setup. The default model is `anthropic/claude-haiku-5.5`.

After each request, psps shows the call and token counts. When every call includes a cost, you also get the total in USD, for example `2 calls, 1507 tokens, $0.00018`.

## Things to say

```sh
psps pull the latest release
psps commit my changes
psps undo my last commit but keep the changes
psps which branch touched the parser last
psps squash my last 3 commits
psps -n rebase onto main     # only show the plan
psps -y switch to dev        # do not ask
psps                         # ask me, so quotes and ? need no escaping
```

```console
$ psps cherry pick the login fix from the auth branch
=o.o=  git log --all --oneline -i --grep=login -10
=^.^=  Applies "fix: login redirect loop" from origin/feature/auth onto main.
       git cherry-pick 8eb807d
=^.^=  pounce? [Y/n, or say what to change]
```

At the confirmation prompt you can also type a correction, such as `use the v1 branch instead`.

If there is a conflict, fix the files and run `psps continue`, or `psps abort`. Neither uses the model.

If you use **zsh**, this alias keeps it from expanding `?` and `*` in your requests.

```sh
alias psps='noglob psps'
```

## Before you press Enter

psps passes arguments directly to Git without a shell. It runs lookups such as `git log` and `git diff` automatically when their options match a built-in list. It can also fetch from configured remotes, which can update tags and remote-tracking branches even during a dry run.

Use psps in repositories you trust. Git can run hooks, filters and other programs configured on your machine.

For other commands, psps shows the plan and waits for confirmation unless you pass `-y`. Commands it flags as risky, including hard resets and force pushes, still need a typed `yes`. Read the commands before approving them. The model can get things wrong.

## What goes to the model

The first request includes your prompt, branch, tag and remote names, changed file names, and the last five commit subjects. The model can ask for more context, including diffs. Each lookup result is limited to 4,000 characters. If a command fails, psps can send its output back to the model to try again.

psps strips credentials from common remote URL formats. File contents and commit messages can still contain secrets. Use a local model if your code needs to stay on your machine.

## Git activity

```sh
psps stats                      # your commits in this project and spending
psps stats --all                # everyone in this project
psps stats --author marjansimic # GitHub noreply username
psps stats --author "Jane Doe"  # exact author name or email
psps stats --all --local        # offline
```

Inside a Git worktree, each square represents one local day of commits. The graph shows up to 53 weeks, with Monday at the top. It uses author dates across HEAD, local branches and remote-tracking branches, counting each commit once. It never fetches.

The default filter uses the repo's configured Git email. If none is set, the graph includes everyone. Author filters apply only to the graph. Spending stays separate. Outside a worktree you get just the spending summary.

## Spending

```sh
psps stats          # today, this month and all time in USD
psps stats --local  # offline, just this machine
```

Local totals cover all repositories since you started using psps 0.2.0. They use your local calendar and include each priced model call, even if you decline a plan. Calls without a price are counted separately. The log contains only timestamps and costs in `~/.local/state/psps/usage.jsonl` (or under `$XDG_STATE_HOME`).

With OpenRouter, `psps stats` also asks the provider for totals across **all apps using the current key**, including earlier usage. Those figures can lag and overlap with local spending. Don't add the two together. Neither command calls a model.

## Configuration

```sh
psps config
psps config set rules "Write commit subjects in the imperative."
psps config add rules "Use the ticket number from the branch when available."
psps config get rules
psps config set maxTurns 5
psps config set model anthropic/claude-haiku-5.5
psps config unset rules
```

`set` replaces a preference, `add rules` appends a line, and `unset` removes the saved value. You can use `prompt` as an alias for `rules`. These instructions go to the model on every request across all repositories. Keep secrets out of them. They supplement the built-in prompt and leave Git confirmation checks in place.

`maxTurns` caps model calls per request, including lookups and corrections. It defaults to 8 and accepts 1 through 50. To change provider or API key, run `psps --setup`. It keeps your rules and turn limit.

To start a Git request with a reserved word, use `psps -- config ...` or `psps -- stats ...`.

`psps --setup` saves your settings in `~/.config/psps/config.json` or under `$XDG_CONFIG_HOME/psps` if set. Here’s an example for Ollama.

```json
{
  "url": "http://localhost:11434/v1",
  "model": "your-model",
  "extra": { "temperature": 0 }
}
```

`extra` is added to every request as is. `key` holds an API key if you need one.
`PSPS_URL`, `PSPS_MODEL` and `PSPS_KEY` override the file.

### Per-repository rules

Create a plain UTF-8 file named `.psps` at the Git root. For example, a project that uses ticket numbers might have these two lines.

```text
Start commit subjects with the ticket number from the branch name.
Use the packages/ directory when looking for workspace changes.
```

psps reads the root file even from subdirectories. It appends the project instructions after your global rules. They can refine your preferences for this project. They cannot change the provider, API key, turn limit or Git confirmation checks.

On first use and after edits, psps previews the rules and asks for approval before including them in the prompt. Approval stays on this machine and applies to this checkout and file contents. Declining continues with your global settings. Noninteractive runs skip unapproved rules, even with `-y`.

- Run `psps config` to see the global rules and the project's approval status.
- Run `psps --no-repo-rules commit my changes` to skip project instructions once.
- Commit `.psps` to share rules, or add `/.psps` to `.git/info/exclude` to keep an untracked file local.

Keep secrets out of the file. Approved text goes to your model. Use a regular file up to 16 KiB. Symlinks are ignored.

## Contributing

`npm test` runs everything against throwaway repositories and a fake model, so it needs no key. Please keep the CLI in one file with no dependencies.

[MIT](https://github.com/marjansimic/psps/blob/main/LICENSE)
