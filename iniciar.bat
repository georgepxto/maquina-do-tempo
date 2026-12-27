@echo off
rem Prepara o ambiente, sobe o banco no Docker e inicia a API.
cd /d "%~dp0"

if not exist ".env" copy ".env.example" ".env" >nul

docker info >nul 2>nul
if errorlevel 1 (
    echo O Docker nao esta rodando. Abra o Docker Desktop, espere iniciar e tente de novo.
    pause
    exit /b 1
)

echo Subindo o banco e o Ollama. Na primeira vez, sao alguns GB de download e demora...
docker compose up -d --wait
if errorlevel 1 (
    echo.
    echo O banco ou o Ollama nao subiu. Veja o erro acima.
    pause
    exit /b 1
)

for %%m in (bge-m3 qwen3:8b) do (
    docker compose exec -T ollama ollama show %%m >nul 2>nul || (
        echo Baixando o modelo %%m. O bge-m3 tem 1,2 GB e o qwen3:8b, 5,2 GB...
        docker compose exec -T ollama ollama pull %%m
    )
    docker compose exec -T ollama ollama show %%m >nul 2>nul || (
        echo.
        echo O modelo %%m nao foi baixado. Confira a internet e tente de novo.
        pause
        exit /b 1
    )
)

cd api
if not exist ".venv\Scripts\python.exe" (
    echo Criando o ambiente virtual...
    where py >nul 2>nul && (py -3 -m venv .venv) || (python -m venv .venv)
)
if not exist ".venv\Scripts\python.exe" (
    echo.
    echo Nao foi possivel criar o ambiente. Confira se o Python esta instalado.
    pause
    exit /b 1
)

echo Conferindo as dependencias...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements.txt
if errorlevel 1 (
    echo.
    echo A instalacao das dependencias falhou. Veja o erro acima.
    pause
    exit /b 1
)

rem Abre a documentacao no navegador depois de alguns segundos.
start "" /min cmd /c "timeout /t 5 /nobreak >nul & start http://127.0.0.1:8000/docs"

echo.
echo API em http://127.0.0.1:8000/docs  -  para parar: Ctrl+C
echo O banco e o Ollama continuam rodando. Para desligar: docker compose stop
set PYTHONUTF8=1
".venv\Scripts\python.exe" -m fastapi dev app/main.py
pause
