'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const temporaryDirectory = path.join(os.tmpdir(), `belanjaku-test-${process.pid}`);
process.env.DB_STORAGE = path.join(temporaryDirectory, 'test.sqlite');
process.env.BACKUP_DIRECTORY = path.join(temporaryDirectory, 'backups');
process.env.JWT_SECRET = 'test-secret-with-at-least-thirty-two-characters';
process.env.SHIPPING_FEE = '12000';

const { app } = require('../src/app');
const { sequelize } = require('../src/config/database');
const { Product, User } = require('../src/models');
const bcrypt = require('bcryptjs');

let server;
let baseUrl;
let customerToken;
let adminToken;
let product;

const request = async (endpoint, options = {}) => {
  const response = await fetch(`${baseUrl}${endpoint}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {})
    }
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
};

before(async () => {
  await fs.mkdir(temporaryDirectory, { recursive: true });
  await sequelize.sync({ force: true });
  product = await Product.create({
    name: 'Test Product',
    category: 'Test',
    price: 25000,
    stock: 10
  });

  const passwordHash = await bcrypt.hash('correct-horse-battery', 4);
  await User.create({
    name: 'Test Admin',
    email: 'admin@example.test',
    passwordHash,
    role: 'admin'
  });

  server = await new Promise((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const customerLogin = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Test Customer',
      email: 'customer@example.test',
      password: 'customer-password'
    })
  });
  customerToken = customerLogin.body.token;

  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'admin@example.test',
      password: 'correct-horse-battery'
    })
  });
  adminToken = adminLogin.body.token;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  if (sequelize) await sequelize.close();
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

test('registration hashes passwords and does not return the hash', async () => {
  const { response, body } = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Another Customer',
      email: 'another@example.test',
      password: 'long-enough-password'
    })
  });

  assert.equal(response.status, 201);
  assert.equal(Object.hasOwn(body.user, 'passwordHash'), false);
  const storedUser = await User.unscoped().findOne({ where: { email: 'another@example.test' } });
  assert.notEqual(storedUser.passwordHash, 'long-enough-password');
  assert.equal(await bcrypt.compare('long-enough-password', storedUser.passwordHash), true);
});

test('product search is parameterized and pagination bounds are validated', async () => {
  const search = await request('/api/products?search=%27%20OR%201%3D1%20--');
  assert.equal(search.response.status, 200);
  assert.equal(search.body.pagination.total, 0);

  const invalidPage = await request('/api/products?limit=500');
  assert.equal(invalidPage.response.status, 400);
});

test('checkout configuration returns the backend shipping fee', async () => {
  const { response, body } = await request('/api/checkout/config');
  assert.equal(response.status, 200);
  assert.equal(body.shippingFee, 12000);
});

test('cache benchmark reports Redis unavailable instead of returning fake timings', async () => {
  const { response, body } = await request('/api/products/benchmark?iterations=2');
  assert.equal(response.status, 503);
  assert.match(body.error, /Redis must be connected/);
});

test('orders use database prices and update stock transactionally', async () => {
  const { response, body } = await request('/api/orders', {
    method: 'POST',
    body: JSON.stringify({
      customer: {
        name: 'Test Customer',
        email: 'customer@example.test',
        address: '1 Test Street',
        city: 'Jakarta',
        postalCode: '12345',
        paymentMethod: 'COD'
      },
      items: [{ productId: product.id, quantity: 2, price: 1 }]
    })
  });

  assert.equal(response.status, 201);
  assert.equal(body.data.subtotal, 50000);
  assert.equal(body.data.total, 62000);
  assert.equal(body.data.items[0].unitPrice, 25000);
  assert.equal((await Product.findByPk(product.id)).stock, 8);
});

test('backup can be created and restored by an administrator', async () => {
  const created = await request('/api/admin/backups', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(created.response.status, 201);

  await product.update({ stock: 0 });
  const restored = await request(`/api/admin/backups/${created.body.data.name}/restore`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(restored.response.status, 200);
  assert.equal((await Product.findByPk(product.id)).stock, 8);

  const denied = await request('/api/admin/backups', {
    method: 'POST',
    headers: { authorization: `Bearer ${customerToken}` }
  });
  assert.equal(denied.response.status, 403);
});
