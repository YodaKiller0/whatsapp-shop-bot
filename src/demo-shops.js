// Two made-up shops, so you can show the bot to people before you have a real customer.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { q, q1 } from './db.js';
import { hashPassword, randomKey } from './security.js';

const SHOPS = [
  {
    slug: 'lumi-phones', name: 'Lumi Phones (demo)',
    about: 'Phone accessories and small repairs. Since 2019. Everything is new and checked before we hand it over.',
    hours: 'Monday to Saturday 9.30 am to 7.30 pm. Closed on Sundays and Poya days.',
    location: 'No. 48, Station Road, Nugegoda. Opposite the bus stop, first floor. Parking behind the building.',
    delivery: 'Colombo and suburbs: Rs 350, next working day. Rest of Sri Lanka: Rs 450, 2 to 3 working days. Free delivery for orders over Rs 10,000.',
    payment: 'Cash on delivery, bank transfer, or card at the shop. No cash on delivery above Rs 25,000.',
    faq: 'Warranty? Chargers and power banks 6 months, earbuds 3 months, cases no warranty.\nReturns? Within 7 days if unused and in the box. Bring the bill.\nScreen repair? Yes, usually same day. The price depends on the model, so we need to check it.\nOriginal? We sell branded accessories and also cheaper compatible ones. The list says which is which.',
    products: [
      ['20W USB-C fast charger', 2900, 'Chargers', 'Compatible with iPhone and Android. Plug only, no cable. 6 month warranty.', 'charger'],
      ['USB-C to USB-C cable 1m', 950, 'Cables', 'Braided, 60W. Works with iPhone 15 and newer and most Android phones.', 'cable'],
      ['USB-C to Lightning cable 1m', 1250, 'Cables', 'For iPhone 14 and older.', 'cable'],
      ['10,000 mAh power bank', 6500, 'Power banks', '22.5W fast charging, 2 ports. Charges most phones about twice. 6 month warranty.', 'powerbank'],
      ['20,000 mAh power bank', 9800, 'Power banks', '22.5W fast charging, 3 ports, 380 g. 6 month warranty.', 'powerbank'],
      ['Wireless earbuds Lite', 4500, 'Audio', 'About 5 hours, 20 with the case. Black or white. 3 month warranty.', 'earbuds'],
      ['Wireless earbuds Pro', 8900, 'Audio', 'Noise cancelling, about 7 hours, 30 with the case. Black only. 3 month warranty.', 'earbuds'],
      ['Clear phone case', 1200, 'Cases', 'For iPhone 13 to 17 and Samsung A15, A25, A35, A55. Tell us your model.', 'case'],
      ['Tempered glass screen protector', 850, 'Cases', 'Most iPhone and Samsung models. Free fitting at the shop.', 'glass'],
      ['Car phone holder', 1850, 'Car', 'Clips to the air vent. Fits phones up to 6.9 inches.', null, false],
    ],
  },
  {
    slug: 'butter-and-crumb', name: 'Butter & Crumb (demo)',
    about: 'A home bakery. Cakes are made to order, brownies and cookies are baked fresh every morning. We use eggs, butter, milk, wheat and nuts in the same kitchen.',
    hours: 'Every day 8 am to 6 pm.',
    location: 'Pickup in Maharagama, near the hospital junction. We send the exact address when your order is confirmed.',
    delivery: 'Colombo, Nugegoda, Maharagama, Kottawa: Rs 500. Other areas: pickup only.',
    payment: 'Bank transfer. Cakes need 50% in advance.',
    faq: 'How early should I order a cake? At least 2 days before.\nCan you write on the cake? Yes, free, up to 25 letters.\nEggless? Eggless chocolate cake is available for Rs 600 more.\nCustom designs? Send us a photo and we will tell you the price.',
    products: [
      ['Chocolate cake 1 kg', 4800, 'Cakes', 'Dark chocolate sponge and ganache. Serves 8 to 10. Order 2 days before.', 'cake'],
      ['Butter cake 1 kg', 3200, 'Cakes', 'Classic Sri Lankan butter cake. Serves 8 to 10.', null],
      ['Ribbon cake 1 kg', 3800, 'Cakes', 'Pink, green and white layers with butter icing. Order 2 days before.', null],
      ['Brownies box of 6', 1900, 'Bakes', 'Fudgy, with cashew nuts.', 'brownie'],
      ['Chocolate chip cookies box of 12', 1600, 'Bakes', 'Crisp outside, soft inside.', 'cookie'],
      ['Cupcakes box of 6', 2100, 'Cakes', 'Vanilla or chocolate, butter icing.', 'cupcake'],
    ],
  },
];

export async function addDemoShops({ password = 'demo', key = 'demo' } = {}) {
  for (const s of SHOPS) {
    if (await q1(`select 1 as yes from shops where slug = $1`, [s.slug])) continue;
    const shop = await q1(
      `insert into shops (slug, name, password_hash, demo_key, about, hours, location, delivery, payment, faq)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [s.slug, s.name, hashPassword(password), key === 'demo' ? 'demo' : randomKey(), s.about, s.hours, s.location, s.delivery, s.payment, s.faq],
    );
    for (const [name, price, category, description, photo, inStock = true] of s.products) {
      const p = await q1(`insert into products (shop_id, name, price, category, description, in_stock) values ($1,$2,$3,$4,$5,$6) returning id`, [shop.id, name, price, category, description, inStock]);
      const file = path.join(ROOT, 'demo-photos', `${photo}.png`);
      if (photo && fs.existsSync(file)) await q(`insert into product_photos (product_id, key, mime, data) values ($1,$2,'image/png',$3)`, [p.id, randomKey(), fs.readFileSync(file)]);
    }
  }
}
