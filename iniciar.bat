@echo off
rem Prepara o ambiente, sobe o banco e a IA no Docker e inicia a API e a tela.
cd /d "%~dp0"

if not exist ".env" copy ".env.example" ".env" >nul

rem Cria a chave da API na primeira vez. Ela fica so no .env, fora do Git.
findstr /r "^CHAVE_API=." ".env" >nul || powershell -NoProfile -Command "$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); Add-Content -Encoding ascii .env ('CHAVE_API=' + [BitConverter]::ToString($b).Replace('-', '').ToLower())"

where npm >nul 2>nul
if errorlevel 1 (
    echo O Node.js nao foi encontrado. Instale em https://nodejs.org e tente de novo.
    pause
    exit /b 1
)

docker info >nul 2>nul
if errorlevel 1 (
    echo O Docker nao esta rodando. Abra o Docker Desktop, espere iniciar e tente de novo.
    pause
    exit /b 1
)

echo Subindo o banco e o Ollama. Na primeira vez, sao alguns GB de download e demora...
docker compose up -d --wait banco ollama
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

set PYTHONUTF8=1
rem Na mesma janela: fechar a janela encerra a API e a tela juntas.
start "" /b ".venv\Scripts\python.exe" -m uvicorn app.main:app --port 8000 --reload --no-access-log --log-level warning

cd ..\web
echo Conferindo as dependencias da tela...
call npm ci --no-audit --no-fund --loglevel=error
if errorlevel 1 (
    echo.
    echo A instalacao da tela falhou. Veja o erro acima.
    pause
    exit /b 1
)

echo.
echo Neste computador: http://127.0.0.1:5173    API: http://127.0.0.1:8000/docs
echo No celular, no mesmo Wi-Fi: o endereco que aparecer abaixo em "Network".
echo Se o Windows perguntar, permita o acesso so em redes privadas.
echo Para parar, feche esta janela.
echo O banco e o Ollama continuam rodando. Para desligar: docker compose stop
call npm run app
pause
