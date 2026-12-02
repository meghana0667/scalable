FROM node:20-alpine
# node:20-alpine chosen: ~180MB vs ~900MB for full node image.
# Alpine is sufficient — no native build deps needed for pg/sequelize.
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY src/ ./src/
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3001/health || exit 1
CMD ["node", "src/index.js"]
