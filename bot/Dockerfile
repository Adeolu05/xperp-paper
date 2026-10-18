# @xPerpBot on any container host (Railway, Render, Fly). Node 22 runs the TypeScript directly.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.ts auth.ts ./
# Keep state.json on a mounted volume when the host offers one (set STATE_DIR to the mount path).
ENV NODE_ENV=production
CMD ["npm", "start"]
