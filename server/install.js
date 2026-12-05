export const PRIMARY = "https://tram.cretu.dev";
export const FALLBACK = "";
export const GITHUB_DL = "https://github.com/cristicretu/tram-workshop/releases/download/v1";

const hostsFor = (origin) => ([PRIMARY, FALLBACK].includes(origin) ? [PRIMARY, FALLBACK] : [origin, PRIMARY, FALLBACK]).filter(Boolean);

export const installSh = (origin) => {
  const hosts = hostsFor(origin);
  return `#!/bin/sh
set -e
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) t=darwin-arm64 ;;
  Darwin-x86_64) t=darwin-x64 ;;
  Linux-x86_64) t=linux-x64 ;;
  Linux-aarch64|Linux-arm64) t=linux-arm64 ;;
  *) echo "Unsupported system: $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac
mkdir -p tram
cd tram
echo "Downloading the tram agent..."
ok=
for h in ${hosts.join(" ")}; do
  if curl -fL --compressed --progress-bar --connect-timeout 10 "$h/dl/tram-agent-$t" -o tram-agent; then ok=1; break; fi
done
if [ -z "$ok" ]; then
  curl -fL --progress-bar --connect-timeout 15 "${GITHUB_DL}/tram-agent-$t.gz" -o tram-agent.gz
  gunzip -f tram-agent.gz
fi
chmod +x tram-agent
printf '%s\\n' "${hosts[0]}" > .server
echo
echo "Done. Now run:"
echo "  cd tram && ./tram-agent"
`;
};

export const installPs1 = (origin) => {
  const hosts = hostsFor(origin);
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
New-Item -ItemType Directory -Force tram | Out-Null
Set-Location tram
Write-Host 'Downloading the tram agent...'
$ok = $false
foreach ($h in @(${hosts.map((h) => `'${h}'`).join(", ")})) {
  curl.exe -fL --compressed --progress-bar --connect-timeout 10 "$h/dl/tram-agent-windows-x64.exe" -o tram-agent.exe
  if ($LASTEXITCODE -eq 0) { $ok = $true; break }
}
if (-not $ok) {
  curl.exe -fL --progress-bar --connect-timeout 15 '${GITHUB_DL}/tram-agent-windows-x64.exe.gz' -o tram-agent.exe.gz
  if ($LASTEXITCODE -ne 0) { throw 'Download failed. Check your internet connection and try again.' }
  $in = [IO.File]::OpenRead((Resolve-Path tram-agent.exe.gz))
  $out = [IO.File]::Create((Join-Path (Get-Location) 'tram-agent.exe'))
  $gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
  $gz.CopyTo($out); $gz.Close(); $out.Close(); $in.Close()
  Remove-Item tram-agent.exe.gz
}
Set-Content -Path .server -Value '${hosts[0]}' -Encoding ascii
Write-Host ''
Write-Host 'Done. Now run:'
Write-Host '  .\\tram-agent'
`;
};
