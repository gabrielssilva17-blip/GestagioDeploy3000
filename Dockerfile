# ============================================================================
# Gestágio — Imagem do Backend (API Node.js)
# ============================================================================
FROM node:20-alpine

WORKDIR /app/backend

# Instala dependências primeiro (cache de camada).
COPY backend/package*.json ./
RUN npm ci --omit=dev

# Copia o código do backend (backend/.env fica fora: ver .dockerignore).
COPY backend/ ./

# Executa sem privilégios de root.
USER node

ENV NODE_ENV=production
EXPOSE 3000

# Healthcheck interno do container.
# live = processo responde; o docker-compose usa /api/health/ready (banco + esquema).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health/live || exit 1

CMD ["node", "server.js"]
