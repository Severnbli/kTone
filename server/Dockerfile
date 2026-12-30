FROM node:24-alpine3.25
WORKDIR /app
COPY server/package*.json ./server/
WORKDIR /app/server
RUN npm ci --ignore-scripts --omit=dev
COPY server/main.js server/rooms.js server/server.js ./
COPY web/src/score/model.ts web/src/score/timeline.ts web/src/score/shared.ts /app/web/src/score/
COPY web/src/party/pitch.ts /app/web/src/party/
USER node
CMD ["node", "main.js"]
