# My Private Diary sync server
# Build from the repository root so the shared API contract is included:
#   docker build -f server/Dockerfile -t diary-server .
FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

COPY shared ./shared
COPY server/src ./server/src
COPY server/scripts ./server/scripts
# Node needs to know these .ts files are ES modules.
RUN echo '{"type":"module"}' > package.json

WORKDIR /app/server
USER node
EXPOSE 8787
CMD ["node", "src/index.ts"]
