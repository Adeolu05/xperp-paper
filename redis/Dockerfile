# Redis for the web app on Fly, reachable only on Fly's private network (xperp-redis.internal:6379).
# Data on the redis_data disk. Candle keys carry a TTL and nothing else big does, so volatile-lru
# drops old candles when memory runs out and never the ledger or the feed.
FROM redis:7.4-alpine
CMD ["sh", "-c", "exec redis-server --dir /data --appendonly yes --bind '* -::*' --protected-mode no --requirepass \"$REDIS_PASSWORD\" --maxmemory 400mb --maxmemory-policy volatile-lru"]
