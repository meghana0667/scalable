FROM node:20-alpine
# node:20-alpine chosen: this is a tiny mock service with no native deps.
# Alpine keeps the image under 100MB; ideal for a test/demo helper.
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY src/ ./src/
EXPOSE 3005
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3005/health || exit 1
CMD ["node", "src/index.js"]
