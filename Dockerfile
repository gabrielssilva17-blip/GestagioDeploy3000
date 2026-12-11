# ============================================================================
# Gestágio — Imagem do Backend (API Node.js)
# ============================================================================
FROM node:20-alpine

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./

# Frontend estático, servido pelo app.js a partir de /app
COPY *.html /app/
COPY css/ /app/css/
COPY js/ /app/js/

USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]
