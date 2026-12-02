FROM node:20-alpine
# node:20-alpine chosen: amqplib and mongoose have no native deps.
# This service is I/O-bound (queue consumer), not CPU-bound — slim image suffices.
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY src/ ./src/
EXPOSE 3004
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3004/health || exit 1
CMD ["node", "src/index.js"]
