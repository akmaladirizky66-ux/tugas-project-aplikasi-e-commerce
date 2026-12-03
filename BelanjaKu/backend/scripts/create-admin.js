'use strict';

require('dotenv').config();

const bcrypt = require('bcryptjs');
const { sequelize } = require('../src/config/database');
const { User } = require('../src/models');

const createAdmin = async () => {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Set ADMIN_EMAIL to a valid email address.');
  }
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('Set ADMIN_PASSWORD to 12-72 UTF-8 bytes.');
  }

  await sequelize.authenticate();
  await sequelize.sync();
  const existing = await User.findOne({ where: { email } });
  if (existing) throw new Error('An account with this email already exists.');

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await User.create({ name: 'BelanjaKu Admin', email, passwordHash, role: 'admin' });
  console.log(`Administrator created: ${admin.email}`);
};

createAdmin()
  .catch((error) => {
    console.error('Could not create administrator:', error.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
