@echo off
cd /d "%~dp0"
if not exist node_modules\vite call npm ci
if not exist dist\index.html call npm run build
call npm run preview -- --host 127.0.0.1 --port 4182 --strictPort --open
