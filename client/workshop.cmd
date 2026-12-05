@echo off
rem No Lua or bash on Windows? This opens a Linux shell with everything installed. Needs Docker Desktop.
docker build -q -t tram-workshop . >nul || exit /b 1
for %%I in ("%cd%") do set HERE=%%~nxI
docker run --rm -it -v "%cd%\..:/workspace" -w "/workspace/%HERE%" tram-workshop bash
