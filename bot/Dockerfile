# @xPerpBot on any container host (Railway, Render, Fly). Node 22 runs the TypeScript directly.
# Build from the repo root (Railway: RAILWAY_DOCKERFILE_PATH=bot/Dockerfile), so the AI reader in lib/ comes along.
FROM node:22-alpine
WORKDIR /app
COPY bot/package.json bot/package-lock.json bot/
RUN cd bot && npm ci --omit=dev
COPY bot/index.ts bot/auth.ts bot/card.ts bot/tail.ts bot/
COPY lib/llmParse.ts lib/parse.ts lib/position.ts lib/
RUN echo '{"type":"module"}' > lib/package.json
# Keep state.json on a mounted volume when the host offers one (set STATE_DIR to the mount path).
ENV NODE_ENV=production
WORKDIR /app/bot
CMD ["npm", "start"]
