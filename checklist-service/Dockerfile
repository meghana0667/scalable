FROM node:20-alpine
# node:20-alpine chosen: mongoose has no native deps, so Alpine is ideal.
# Keeps the image small (~180MB) compared to node:20-slim (~250MB).
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY src/ ./src/
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3002/health || exit 1
CMD ["node", "src/index.js"]
