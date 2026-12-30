FROM node:24-alpine3.25
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --omit=dev
COPY main.js rooms.js server.js ./
USER node
CMD ["node", "main.js"]
