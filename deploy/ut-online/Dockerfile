# Servidor do online do Road to Ultimate. Construa da raiz do repositório:
#   docker build -f deploy/ut-online/Dockerfile -t rtm-ut-online .
# Funciona em ARM (Oracle A1) e x86 (Hostinger): a única dependência é JavaScript puro.
FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
WORKDIR /app
COPY deploy/ut-online/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server ./server
COPY src ./src
COPY scripts/ut-online-server.ts ./scripts/ut-online-server.ts
# O .dockerignore ao lado deixa passar só o que a engine lê; texturas e malhas da tela ficam no R2.
COPY public/maps3d ./public/maps3d
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "scripts/ut-online-server.ts"]
