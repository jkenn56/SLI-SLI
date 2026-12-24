# SLI-BENSHII

The React storefront builds into `public/`; the Express app in `server.js` serves the storefront, API, and admin page from the same project.

Products can list in-stock sizes in the admin product editor. Use **SET SMALL + MEDIUM** for those common sizes, or select individual standard/custom sizes. These choices are saved with each product; for clothing, selecting any standard size (XS–XXL) displays all six choices on the product page and crosses out the sizes not selected as available. Items without sizes remain size-free. **Buy Now** and **Add to cart** use the site's checkout.

Upload 1 to 4 product photos when publishing or editing a product. Set a whole-number stock quantity; admins can mark a product sold out with the editor toggle, or unmark it and enter a positive quantity to make it available again. Submitted orders reduce stock automatically; when stock reaches zero, the storefront shows a diagonal Veteran Typewriter **SOLD OUT** stamp and disables ordering, while the admin product list indicates **SOLD OUT**. Orders refresh automatically in the admin panel and are stored durably.

When the admin takes the whole site offline, the rotating SLI video appears above the vertically stacked reopening message, countdown, estimate, and email sign-up. Set a future date and time in the admin **Settings** tab; the date and time use the admin device's local timezone. Reopening emails are sent when the site is switched back online. Configure SMTP before relying on delivery.

## Run locally

Copy `.env.example` to `.env.local` and set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a long random `JWT_SECRET`. Import `database.sql` into your database (it creates the `sli_benshii` database, tables, and seed products), then set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` (or `DATABASE_URL`) to match. TLS is enabled by default for TiDB Cloud; set `DB_SSL=false` for local MySQL/XAMPP. Set `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_URL_ENDPOINT`, and `IMAGEKIT_PRIVATE_KEY` for media uploads. Configure the `SMTP_*` values if you want to send order and reopening emails. Then run the frontend and API in separate terminals:

```powershell
npm install
npm run dev
```

```powershell
npm start
```

Open `http://localhost:5173`. Express serves the API on port 5000; the admin page is at `http://localhost:5000/admin.html`.

## Deploy on Vercel

Import the GitHub repository as a single project from its root and use the Express framework preset. `vercel.json` runs `npm run build`.

Configure these environment variables for Production and Preview:

- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a long, unique `JWT_SECRET`.
- Connect a MySQL/MariaDB or TiDB Cloud database, import `database.sql`, and set `DATABASE_URL` (or `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`) for durable catalog, settings, orders, and subscriber storage. TiDB Cloud requires TLS (enabled by default).
- Set `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_URL_ENDPOINT`, and `IMAGEKIT_PRIVATE_KEY` for image and video uploads. The private key stays server-side and signs short-lived upload tokens via `/api/imagekit-auth`.
- `PUBLIC_SITE_URL` for links in reopening emails.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, and `SMTP_PASS` for email delivery.

Without SMTP, addresses can be saved but reopening alerts cannot be delivered. Keep credentials in the host's environment settings, not in Git.
