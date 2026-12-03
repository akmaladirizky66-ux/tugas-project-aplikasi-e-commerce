'use strict';

const { createClient } = require('redis');

const redis = createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379',
  socket: {
    connectTimeout: 2000,
    reconnectStrategy: (retries) => retries < 3 ? 250 : false
  }
});

redis.on('error', (error) => {
  console.error(`Redis error: ${error.message}`);
});

const connectRedis = async () => {
  try {
    await redis.connect();
    console.log('Redis cache connected.');
  } catch (error) {
    console.error(`Redis is unavailable; product requests will bypass cache: ${error.message}`);
  }
};

const invalidateProductCache = async () => {
  if (!redis.isReady) return;

  try {
    const keys = [];
    for await (const key of redis.scanIterator({ MATCH: 'products:*', COUNT: 100 })) {
      keys.push(key);
    }
    if (keys.length) await redis.del(keys);
  } catch (error) {
    console.error(`Could not invalidate product cache: ${error.message}`);
  }
};

module.exports = { redis, connectRedis, invalidateProductCache };
