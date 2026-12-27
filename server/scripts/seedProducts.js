/**
 * Idempotent Seed Script: Categories & Sample Products
 * Matches the existing MAA BETI frontend catalog with size-wise & color-wise stock.
 *
 * Usage: npm.cmd run seed-products
 */
const { connectDB, disconnectDB } = require('../config/db');
const Category = require('../models/Category');
const Product = require('../models/Product');

const CATEGORIES = [
  { name: 'Ethnic Wear', image: 'images/categories/ethnic.svg', description: 'Timeless anarkalis and ethnic silhouettes.' },
  { name: 'Western Wear', image: 'images/categories/western.svg', description: 'Modern everyday tops, denim, and casual sets.' },
  { name: 'Kurtis', image: 'images/categories/kurtis.svg', description: 'Breathable cotton and printed kurtis.' },
  { name: 'Dresses', image: 'images/categories/dresses.svg', description: 'Flowy dresses for warm afternoons and evenings.' },
  { name: 'Co-ord Sets', image: 'images/categories/coords.svg', description: 'Effortless matching sets from desk to dinner.' },
  { name: 'Festive Wear', image: 'images/categories/festive.svg', description: 'Lehengas and celebration outfits.' },
];

const SEED_PRODUCTS = [
  ['Gulaab Anarkali Set', 'Ethnic Wear', 2999, 2199, 'Rose', 'Maroon', 4.8, 320, 'A flowing rayon anarkali with a gold-tone border and a soft, full flare.', true],
  ['Neer Straight Kurti', 'Kurtis', 1199, 799, 'Teal', 'Indigo', 4.5, 410, 'Breathable cotton straight kurti with a buttoned placket for everyday wear.', false],
  ['Meher Flared Dress', 'Dresses', 1899, 1399, 'Rose', 'Ivory', 4.6, 265, 'A light georgette dress with a cinched waist and scattered motifs.', true],
  ['Saanjh Co-ord Set', 'Co-ord Sets', 2299, 1699, 'Beige', 'Black', 4.4, 190, 'Matching top and trousers in a linen blend that moves from desk to dinner.', false],
  ['Rang Mahal Lehenga', 'Festive Wear', 5999, 4499, 'Maroon', 'Green', 4.9, 150, 'A festive lehenga with a wide zari-look border and a sheer dupatta.', true],
  ['Ivory Weekend Top and Denim', 'Western Wear', 1699, 1199, 'Ivory', 'Black', 4.2, 230, 'A relaxed top paired with straight-fit denim for easy weekends.', false],
  ['Haldi Cotton Kurti', 'Kurtis', 1099, 749, 'Mustard', 'Rust', 4.3, 355, 'A cheerful handblock-style cotton kurti with contrast trim.', false],
  ['Neelam Anarkali', 'Ethnic Wear', 3299, 2499, 'Indigo', 'Plum', 4.7, 205, 'Deep indigo anarkali with panelled flare, made for evening gatherings.', false],
  ['Tulsi Summer Dress', 'Dresses', 1599, 1099, 'Green', 'Beige', 4.1, 175, 'An easy sage dress in soft viscose for warm afternoons.', false],
  ['Jamun Lounge Co-ord', 'Co-ord Sets', 1999, 1499, 'Plum', 'Teal', 4.3, 140, 'A plum co-ord with a comfortable waistband and fluid drape.', false],
  ['Panna Festive Lehenga', 'Festive Wear', 6499, 4999, 'Green', 'Maroon', 4.8, 120, 'Emerald lehenga with a rich border for weddings and celebrations.', true],
  ['Noir City Top and Denim', 'Western Wear', 1799, 1299, 'Black', 'Ivory', 4.4, 280, 'A sleek black top with straight denim that goes with everything.', false],
  ['Gulmohar Printed Kurti', 'Kurtis', 999, 699, 'Rose', 'Mustard', 4.0, 390, 'A lightweight printed kurti that washes and wears well.', false],
  ['Lavanya Anarkali', 'Ethnic Wear', 3499, 2699, 'Plum', 'Rose', 4.6, 130, 'A graceful lavender-plum anarkali with a gold waistband.', false],
  ['Sagar Midi Dress', 'Dresses', 2099, 1599, 'Blue', 'Black', 4.5, 160, 'A navy midi with a flattering A-line fall.', false],
  ['Mitti Co-ord Set', 'Co-ord Sets', 2199, 1649, 'Rust', 'Beige', 4.7, 245, 'Earthy rust co-ord in textured cotton.', false],
  ['Kesar Celebration Lehenga', 'Festive Wear', 5499, 3999, 'Mustard', 'Rose', 4.6, 115, 'A golden lehenga that brings warmth to every festive photo.', false],
  ['Anaar Casual Set', 'Western Wear', 1499, 999, 'Rust', 'Blue', 3.9, 170, 'A bright pomegranate top with everyday denim.', false],
  ['Pudina A-line Kurti', 'Kurtis', 1299, 899, 'Green', 'Ivory', 4.2, 215, 'A fresh green A-line kurti with a relaxed fit.', false],
  ['Samudra Anarkali', 'Ethnic Wear', 3199, 2399, 'Teal', 'Indigo', 4.5, 185, 'Sea-teal anarkali with fine panel lines and a sweeping hem.', false],
  ['Sunehri Day Dress', 'Dresses', 1799, 1249, 'Mustard', 'Teal', 4.3, 200, 'A sunny dress with a neat waist and breezy skirt.', false],
  ['Aasmaan Co-ord Set', 'Co-ord Sets', 2399, 1799, 'Blue', 'Ivory', 4.4, 155, 'Powder-blue co-ord with clean tailoring.', false],
];

const seed = async () => {
  const conn = await connectDB();
  if (!conn.connected) {
    throw new Error(`Could not connect to MongoDB Atlas: ${conn.message}`);
  }

  const categoryMap = new Map();
  let categoriesCreated = 0;

  for (const catData of CATEGORIES) {
    let cat = await Category.findOne({ name: catData.name });
    if (!cat) {
      cat = await Category.create(catData);
      categoriesCreated += 1;
    }
    categoryMap.set(cat.name, cat._id);
  }

  let productsCreated = 0;
  let productsSkipped = 0;

  for (let i = 0; i < SEED_PRODUCTS.length; i += 1) {
    const [name, categoryName, price, discountPrice, c1, c2, rating, popularity, description, featured] =
      SEED_PRODUCTS[i];

    const existing = await Product.findOne({ name }).lean();
    if (existing) {
      productsSkipped += 1;
      continue;
    }

    const n = String(i + 1).padStart(2, '0');
    const sizes = ['S', 'M', 'L', 'XL'];
    const colors = [c1, c2];
    const stock = [];

    sizes.forEach((size, j) => {
      colors.forEach((color, k) => {
        const base = ((i * 3 + j * 5 + k * 2) % 9) + 2;
        stock.push({
          size,
          color,
          quantity: i % 7 === 3 && size === 'XL' ? 0 : base,
        });
      });
    });

    await Product.create({
      name,
      category: categoryMap.get(categoryName),
      description,
      price,
      discountPrice,
      rating,
      popularity,
      featured,
      isActive: true,
      sizes,
      colors,
      stock,
      images: [1, 2, 3].map((v) => ({
        url: `images/products/p${n}-${v}.svg`,
        publicId: '',
      })),
    });
    productsCreated += 1;
  }

  console.log(
    `[SEED] Done. Categories created: ${categoriesCreated}. Products created: ${productsCreated}, skipped (existing): ${productsSkipped}.`
  );
};

seed()
  .catch((err) => {
    console.error(`[SEED] Failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
