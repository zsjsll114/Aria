@echo off
setlocal
cd /d "%~dp0" || exit /b 1
python -I "%~dp0scripts\restart_aria.py" %*
exit /b %errorlevel%
