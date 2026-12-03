'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');
const { Op } = require('sequelize');
const { sequelize, storage } = require('./config/database');
const { Order, OrderItem, Product, User } = require('./models');
const { invalidateProductCache, redis } = require('./services/cache');
const { jwt, secret, requireAuth, requireAdmin } = require('./middleware/auth');

const app = express();
const backupDirectory = path.resolve(process.env.BACKUP_DIRECTORY || 'backend/backups');
const cacheTtlSeconds = 60;
const shippingFee = Number.parseInt(process.env.SHIPPING_FEE || '12000', 10);

if (!Number.isSafeInteger(shippingFee) || shippingFee < 0) {
  throw new Error('SHIPPING_FEE must be a non-negative integer in rupiah.');
}

app.disable('x-powered-by');
app.use(helmet());

const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5500,http://127.0.0.1:5500')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed by CORS.'));
  }
}));
app.use(express.json({ limit: '20kb' }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }));

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false
});

const asyncRoute = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

const cleanString = (value, maxLength) => (
  typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;

const validateProduct = (body, partial = false) => {
  const errors = [];
  const product = {};
  const fields = ['name', 'description', 'category', 'price', 'stock', 'imageUrl', 'active'];

  if (!partial || Object.hasOwn(body, 'name')) {
    product.name = cleanString(body.name, 160);
    if (!product.name) errors.push('name is required.');
  }
  if (!partial || Object.hasOwn(body, 'description')) {
    product.description = cleanString(body.description, 2000);
  }
  if (!partial || Object.hasOwn(body, 'category')) {
    product.category = cleanString(body.category, 80);
    if (!product.category) errors.push('category is required.');
  }
  if (!partial || Object.hasOwn(body, 'price')) {
    product.price = Number(body.price);
    if (!Number.isSafeInteger(product.price) || product.price < 1) errors.push('price must be a positive integer in rupiah.');
  }
  if (!partial || Object.hasOwn(body, 'stock')) {
    product.stock = Number(body.stock);
    if (!Number.isSafeInteger(product.stock) || product.stock < 0) errors.push('stock must be a non-negative integer.');
  }
  if (Object.hasOwn(body, 'imageUrl')) {
    product.imageUrl = body.imageUrl === null ? null : cleanString(body.imageUrl, 500);
  } else if (!partial) {
    product.imageUrl = null;
  }
  if (Object.hasOwn(body, 'active')) {
    if (typeof body.active !== 'boolean') errors.push('active must be a boolean.');
    else product.active = body.active;
  } else if (!partial) {
    product.active = true;
  }

  for (const key of Object.keys(body)) {
    if (!fields.includes(key)) errors.push(`unknown product field: ${key}.`);
  }

  return { product, errors };
};

const productCacheKey = (query) => {
  const digest = crypto.createHash('sha256').update(JSON.stringify(query)).digest('hex');
  return `products:${digest}`;
};

const loadProductPage = async (query) => {
  const where = { active: true };
  if (query.category) where.category = query.category;
  if (query.search) where.name = { [Op.like]: `%${query.search}%` };

  const result = await Product.findAndCountAll({
    where,
    limit: query.limit,
    offset: (query.page - 1) * query.limit,
    order: [['createdAt', 'DESC']]
  });

  return {
    data: result.rows,
    pagination: {
      page: query.page,
      limit: query.limit,
      total: result.count,
      pages: Math.ceil(result.count / query.limit)
    }
  };
};

const getProductPage = async (query) => {
  const key = productCacheKey(query);
  if (redis.isReady) {
    try {
      const cached = await redis.get(key);
      if (cached) return { payload: JSON.parse(cached), cache: 'HIT' };
    } catch (error) {
      console.error(`Could not read product cache: ${error.message}`);
    }
  }

  const payload = await loadProductPage(query);
  if (redis.isReady) {
    try {
      await redis.set(key, JSON.stringify(payload), { EX: cacheTtlSeconds });
      return { payload, cache: 'MISS' };
    } catch (error) {
      console.error(`Could not write product cache: ${error.message}`);
    }
  }
  return { payload, cache: 'BYPASS' };
};

const makeBackupName = () => `backup-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.sqlite`;

const createDatabaseSnapshot = async (destination) => {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const sqlPath = destination.replace(/'/g, "''");
  await sequelize.query(`VACUUM INTO '${sqlPath}'`);
};

const verifyDatabaseSnapshot = async (snapshotPath) => {
  const { Sequelize } = require('sequelize');
  const snapshot = new Sequelize({ dialect: 'sqlite', storage: snapshotPath, logging: false });

  try {
    await snapshot.authenticate();
    const [integrityRows] = await snapshot.query('PRAGMA integrity_check');
    if (integrityRows[0]?.integrity_check !== 'ok') {
      throw new Error('Backup failed SQLite integrity_check.');
    }

    const [tables] = await snapshot.query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('Products', 'Orders', 'OrderItems', 'Users')"
    );
    if (tables.length !== 4) throw new Error('Backup is missing required BelanjaKu tables.');
  } finally {
    await snapshot.close();
  }
};

app.get('/api/health', asyncRoute(async (req, res) => {
  await sequelize.authenticate();
  res.json({
    status: 'ok',
    database: 'connected',
    redis: redis.isReady ? 'connected' : 'unavailable'
  });
}));

app.get('/api/checkout/config', (req, res) => {
  res.json({ shippingFee });
});

app.post('/api/auth/register', authRateLimit, asyncRoute(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const name = cleanString(body.name, 100);
  const email = cleanString(body.email, 254).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!name || !validEmail(email) || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({
      error: 'Provide a name, valid email, and password between 8 and 72 UTF-8 bytes.'
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const user = await User.create({ name, email, passwordHash, role: 'customer' });
    const token = jwt.sign({}, secret, { subject: user.id, expiresIn: '2h' });
    return res.status(201).json({ user, token });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    throw error;
  }
}));

app.post('/api/auth/login', authRateLimit, asyncRoute(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const email = cleanString(body.email, 254).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const user = await User.unscoped().findOne({ where: { email } });

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = jwt.sign({}, secret, { subject: user.id, expiresIn: '2h' });
  return res.json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    token
  });
}));

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/products', asyncRoute(async (req, res) => {
  const search = cleanString(req.query.search, 100);
  const category = cleanString(req.query.category, 80);
  const page = Number.parseInt(req.query.page || '1', 10);
  const limit = Number.parseInt(req.query.limit || '12', 10);

  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    return res.status(400).json({ error: 'page must be positive and limit must be between 1 and 50.' });
  }

  const query = { search, category, page, limit };
  const result = await getProductPage(query);
  res.set('X-Cache', result.cache);
  return res.json(result.payload);
}));

app.get('/api/products/benchmark', asyncRoute(async (req, res) => {
  if (!redis.isReady) return res.status(503).json({ error: 'Redis must be connected to run the cache benchmark.' });

  const iterations = Number.parseInt(req.query.iterations || '20', 10);
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > 50) {
    return res.status(400).json({ error: 'iterations must be between 1 and 50.' });
  }

  const query = { search: '', category: '', page: 1, limit: 12 };
  const key = productCacheKey(query);
  const initial = await getProductPage(query);
  if (initial.cache === 'BYPASS') return res.status(503).json({ error: 'Redis cache is unavailable.' });

  const cachedStart = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    const cached = await redis.get(key);
    if (cached) JSON.parse(cached);
  }
  const cachedMs = performance.now() - cachedStart;

  const databaseStart = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    await loadProductPage(query);
  }
  const databaseMs = performance.now() - databaseStart;

  return res.json({
    iterations,
    averageMilliseconds: {
      redisCache: Number((cachedMs / iterations).toFixed(3)),
      database: Number((databaseMs / iterations).toFixed(3))
    },
    totalMilliseconds: {
      redisCache: Number(cachedMs.toFixed(3)),
      database: Number(databaseMs.toFixed(3))
    }
  });
}));

app.post('/api/products', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const { product, errors } = validateProduct(isRecord(req.body) ? req.body : {});
  if (errors.length) return res.status(400).json({ error: 'Invalid product.', details: errors });

  const created = await Product.create(product);
  await invalidateProductCache();
  return res.status(201).json({ data: created });
}));

app.patch('/api/products/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const { product, errors } = validateProduct(isRecord(req.body) ? req.body : {}, true);
  if (errors.length) return res.status(400).json({ error: 'Invalid product.', details: errors });

  const existing = await Product.findByPk(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Product not found.' });

  await existing.update(product);
  await invalidateProductCache();
  return res.json({ data: existing });
}));

app.delete('/api/products/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const existing = await Product.findByPk(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Product not found.' });

  await existing.update({ active: false });
  await invalidateProductCache();
  return res.status(204).end();
}));

app.post('/api/orders', asyncRoute(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const customer = body.customer;
  const items = body.items;
  const customerName = cleanString(customer?.name, 100);
  const email = cleanString(customer?.email, 254).toLowerCase();
  const address = cleanString(customer?.address, 500);
  const city = cleanString(customer?.city, 100);
  const postalCode = cleanString(customer?.postalCode, 20);
  const paymentMethod = customer?.paymentMethod;

  if (!customerName || !validEmail(email) || !address || !city || !postalCode) {
    return res.status(400).json({ error: 'Valid customer name, email, address, city, and postal code are required.' });
  }
  if (!['Bank Transfer', 'E-Wallet', 'COD'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'paymentMethod must be Bank Transfer, E-Wallet, or COD.' });
  }
  if (!Array.isArray(items) || items.length < 1 || items.length > 25) {
    return res.status(400).json({ error: 'Provide between 1 and 25 order items.' });
  }

  const quantities = new Map();
  for (const item of items) {
    if (!item || typeof item.productId !== 'string' || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      return res.status(400).json({ error: 'Each item needs a productId and quantity between 1 and 100.' });
    }
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  }

  const created = await sequelize.transaction(async (transaction) => {
    const products = await Product.findAll({
      where: { id: { [Op.in]: [...quantities.keys()] }, active: true },
      transaction
    });
    if (products.length !== quantities.size) {
      const error = new Error('One or more products are unavailable.');
      error.status = 400;
      throw error;
    }

    const lineItems = products.map((product) => {
      const quantity = quantities.get(product.id);
      if (product.stock < quantity) {
        const error = new Error(`Insufficient stock for ${product.name}.`);
        error.status = 409;
        throw error;
      }
      return {
        product,
        quantity,
        productName: product.name,
        unitPrice: product.price,
        lineTotal: product.price * quantity
      };
    });
    const subtotal = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
    if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(subtotal + shippingFee)) {
      const error = new Error('Order total is outside the supported range.');
      error.status = 400;
      throw error;
    }

    const order = await Order.create({
      customerName,
      email,
      address,
      city,
      postalCode,
      paymentMethod,
      subtotal,
      shipping: shippingFee,
      total: subtotal + shippingFee
    }, { transaction });

    for (const item of lineItems) {
      await item.product.decrement('stock', { by: item.quantity, transaction });
    }
    await OrderItem.bulkCreate(lineItems.map((item) => ({
      OrderId: order.id,
      ProductId: item.product.id,
      productName: item.productName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal
    })), { transaction });

    return order;
  });

  const order = await Order.findByPk(created.id, { include: [{ model: OrderItem, as: 'items' }] });
  await invalidateProductCache();
  return res.status(201).json({ data: order });
}));

app.get('/api/orders', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const orders = await Order.findAll({
    include: [{ model: OrderItem, as: 'items' }],
    order: [['createdAt', 'DESC']],
    limit: 100
  });
  return res.json({ data: orders });
}));

app.get('/api/orders/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const order = await Order.findByPk(req.params.id, { include: [{ model: OrderItem, as: 'items' }] });
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  return res.json({ data: order });
}));

app.get('/api/admin/backups', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  await fs.mkdir(backupDirectory, { recursive: true });
  const entries = await fs.readdir(backupDirectory, { withFileTypes: true });
  const backups = await Promise.all(entries
    .filter((entry) => entry.isFile() && /^backup-\d+-[a-f0-9]{8}\.sqlite$/.test(entry.name))
    .map(async (entry) => {
      const stats = await fs.stat(path.join(backupDirectory, entry.name));
      return { name: entry.name, sizeBytes: stats.size, createdAt: stats.mtime.toISOString() };
    }));
  return res.json({ data: backups });
}));

app.post('/api/admin/backups', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  await fs.mkdir(backupDirectory, { recursive: true });
  const name = makeBackupName();
  const destination = path.join(backupDirectory, name);
  await createDatabaseSnapshot(destination);
  return res.status(201).json({ data: { name, createdAt: new Date().toISOString() } });
}));

app.post('/api/admin/backups/:name/restore', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const name = req.params.name;
  if (!/^backup-\d+-[a-f0-9]{8}\.sqlite$/.test(name)) {
    return res.status(400).json({ error: 'Invalid backup name.' });
  }

  const source = path.join(backupDirectory, name);
  const sourceStats = await fs.lstat(source).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!sourceStats || !sourceStats.isFile() || sourceStats.isSymbolicLink()) {
    return res.status(404).json({ error: 'Backup not found.' });
  }
  await verifyDatabaseSnapshot(source);

  let attached = false;
  try {
    await sequelize.query('ATTACH DATABASE $snapshotPath AS restore_source', {
      bind: { snapshotPath: source }
    });
    attached = true;

    await sequelize.transaction(async (transaction) => {
      for (const statement of [
        'DELETE FROM "OrderItems"',
        'DELETE FROM "Orders"',
        'DELETE FROM "Users"',
        'DELETE FROM "Products"',
        'INSERT INTO main."Users" SELECT * FROM restore_source."Users"',
        'INSERT INTO main."Products" SELECT * FROM restore_source."Products"',
        'INSERT INTO main."Orders" SELECT * FROM restore_source."Orders"',
        'INSERT INTO main."OrderItems" SELECT * FROM restore_source."OrderItems"'
      ]) {
        await sequelize.query(statement, { transaction });
      }
    });
  } finally {
    if (attached) await sequelize.query('DETACH DATABASE restore_source');
  }

  return res.json({ message: 'Database restored successfully.', backup: name });
}));

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);

  const status = Number.isInteger(error.status) ? error.status : (
    error.name === 'SequelizeUniqueConstraintError' ? 409 :
      error.name === 'SequelizeValidationError' ? 400 : 500
  );
  const message = status === 500 ? 'Internal server error.' : error.message;
  return res.status(status).json({ error: message });
});

module.exports = { app };
