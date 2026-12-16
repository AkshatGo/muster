@echo off
setlocal
pushd "%~dp0" || exit /b 1

docker compose version >nul 2>&1
if errorlevel 1 (
    echo Docker Compose is required. Install Docker Desktop and run setup.bat first.
    goto :failed
)
docker info >nul 2>&1
if errorlevel 1 (
    echo Docker is not running. Start Docker Desktop and try again.
    goto :failed
)

docker compose -f deploy/docker-compose.yml up -d --wait
if errorlevel 1 goto :failed
if not defined MUSTER_PORT set "MUSTER_PORT=8080"
echo Console: http://localhost:%MUSTER_PORT%/console
echo Sign in as ops@example.com with workspace demo.
start "" "http://localhost:%MUSTER_PORT%/console"
popd
exit /b 0

:failed
echo Launch failed. Review the error above. Run setup.bat if this is your first launch.
popd
exit /b 1
