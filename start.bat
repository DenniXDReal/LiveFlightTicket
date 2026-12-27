@echo off
title SIA Student Flight Tracker
cd /d "%~dp0"
start "" "http://localhost:8765"
py scripts\serve.py 8765
pause
