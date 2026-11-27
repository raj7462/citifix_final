FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p uploads && chown -R node:node uploads
USER node
EXPOSE 5000
CMD ["node", "src/server.js"]
