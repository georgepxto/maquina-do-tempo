@echo off
rem Grava o historico e as respostas da IA para o site de portfolio, em vitrine\dados.
rem Deixe o iniciar.bat aberto antes de rodar este.
cd /d "%~dp0api"
if not exist ".venv\Scripts\python.exe" (
    echo Abra o iniciar.bat primeiro e deixe a janela dele aberta.
    pause
    exit /b 1
)
set PYTHONUTF8=1
".venv\Scripts\python.exe" gravar.py %*
pause
