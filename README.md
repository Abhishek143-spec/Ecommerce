# MAA BETI
*Fashion Made With Love.* A frontend demo store in HTML, CSS and vanilla JavaScript.

## Run it with VS Code Live Server
1. Unzip and open the `maa-beti` folder in VS Code.
2. Install the **Live Server** extension (Ritwick Dey).
3. Right-click `index.html` and choose **Open with Live Server**.
4. Admin demo: `admin/dashboard.html` (also linked in the footer).

Google Fonts and Font Awesome load from a CDN, so icons need internet access.

## Try it
- Coupons: `WELCOME10` (10% off), `BETI250` (₹250 off above ₹1,999).
- Register any account to get order history and saved addresses.
- Reset all demo data: run `localStorage.clear(); sessionStorage.clear()` in the browser console.

## Structure
- `js/products.js` data layer (products, coupons, orders) and shared helpers
- `js/cart.js`, `wishlist.js`, `auth.js`, `checkout.js` features and their pages
- `js/main.js` header/footer, home, shop, product, contact
- `js/admin.js` all admin pages
- `css/style.css`, `responsive.css`, `admin.css`
- `images/` original SVG illustrations (placeholders for real photos)

## Moving to a backend
| Now | Later |
|---|---|
| `DB`, `Products`, `Coupons`, `Orders` | Express REST API + MongoDB Atlas (methods become `async` `fetch` calls) |
| `Auth` | Server sessions/JWT with bcrypt, plus admin roles |
| `readImage` data URLs | Cloudinary upload |
| Demo payment in `checkout.js` | Razorpay, with the signature verified on the server |

Prices, discounts and stock must be recalculated on the server; never trust the browser.

## Limitations
- No security: the admin area is open and all data is editable in the browser.
- Data lives in one browser only.
- Login lasts per tab (`sessionStorage`).
- No real payments, emails or shipping. Contact details and reviews are placeholders.
- Product art is illustration, not photography.
