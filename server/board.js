export function boardHtml() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>tram · live</title>
<style>
:root{--bg:#0f1316;--card:#171c20;--line:#252c32;--ink:#f1f3f5;--mute:#8b96a0;--y:#ffd84a;--r:#ff7a6b}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{background:var(--bg);color:var(--ink);font:20px/1.35 system-ui,-apple-system,sans-serif;padding:36px 48px;display:grid;grid-template-rows:auto 1fr auto;gap:28px}
.top{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:20px}
.stat{background:var(--card);border-radius:14px;padding:18px 24px}
.stat small{color:var(--mute);font-size:16px;display:block}.stat b{font-size:64px;font-variant-numeric:tabular-nums;line-height:1.1}
.stat.y b{color:var(--y)}.stat.r b{color:var(--r)}
.main{display:grid;grid-template-columns:1fr 1.15fr;gap:28px;min-height:0}
h2{font-size:18px;color:var(--mute);font-weight:600;margin:0 0 12px}
.row{display:grid;grid-template-columns:36px 1fr 90px;gap:12px;align-items:center;font-size:26px;padding:7px 0;border-bottom:1px solid var(--line)}
.row .n{color:var(--mute);font-weight:800}.row .b{text-align:right;font-variant-numeric:tabular-nums}.row:first-of-type .b{color:var(--y)}
.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}
.cell{background:var(--card);border-radius:10px;padding:10px 12px;min-height:84px;display:flex;flex-direction:column;justify-content:space-between;transition:background .6s}
.cell .no{font-size:15px;color:var(--mute)}.cell .who{font-size:18px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cell .cnt{font-size:14px;color:var(--mute)}
.cell.done{background:#1f2a1f}.cell.bounty:not(.done){outline:1px dashed #5a4d1a}.cell.bounty:not(.done) .who{color:var(--y);font-size:15px}
.cell.flash{background:#4d4214}.cell.locked{opacity:.35}.cell.locked .who{color:var(--mute);font-size:15px}
.feed{display:flex;flex-direction:column;gap:6px;min-height:130px}
.feed div{font-size:22px;color:var(--mute)}.feed div:first-child{color:var(--ink)}
.feed .first,.feed .bounty{color:var(--y)!important}.feed .caught{color:var(--r)!important}
#rules{position:fixed;inset:0;background:rgba(15,19,22,.97);display:none;padding:64px 96px}
#rules.on{display:block}#rules h1{font-size:40px;margin:0 0 24px}#rules pre{font:26px/1.5 ui-monospace,monospace;white-space:pre-wrap;color:var(--ink)}
.empty{color:var(--mute);font-size:22px}
</style></head><body>
<div class="top">
  <div class="stat y"><small>Bugs fixed by the room</small><b id="total">0</b></div>
  <div class="stat"><small>Agents working right now</small><b id="agents">0</b></div>
  <div class="stat r"><small>Broken fixes reviewers approved</small><b id="broken">0</b></div>
</div>
<div class="main">
  <div><h2>Points · bugs 1–5 = 1, 6–12 = 2, 13–17 = 3, 18–20 = 5 · same token budget for everyone</h2><div id="rows"></div></div>
  <div><h2>First to fix each bug <span id="lvl" style="float:right;font-weight:600"></span></h2><div class="grid" id="grid"></div></div>
</div>
<div class="feed" id="feed"></div>
<div id="rules"><h1 id="rh"></h1><pre id="rp"></pre></div>
<script>
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let seen=null;
async function load(){
  let d;try{d=await (await fetch("/api/leaderboard")).json()}catch(e){return}
  $("total").textContent=d.totalBugs;$("agents").textContent=d.agents;$("broken").textContent=d.approvedBroken;
  $("rows").innerHTML=d.rows.slice(0,8).map((r,i)=>'<div class="row"><span class="n">'+(i+1)+'</span><span>'+esc(r.name)+'</span><span class="b">'+r.points+'</span></div>').join("")||'<p class="empty">Waiting for the first fix.</p>';
  const first=seen===null;seen=seen||{};
  if(d.level!==undefined)$("lvl").textContent="Level "+d.level;
  $("grid").innerHTML=d.grid.map(c=>{const fresh=c.first&&!seen[c.bug]&&!first;const locked=d.unlocked&&c.bug>d.unlocked;return '<div class="cell'+(locked?' locked':'')+(c.first?' done':'')+(c.bug>=18&&!locked?' bounty':'')+(fresh?' flash':'')+'"><span class="no">Bug '+c.bug+' · '+c.points+' pt</span><span class="who">'+(c.first?esc(c.first):locked?'locked':(c.bug>=18?'unsolved in rehearsal':''))+'</span><span class="cnt">'+(c.fixers?c.fixers+' fixed':'')+'</span></div>'}).join("");
  d.grid.forEach(c=>{if(c.first)seen[c.bug]=1});
  setTimeout(()=>document.querySelectorAll(".flash").forEach(e=>e.classList.remove("flash")),1500);
  $("feed").innerHTML=d.feed.slice(0,5).map(f=>'<div class="'+f.kind+'">'+esc(f.text)+'</div>').join("");
  $("rh").textContent=d.leader?d.leader+"'s AGENTS.md":"No leader yet";$("rp").textContent=d.leaderRules||"(empty)";
}
document.addEventListener("keydown",e=>{if(e.key==="r"||e.key==="R")$("rules").classList.toggle("on")});
load();setInterval(load,3000);
</script></body></html>`;
}
