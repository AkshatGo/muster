@echo off
setlocal
pushd "%~dp0" || exit /b 1

docker compose version >nul 2>&1
if errorlevel 1 (
    echo Docker Compose is required. Install Docker Desktop and try again.
    goto :failed
)
docker info >nul 2>&1
if errorlevel 1 (
    echo Docker is not running. Start Docker Desktop and try again.
    goto :failed
)

docker compose -f deploy/docker-compose.yml up -d --build --wait
if errorlevel 1 goto :failed
docker compose -f deploy/docker-compose.yml run --rm api seed
if errorlevel 1 goto :failed

echo Setup complete. Save the API keys printed above.
echo Sign in as ops@example.com with workspace demo.
echo Run launch.bat to open the console.
popd
exit /b 0

:failed
echo Setup failed. Review the error above, then run setup.bat again.
popd
exit /b 1
