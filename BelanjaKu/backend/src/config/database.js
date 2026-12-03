'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Sequelize } = require('sequelize');

const storage = path.resolve(process.env.DB_STORAGE || 'backend/data/belanjaku.sqlite');
fs.mkdirSync(path.dirname(storage), { recursive: true });

const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage,
  logging: false,
  pool: {
    max: 1,
    min: 0,
    idle: 10000
  }
});

module.exports = { sequelize, storage };
