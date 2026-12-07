# One Engineer, a Team of 30

The slides, the practice app and the agent harness from the hands-on workshop at DevFest Cluj-Napoca 2026.

<p align="center"><img src="docs/title.png" width="520" alt="Title slide: One Engineer, a Team of 30"></p>

In one hour you climb from one coding agent to a team of agents. You never write code yourself. You fix 20 real bugs in `tram`, a small transit app, by deciding what each agent knows, how it checks its work and how the work gets split.

## The ladder

<img src="docs/ladder.png" alt="Six slides: an agent is a loop, one agent, two agents, loops, agents that start agents, how the job changed">

| Level | You | Your job | Where it gets stuck |
|---|---|---|---|
| 0 | See that an agent is a loop | Nothing yet | |
| 1 | Run one agent | Watching it | You wait while it runs |
| 2 | Run two agents in separate worktrees | Reading their work | They finish faster than you can read |
| 3 | Write the loop: fix, test, review, repeat | Designing the loop | With ten loops running, you lose track |
| 4 | Brief an orchestrator that starts helpers | Briefing a team | You still have to decide what's good |

## Try it yourself

You need an [OpenRouter](https://openrouter.ai) key. The default model costs a few cents for the whole exercise.

```sh
# Mac, Linux or WSL
curl -fsSL https://raw.githubusercontent.com/cristicretu/tram-workshop/main/install.sh | sh
cd tram
export OPENROUTER_API_KEY=sk-or-...
./tram-agent
```

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/cristicretu/tram-workshop/main/install.ps1 | iex
cd tram
$env:OPENROUTER_API_KEY="sk-or-..."
.\tram-agent
```

Then talk to it: `fix bug 1`. The bug reports are in `BUGS.md`, and `client/WORKSHOP.md` has every command on one page. Nothing else needs installing: `tram-agent` carries Lua, and the agent can only run `./tram` and a few read-only tools in a sandbox.

Then work up the ladder:

1. Put a rule in `AGENTS.md` and see the same bug go differently.
2. Open a second terminal and run a second agent in its own worktree.
3. Write `REVIEWER.md` and run `/goal fix bugs 6 and 9`.
4. Ask one agent to split bugs 11–20 across helpers.

`/score` runs the hidden tests. Bugs 18, 19 and 20 are hard on purpose.

## How it works

<img src="docs/how-it-works.png" alt="Sequence of one request across laptop, workshop server, model and projector board">

During the workshop the model key, each student's token budget, the real copy of their code and the hidden tests lived on the workshop server, so hand edits and pasted fixes scored nothing. With your own key, `tram-agent` talks to OpenRouter directly and runs everything on your laptop.

## What's in here

```
deck/      slides.html (← → to move, P for presenter notes, T for the clock), how-it-works.html
starter/   tram, the Lua 5.4 app with 20 bugs, plus BUGS.md, AGENTS.md and REVIEWER.md
client/    harness.js, the agent that compiles into tram-agent, and WORKSHOP.md for students
server/    the workshop server in Node, with no dependencies
worker/    the same server as a Cloudflare Worker, which is what ran on the day
course/    hidden tests, reference fixes, validation and build scripts
docs/      images for this page
```

> **Spoilers:** `course/` has the answers: `BUGS-ANSWERS.md`, `fixes/` and the hidden tests in `hidden/`. Try the bugs first.

## Run your own workshop

1. Check every bug and fix: `course/validate.sh`. It needs Lua 5.4 (`brew install lua@5.4`) and should print `ALL GREEN`.
2. Make an OpenRouter key with a credit limit. Each student costs about $0.10–0.30 at a 4M-token budget.
3. Copy `server/.env.example` to `server/.secrets.env` and fill it in. That file is gitignored. Then start the server:

   ```sh
   cd server
   set -a; . ./.secrets.env; set +a
   node server.js
   ```

   Or deploy `worker/` with `wrangler deploy` and set the key with `wrangler secret put API_KEY`.
4. Build the binaries with `course/build-agent.sh` (needs [Bun](https://bun.sh)) and serve `dist/` next to the server.
5. Open `deck/slides.html?url=<your server>` so the install slide shows your address, and put `<your server>/board` on a second screen.

To test the course without an API key, run the server on the Claude Code CLI with `PROVIDER=claude-cli MODEL=haiku node server/server.js`, then `course/eval.sh`.

## Keys

No keys are in this repo. The server reads the model key from the environment, students never see it, and the Worker refuses model calls after `WORKSHOP_END`. Never commit `server/.secrets.env`, `worker/.dev.vars` or `worker/.admin-token`.

`vendor/wasmoon` is Lua compiled to WebAssembly, under its own license.
