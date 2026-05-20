@echo off
setlocal

echo Stopping Fabric AI servers...

:: Kill process on port 3001 (backend)
for /f "tokens=5" %%P in ('netstat -aon 2^>nul ^| findstr /R ":3001 "') do (
    if not "%%P"=="0" (
        taskkill /F /PID %%P > nul 2>&1
    )
)

:: Kill process on port 5173 (frontend / Vite)
for /f "tokens=5" %%P in ('netstat -aon 2^>nul ^| findstr /R ":5173 "') do (
    if not "%%P"=="0" (
        taskkill /F /PID %%P > nul 2>&1
    )
)

echo.
echo  Fabric AI stopped.
echo.
timeout /t 3 /nobreak > nul

endlocal
