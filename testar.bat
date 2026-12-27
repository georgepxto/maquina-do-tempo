@echo off
rem Roda os testes, sem usar a internet. Com o banco desligado, os testes da API sao pulados.
cd /d "%~dp0api"
if not exist ".venv\Scripts\python.exe" (
    echo Rode o iniciar.bat primeiro, para criar o ambiente.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements-dev.txt
set PYTHONUTF8=1
".venv\Scripts\python.exe" -m pytest -ra
pause
