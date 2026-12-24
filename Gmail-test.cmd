@echo off
cd /d "%~dp0"
node --disable-warning=ExperimentalWarning --env-file=.env scripts/gmail-test.js
pause
