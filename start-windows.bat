@echo off
setlocal
title Tsukue
cd /d "%~dp0"

if not exist "scripts\start.mjs" goto :incomplete

where node >nul 2>nul
if not errorlevel 1 goto :start

rem Double-clicked files often can't see Node even though it's installed: version managers such as
rem fnm add it only in the PowerShell profile, and Explorer keeps the PATH from when you signed in.
rem So ask PowerShell, which loads the profile, and add the PATH that is saved in Windows right now.
echo Looking for Node.js...
set "NODE_EXE="
call :ask powershell
if not defined NODE_EXE call :ask pwsh
if defined NODE_EXE goto :found

rem Last resort: the usual install folders.
call :try "%ProgramFiles%\nodejs"
call :try "%ProgramW6432%\nodejs"
call :try "%LocalAppData%\Programs\nodejs"
call :try "%NVM_SYMLINK%"
call :try "%AppData%\fnm\aliases\default"
call :try "%LocalAppData%\Volta\bin"
call :try "%UserProfile%\scoop\apps\nodejs-lts\current"
call :try "%UserProfile%\scoop\apps\nodejs\current"
if not defined NODE_EXE goto :missing

:found
echo Using %NODE_EXE%
rem npm sits beside node and needs to find it too.
for %%F in ("%NODE_EXE%") do set "PATH=%%~dpF;%PATH%"

:start
node scripts\start.mjs
if errorlevel 1 pause
exit /b

:incomplete
echo.
echo Tsukue's other files are missing. If you opened this from inside the ZIP file,
echo right-click the ZIP, choose "Extract All", and run this file from the new folder.
echo.
pause
exit /b 1

:missing
echo.
echo Tsukue needs Node.js, and this file couldn't find it.
echo.
echo If you haven't installed it, get the LTS version from https://nodejs.org
echo and run this file again.
echo.
echo If you have, open PowerShell in this folder and type:  npm start
echo.
pause
exit /b 1

rem The marker keeps anything a profile prints from being mistaken for the answer.
:ask
for /f "tokens=1,* delims==" %%A in ('%1 -NoLogo -Command "$env:Path += ';' + [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User'); 'TSUKUE_NODE=' + (node -p process.execPath)" 2^>nul ^<nul') do if "%%A"=="TSUKUE_NODE" if exist "%%B" set "NODE_EXE=%%B"
exit /b

:try
if not defined NODE_EXE if exist "%~1\node.exe" set "NODE_EXE=%~1\node.exe"
exit /b
