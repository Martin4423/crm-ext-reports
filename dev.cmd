@echo off
rem Vyvojove prikazy (docs/extensions.md, Vyvojova smycka): najde JDK 25 a spusti Dev.java.
rem   dev up        cele prostredi v jednom terminalu
rem   dev help      vsechny prikazy
rem JDK mimo obvykla umisteni: set CRM_JAVA_HOME=C:\cesta\k\jdk-25
rem Stejny soubor je v repozitarich rozsireni: Dev.java tam prichazi z balicku @arnoldcss/sdk (docs/packages.md).
setlocal
pushd "%~dp0"
set "SCRIPT=scripts\Dev.java"
if exist "%SCRIPT%" goto :jdk
set "SCRIPT=frontend\node_modules\@arnoldcss\sdk\dev\scripts\Dev.java"
rem repozitar rozsireni: dev upgrade <verze> nejdriv nainstaluje cilove @arnoldcss/sdk (upgrade bezi z jeho Dev.java)
if /i not "%~1"=="upgrade" goto :installed
if "%~2"=="" goto :installed
echo Installing @arnoldcss/sdk@%~2 1>&2
pushd frontend
call npm install --save-dev --save-exact --no-audit --no-fund "@arnoldcss/sdk@%~2"
popd
:installed
if exist "%SCRIPT%" goto :jdk
rem npm ci podle package-lock.json; novy repozitar ho jeste nema (vznikne a patri do commitu)
set "INSTALL=ci"
if not exist "frontend\package-lock.json" set "INSTALL=install"
echo Installing frontend dependencies with @arnoldcss/sdk (npm %INSTALL%) 1>&2
pushd frontend
call npm %INSTALL%
popd
:jdk
set "JDK="
if defined CRM_JAVA_HOME set "JDK=%CRM_JAVA_HOME%"
if not defined JDK if defined JAVA_HOME call :check "%JAVA_HOME%"
if not defined JDK for /d %%D in ("%ProgramFiles%\Java\jdk-25*" "%ProgramFiles%\Eclipse Adoptium\jdk-25*" "%ProgramFiles%\Microsoft\jdk-25*" "%ProgramFiles%\Zulu\zulu-25*" "%USERPROFILE%\.jdks\*25*") do call :check "%%~D"
if not defined JDK goto :missing
"%JDK%\bin\java.exe" "%SCRIPT%" %*
set "CODE=%ERRORLEVEL%"
popd
exit /b %CODE%

:missing
echo JDK 25 not found. Install it or set CRM_JAVA_HOME to its folder. 1>&2
popd
exit /b 1

:check
if defined JDK exit /b 0
set "CANDIDATE=%~1"
if "%CANDIDATE:~-1%"=="\" set "CANDIDATE=%CANDIDATE:~0,-1%"
if not exist "%CANDIDATE%\bin\java.exe" exit /b 0
findstr /r /b /c:"JAVA_VERSION=.25" "%CANDIDATE%\release" >nul 2>&1 && set "JDK=%CANDIDATE%"
exit /b 0
