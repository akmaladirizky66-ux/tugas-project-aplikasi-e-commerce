'use strict';

require('dotenv').config();

const { app } = require('./app');
const { sequelize } = require('./config/database');
const { connectRedis, redis } = require('./services/cache');

const port = Number.parseInt(process.env.PORT || '3000', 10);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}

const start = async () => {
  await sequelize.authenticate();
  await sequelize.sync();
  await connectRedis();

  const server = app.listen(port, () => {
    console.log(`BelanjaKu API listening on http://localhost:${port}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      if (redis.isOpen) await redis.quit();
      await sequelize.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start().catch((error) => {
  console.error('Could not start BelanjaKu API:', error);
  process.exitCode = 1;
});
