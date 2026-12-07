# How this workshop works

`tram` is a small Lua app with 20 bugs. `BUGS.md` has the reports. Hidden tests on the workshop server decide what counts as fixed, and the board on the second screen shows who fixed what.

## You run an agent. You don't write the code.

`tram-agent` is a coding agent in your terminal. Talk to it in plain words:

```
› fix bug 7, the spec is in docs/fares.md
```

It reads files, edits them, runs `./tram` to check, and answers you. Every `●` line is one step. Its edits land in this folder, so you can watch them in your editor. Mentioning "bug 7" attaches that report from `BUGS.md`.

Like Claude Code, the agent's commands run on your laptop: `tram-agent` has Lua built in, so `./tram` works with nothing installed. It can only run `./tram`, `lua` and a few read-only tools (`cat`, `grep`, `head`…), never a real shell.

Only the agent's edits count. They're made on the workshop server's copy of your repo, which is what gets scored, so fixing code by hand earns nothing.

## Commands

```
!./tram board Gară 08:00     run a command yourself (free)
/bugs                        the 20 bugs and their points
/score                       check your work against the hidden tests
/new                         fresh conversation in the main folder (long ones cost more per message)
/review 7                    a reviewer agent checks your fix for bug 7 using REVIEWER.md
/goal fix bugs 6 and 9       rounds until the hidden tests pass for those bugs (5 max, --rounds N)
/reset                       put src/ and data/ back to the start in the current worktree
/board                       link to the live board
Ctrl-C                       stop the agent
```

Want two agents at once? Open a second terminal in this folder and run `tram-agent` again. Both work in the same files unless you tell them otherwise: ask each to make its own worktree (it has a `new_worktree` tool, like `git worktree add`), or make that a rule in `AGENTS.md`. Fixes in every worktree count. At the last level the agent can also start up to 6 helpers itself: ask it to split the work.

## The game

Everyone has the same model and the same budget: **4M tokens**. Each message shows what it cost and what's left. When it's gone, it's gone.

| Bugs | Points |
|---|---|
| 1–5 | 1 each |
| 6–12 | 2 each |
| 13–17 | 3 each |
| 18–20 | 5 each (nobody solved these on autopilot) |

Most points wins; fewer tokens used breaks ties. What you control:

- **What you say.** One sentence pointing at the right part of `docs/` can save 100k tokens of wandering.
- **`AGENTS.md`.** Rules your agent reads before every message.
- **`REVIEWER.md`.** What your reviewer checks in `/review` and between `/goal` rounds. A reviewer catches bad fixes but costs tokens.
- **Which bugs.** Read the reports before you spend on them.

## After the workshop

The server shuts at the end. Keep going on your own key: `OPENROUTER_API_KEY=... ./tram-agent local "fix bug 7 from BUGS.md"`.
