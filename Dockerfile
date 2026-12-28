# O site de portfólio: a tela e os dados gravados, sem API, banco nem IA.
# Para o projeto completo, use o docker-compose.yml.
FROM node:22-alpine AS build
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ .
RUN npx tsc --noEmit && npx vite build --mode vitrine

FROM caddy:2-alpine
# O Caddy vem com permissão para usar portas abaixo de 1024. Aqui ela não faz falta, e
# plataformas que tiram essa permissão do container impediriam o programa de abrir.
RUN setcap -r /usr/bin/caddy
COPY vitrine/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /srv
COPY vitrine/dados /srv/dados
USER 1000
EXPOSE 3000
