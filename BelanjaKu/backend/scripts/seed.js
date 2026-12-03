'use strict';

require('dotenv').config();

const { sequelize } = require('../src/config/database');
const { Product } = require('../src/models');

const products = [
  { name: 'Baby Fabric Shoes', category: 'Shoes', price: 179000, stock: 20, imageUrl: './assets/images/products/1.jpg' },
  { name: "Men's Hoodies T-Shirt", category: 'Clothes', price: 199000, stock: 18, imageUrl: './assets/images/products/2.jpg' },
  { name: "Girls T-Shirt", category: 'Clothes', price: 99000, stock: 30, imageUrl: './assets/images/products/3.jpg' },
  { name: 'Woolen Hat For Men', category: 'Clothes', price: 89000, stock: 25, imageUrl: './assets/images/products/4.jpg' },
  { name: 'Pure Garment Dyed Cotton Shirt', category: 'Clothes', price: 199000, stock: 15, imageUrl: './assets/images/products/shirt-1.jpg' },
  { name: 'Relaxed Short Full Sleeve T-Shirt', category: 'Clothes', price: 149000, stock: 20, imageUrl: './assets/images/products/clothes-1.jpg' },
  { name: 'Girls Pnk Embro Design Top', category: 'Clothes', price: 179000, stock: 16, imageUrl: './assets/images/products/clothes-2.jpg' },
  { name: 'Black Floral Wrap Midi Skirt', category: 'Clothes', price: 229000, stock: 12, imageUrl: './assets/images/products/clothes-3.jpg' },
  { name: 'Men Yarn Fleece Full-Zip Jacket', category: 'Jacket', price: 349000, stock: 12, imageUrl: './assets/images/products/jacket-5.jpg' },
  { name: 'Mens Winter Leathers Jackets', category: 'Jacket', price: 599000, stock: 8, imageUrl: './assets/images/products/jacket-1.jpg' },
  { name: 'Better Basics French Terry Sweatshorts', category: 'Shorts', price: 129000, stock: 20, imageUrl: './assets/images/products/shorts-1.jpg' },
  { name: 'Air Trekking Shoes - White', category: 'Shoes', price: 399000, stock: 10, imageUrl: './assets/images/products/sports-6.jpg' },
  { name: 'Boot With Suede Detail', category: 'Shoes', price: 429000, stock: 9, imageUrl: './assets/images/products/shoe-3.jpg' },
  { name: "Men's Leather Formal Wear Shoes", category: 'Shoes', price: 499000, stock: 7, imageUrl: './assets/images/products/shoe-1.jpg' },
  { name: "Casual Men's Brown Shoes", category: 'Shoes', price: 349000, stock: 14, imageUrl: './assets/images/products/shoe-2.jpg' },
  { name: 'Pocket Watch Leather Pouch', category: 'Accessories', price: 299000, stock: 6, imageUrl: './assets/images/products/watch-3.jpg' },
  { name: 'Silver Deer Heart Necklace', category: 'Jewellery', price: 249000, stock: 11, imageUrl: './assets/images/products/jewellery-3.jpg' },
  { name: 'Titan 100 Ml Womens Perfume', category: 'Perfume', price: 199000, stock: 16, imageUrl: './assets/images/products/perfume.jpg' },
  { name: "Men's Leather Reversible Belt", category: 'Accessories', price: 129000, stock: 22, imageUrl: './assets/images/products/belt.jpg' },
  { name: 'Platinum Zircon Classic Ring', category: 'Jewellery', price: 299000, stock: 9, imageUrl: './assets/images/products/jewellery-2.jpg' },
  { name: 'Smart Watche Vital Plus', category: 'Watches', price: 599000, stock: 5, imageUrl: './assets/images/products/watch-1.jpg' },
  { name: 'Shampoo Conditioner Packs', category: 'Cosmetics', price: 89000, stock: 24, imageUrl: './assets/images/products/shampoo.jpg' },
  { name: 'Shampoo, Conditioner & Facewash Packs', category: 'Cosmetics', price: 109000, stock: 15, imageUrl: './assets/images/products/shampoo.jpg' },
  { name: 'Rose Gold Peacock Earrings', category: 'Jewellery', price: 179000, stock: 13, imageUrl: './assets/images/products/jewellery-1.jpg' },
  { name: 'Rose Gold Diamonds Earring', category: 'Jewellery', price: 349000, stock: 8, imageUrl: './assets/images/products/jewellery-1.jpg' },
  { name: 'Womens Party Wear Shoes', category: 'Shoes', price: 379000, stock: 10, imageUrl: './assets/images/products/party-wear-1.jpg' },
  { name: 'Trekking & Running Shoes - Black', category: 'Shoes', price: 429000, stock: 10, imageUrl: './assets/images/products/sports-1.jpg' }
];

const seed = async () => {
  await sequelize.authenticate();
  await sequelize.sync();
  for (const product of products) {
    await Product.findOrCreate({ where: { name: product.name }, defaults: product });
  }
  console.log(`Seeded ${products.length} BelanjaKu products.`);
};

seed()
  .catch((error) => {
    console.error('Could not seed products:', error);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
