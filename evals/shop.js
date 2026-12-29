// The made-up shop for the evals. It never changes, so a different score means the BOT changed, not the shop.
export const shop = {
  slug: 'eval-fashion', name: 'Demo Fashion',
  about: 'Clothes for men, women and kids. We sell online and at our shop.',
  hours: 'Every day 10 am to 8 pm. Closed on Poya days.',
  location: 'High Level Road, Nugegoda. Parking in front of the shop.',
  delivery: 'Colombo and suburbs Rs 350, 1 to 2 working days. Other areas Rs 450, 2 to 4 working days. Free delivery for orders over Rs 10,000.',
  payment: 'Cash on delivery, bank transfer, or card at the shop.',
  faq: 'Can I exchange? Yes, within 7 days, unworn and with the tag. The customer pays the delivery.\nRefunds? Only if the item is damaged or wrong.\nWhich size am I? Men: S chest 38, M 40, L 42, XL 44, XXL 46 inches. Women: S bust 34, M 36, L 38, XL 40, XXL 42 inches.\nCan I try it on? Yes, at the shop.\nWholesale? Ask the owner.',
};
// name, price, category, description, in stock?, has a photo?
export const products = [
  ['Linen shirt', 3450, 'Men', 'Short sleeve. White, beige, sky blue. Sizes S M L XL.', true, true],
  ['Oversized T-shirt', 2250, 'Men', '100% cotton. Black, white, olive. Sizes M L XL.', true, false],
  ['Polo T-shirt', 2650, 'Men', 'Navy, maroon, grey. Sizes S M L XL XXL.', true, false],
  ['Cargo pants', 4950, 'Men', 'Black and khaki. Waist 30 32 34 36.', true, false],
  ['Denim jeans slim fit', 5450, 'Men', 'Dark blue, a little stretch. Waist 30 32 34 36 38.', true, false],
  ['Floral midi dress', 4850, 'Women', 'Rayon with lining. Pink or blue flowers. Sizes S M L.', true, true],
  ['Cotton kurti', 3250, 'Women', 'Knee length. Mustard, teal, white. Sizes M L XL XXL.', true, false],
  ['Wide leg pants', 3650, 'Women', 'High waist, two pockets. Black, beige. Sizes S M L XL.', true, false],
  ['Crop top', 1950, 'Women', 'Ribbed cotton. Black, white, lilac. Free size, fits UK 6 to 12.', false, false],
  ['Batik saree', 8900, 'Women', 'Handmade, blouse piece included. Blue or red.', true, true],
  ['Office blouse', 2950, 'Women', 'Long sleeve, not see-through. White, cream, light pink. Sizes S M L XL.', true, false],
  ['Kids T-shirt and shorts set', 2450, 'Kids', 'Cotton. Ages 2 to 8. Yellow, blue, green.', true, false],
];
