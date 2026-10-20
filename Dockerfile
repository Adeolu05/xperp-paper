# The web app on Railway. The bot has its own image (bot/Dockerfile, set by RAILWAY_DOCKERFILE_PATH on that service).
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# NEXT_PUBLIC_* values go into the browser bundle at build time. Railway passes a service variable to the build
# only when the Dockerfile declares it as an ARG.
ARG NEXT_PUBLIC_BASE_URL
ARG NEXT_PUBLIC_BOT_HANDLE
ARG NEXT_PUBLIC_CARD_THEME
ARG NEXT_PUBLIC_HL_WS_URL
ARG NEXT_PUBLIC_PRICE_SOURCE
ARG NEXT_PUBLIC_PRIVY_APP_ID
ARG NEXT_PUBLIC_PYTH_HERMES_URL
ARG NEXT_PUBLIC_REAL_TAIL
ARG NEXT_PUBLIC_SOLANA_RPC_URL
RUN npm run build
ENV NODE_ENV=production
# next start listens on $PORT (8080 on Railway, set on the service).
CMD ["npm", "start"]
