export const landingHtml = (origin) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>tram workshop</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f0f0f0;color:#111;font:17px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:28px 20px}
main{max-width:640px;margin:0 auto}h1{font-size:30px;line-height:1.15;margin:0 0 4px}.sub{color:#555;margin:0 0 28px}
h2{font-size:15px;color:#555;margin:22px 0 6px;font-weight:600}
.cmd{display:flex;gap:8px;align-items:stretch;background:#fff;border:1px solid #d6d6d6;border-radius:12px;padding:6px 6px 6px 14px}
code{font:14px/1.4 ui-monospace,Menlo,Consolas,monospace;flex:1;align-self:center;overflow-x:auto;white-space:nowrap;padding:8px 0}
button{font:inherit;font-size:14px;border:0;border-radius:8px;background:#111;color:#fff;padding:0 14px;cursor:pointer}
button.ok{background:#1e8e3e}ol{padding-left:22px;margin:26px 0 0}li{margin:6px 0}
a{color:#1a73e8}
</style></head><body><main>
<h1>tram workshop</h1><p class="sub">DevFest Cluj-Napoca 2026</p>
<h2>Windows (PowerShell)</h2><div class="cmd"><code>irm ${origin}/install.ps1 | iex</code><button>Copy</button></div>
<h2>Mac, Linux or WSL</h2><div class="cmd"><code>curl -fsSL ${origin}/install | sh</code><button>Copy</button></div>
<ol><li><code style="flex:none">cd tram</code></li>
<li>Run <code style="flex:none">./tram-agent</code> (Windows: <code style="flex:none">.\\tram-agent</code>)</li>
<li>Type your name and the workshop code from the slide.</li></ol>
<p style="margin-top:26px"><a href="/board">Live board</a></p>
</main><script>
for(const b of document.querySelectorAll("button"))b.onclick=async()=>{await navigator.clipboard.writeText(b.previousElementSibling.textContent);b.textContent="Copied";b.classList.add("ok");setTimeout(()=>{b.textContent="Copy";b.classList.remove("ok")},1500)};
</script></body></html>`;
