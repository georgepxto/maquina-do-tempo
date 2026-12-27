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
start "Maquina do Tempo - API" cmd /k ".venv\Scripts\python.exe -m fastapi dev app/main.py"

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
echo Tela: http://127.0.0.1:5173    API: http://127.0.0.1:8000/docs
echo Para parar, feche esta janela e a da API.
echo O banco e o Ollama continuam rodando. Para desligar: docker compose stop
if /i "%~1"=="celular" (
    echo.
    echo No celular, na mesma rede Wi-Fi, abra o endereco que aparecer em "Network".
    echo Se o Windows perguntar, permita o acesso so em redes privadas.
    call npm run app:celular
) else (
    call npm run app
)
pause
