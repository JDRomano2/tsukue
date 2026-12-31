@echo off
title Tsukue
cd /d "%~dp0"

if not exist "scripts\start.mjs" (
  echo.
  echo Tsukue's other files are missing. If you opened this from inside the ZIP file,
  echo right-click the ZIP, choose "Extract All", and run this file from the new folder.
  echo.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Tsukue needs Node.js, which isn't installed yet.
  echo Install the LTS version from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

node scripts\start.mjs
if errorlevel 1 pause
