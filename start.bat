@echo off
echo Starting Fabric AI...
start /b "" node C:\Ha\dloom\fabric-ai-v2\backend\server.js
echo Waiting for backend (Neon may need time to wake up)...

set ATTEMPTS=0
:WAIT
set /a ATTEMPTS+=1
if %ATTEMPTS% gtr 15 (
    echo Warning: backend did not respond within 30 seconds, opening browser anyway...
    goto OPEN
)
timeout /t 2 /nobreak >nul
curl -s http://localhost:3001/api/health >nul 2>&1
if %errorlevel% neq 0 goto WAIT

echo Backend ready!
:OPEN
start /b "" cmd /c "cd C:\Ha\dloom\fabric-ai-v2\frontend && npm run dev"
timeout /t 4 /nobreak >nul
start http://localhost:5173
exit
