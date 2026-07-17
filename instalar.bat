@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Instalando dependencias...
call npm install
if errorlevel 1 goto erro

echo Instalando o navegador Chromium do Playwright...
call npx playwright install chromium
if errorlevel 1 goto erro

echo.
echo Instalacao concluida.
pause
exit /b 0

:erro
echo.
echo Ocorreu um erro durante a instalacao.
pause
exit /b 1
