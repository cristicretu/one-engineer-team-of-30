import { score } from "./verifier.js";

export const pointsFor = (n) => (n >= 18 ? 5 : n >= 13 ? 3 : n >= 6 ? 2 : 1);
export const pointsOf = (bugs) => bugs.reduce((t, b) => t + pointsFor(Number(String(b).replace("bug", ""))), 0);

export function makeLive(verify) {
  const state = { feed: [], firstBlood: {}, fixedBy: {}, approvedBroken: 0 };
  const push = (text, kind = "fix") => {
    state.feed.unshift({ text, kind, at: Date.now() });
    state.feed.length = Math.min(state.feed.length, 40);
  };

  async function credit(student, ws) {
    const s = score(await verify(ws));
    if (!s.corePass) return s;
    const mine = new Set(student.best?.bugs ?? []);
    for (const bug of s.bugs) {
      if (mine.has(bug)) continue;
      mine.add(bug);
      const n = Number(bug.slice(3));
      const fixers = (state.fixedBy[bug] ??= []);
      fixers.push(student.name);
      if (!state.firstBlood[bug]) {
        state.firstBlood[bug] = { name: student.name, at: Date.now() };
        push(`${student.name} is the first to fix bug ${n}  +${pointsFor(n)}`, n >= 18 ? "bounty" : "first");
      } else push(`${student.name} fixed bug ${n}  +${pointsFor(n)}`);
    }
    student.best = { bugs: [...mine].sort(), tokens: student.tokens, at: Date.now() };
    return s;
  }

  async function onDone(session) {
    const { student, ws, kind, bug, result } = session;
    try {
      const s = await credit(student, ws);
      if (kind === "review" && (result?.score ?? 0) >= 4 && !s.bugs.includes(`bug${String(bug).padStart(2, "0")}`)) {
        state.approvedBroken++;
        push(`${student.name}'s reviewer gave ${result.score}/5 to a fix for bug ${bug} that the tests reject`, "caught");
      }
    } catch (e) {
      console.error("live verify failed", e.message);
    }
  }

  return { state, credit, onDone };
}
