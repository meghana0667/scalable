FROM node:20-alpine
# node:20-alpine chosen: opossum and pg are pure JS/pre-built binaries.
# Alpine avoids bundling glibc and build tools, shaving ~700MB off the image.
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY src/ ./src/
EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:3003/health || exit 1
CMD ["node", "src/index.js"]
