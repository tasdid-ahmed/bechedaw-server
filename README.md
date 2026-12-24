# Bechedaw.com (server)

The REST API for Bechedaw.com, a community marketplace for buying and selling pre-owned goods in Bangladesh.

Buying second-hand through social media groups means unknown sellers, no real search and risky manual payments. Bechedaw.com replaces that with approved sellers, listings checked by an admin, card payments and reviews from real buyers. This API holds those rules: who may do what, what an item costs, and when an order counts as paid.

| | |
|---|---|
| Live site | https://bechedaw-tasdid.vercel.app |
| Live API | https://bechedaw-api-tasdid.vercel.app ([status](https://bechedaw-api-tasdid.vercel.app/api/health)) |
| Website and login code | [bechedaw-client](https://github.com/tasdid-ahmed/bechedaw-client) |

## Key features

- **Roles:** buyer (`user`), seller and admin. The role, the seller's approval and bans are read from the database on every request, so a change works at once.
- **Moderation:** an admin approves sellers and listings. An edited listing goes back for approval.
- **Search:** text, category, price range, condition, location, sorting and pages, all inside MongoDB.
- **Payments:** Stripe Checkout. The amount comes from the database, the payment is checked with Stripe, and an order can be paid only once.
- **Orders:** pending, confirmed, shipped, delivered, cancelled or refunded, with refund requests decided by an admin.
- **Reviews:** only after delivery, once per order.
- **Analytics:** aggregation pipelines for the buyer, seller and admin dashboards.
- **Bechedaw Assistant:** an AI shopping helper that recommends only items that are really for sale.
- **Extras:** wishlist with price-drop alerts, featured listings, in-app notifications.

## npm packages

| Package | Used for |
|---|---|
| `express` 5, `typescript`, `tsx` | The API, written in TypeScript |
| `mongodb` | Database driver, no ODM |
| `jose` | Verifying login tokens |
| `zod` | Checking request data and environment variables |
| `stripe` | Payments and refunds |
| `@google/genai` | Google Gemini, for the assistant |
| `multer` | Image uploads, passed on to ImgBB |
| `helmet`, `cors`, `express-rate-limit` | Security headers, allowed origin, chat limit |
| `@vercel/functions`, `dotenv` | Database connections on Vercel, local settings |

## How it works

```
src/
  app.ts        Express app (the file Vercel runs)
  server.ts     Starts the app on your computer
  config/       Environment, MongoDB, Stripe, Gemini
  middlewares/  Token and role checks, uploads, rate limit, errors
  routes/       One file per area: checks the input, calls a service
  services/     The rules and the database work
  validators/   Zod schemas
  scripts/      Indexes and demo data
```

### Login and roles

1. The website logs the user in with Better Auth and gets a token that is valid for 15 minutes.
2. It sends the token as `Authorization: Bearer <token>`.
3. The API verifies the token with the public keys at `/api/auth/jwks` on the website.
4. It loads the user from the database and refuses banned accounts. The role is never taken from the token.
5. `requireRole` and `requireApprovedSeller` guard the routes. Services also check that an order or listing belongs to the user.

### Payment

1. `POST /orders` creates an unpaid order and holds the item for 30 minutes.
2. `POST /payments/checkout` opens a Stripe page for the price stored in the database.
3. Stripe sends the buyer to `GET /payments/callback`. The API asks Stripe whether the payment is real before it changes anything.
4. The order becomes `confirmed` and `paid`, and the item becomes `sold`.
5. A signed webhook does the same work if the buyer closes the tab. Both can run without paying an order twice.

### Assistant

1. Gemini turns the question into search filters, or answers at once if no search is needed.
2. MongoDB searches the approved listings.
3. Gemini writes an answer from those results only.
4. The API checks the answer. If it holds a price that is not in the data, a link or contact details, a fixed sentence replaces it. The listings shown always come from the database.

Emails, phone numbers and links are removed before anything goes to Google.

## API

All paths start with `/api`. Lists accept `page` and `limit`.

**Everyone**

| Method and path | Purpose |
|---|---|
| `GET /health` | API and database status |
| `GET /listings` | Search approved listings |
| `GET /listings/featured`, `GET /listings/:id` | Featured listings, one listing |
| `GET /categories`, `GET /categories/:slug` | Categories |
| `GET /sellers/:id/reviews` | A seller's reviews and average rating |
| `GET /reviews/testimonials` | Reviews for the home page |
| `POST /ai/chat` | The assistant, 10 messages a minute per visitor |

`GET /listings` accepts `q`, `category` (slug or id), `minPrice`, `maxPrice`, `condition` (one or more, separated by commas), `location` and `sort` (`newest`, `price-asc`, `price-desc`, `popular`).

**Any logged-in user**

| Method and path | Purpose |
|---|---|
| `GET /me` | The current user |
| `GET /profile`, `PATCH /profile` | Read and change the profile |
| `POST /uploads/image` | Upload an image, up to 2 MB |
| `GET /notifications` | Notifications |
| `PATCH /notifications/read-all`, `PATCH /notifications/:id/read` | Mark as read |

**Buyers and sellers** (sellers can buy too)

| Method and path | Purpose |
|---|---|
| `POST /orders`, `GET /orders/mine` | Order an item, list your orders |
| `GET /orders/:id` | One order, for its buyer, its seller or an admin |
| `PATCH /orders/:id/cancel`, `PATCH /orders/:id/deliver` | Cancel an unpaid order, confirm delivery |
| `POST /orders/:id/refund-request` | Ask for a refund before delivery |
| `POST /payments/checkout`, `GET /payments/mine` | Pay for an order, payment history |
| `POST /reviews`, `GET /reviews/mine` | Write a review, list your reviews |
| `GET /wishlist`, `GET /wishlist/ids` | Saved items |
| `POST /wishlist/:listingId`, `DELETE /wishlist/:listingId` | Save or remove an item |
| `POST /seller-applications`, `GET /seller-applications/me` | Apply to become a seller, see the status |
| `GET /analytics/user` | Numbers for the buyer dashboard |

**Approved sellers**

| Method and path | Purpose |
|---|---|
| `GET /seller/listings`, `POST /seller/listings` | List and create listings |
| `GET`, `PATCH`, `DELETE /seller/listings/:id` | One of your own listings |
| `GET /seller/sales`, `GET /seller/payments` | Orders and payments you received |
| `PATCH /seller/orders/:id/ship`, `PATCH /seller/orders/:id/deliver` | Mark as shipped or delivered |
| `GET /analytics/seller` | Numbers for the seller dashboard |

**Admins**

| Method and path | Purpose |
|---|---|
| `GET /admin/users`, `GET /admin/sellers`, `GET /admin/users/:id` | Accounts, with search and seller status |
| `PATCH /admin/users/:id/ban`, `/unban`, `/promote-seller` | Ban, unban, make a seller |
| `GET /admin/seller-applications` | Seller applications |
| `PATCH /admin/seller-applications/:id/approve`, `/reject` | Decide on an application |
| `GET /admin/listings`, `DELETE /admin/listings/:id` | All listings, remove one |
| `PATCH /admin/listings/:id/approve`, `/reject`, `/feature`, `/unfeature` | Moderate and feature |
| `GET /admin/categories`, `POST /admin/categories` | List and add categories |
| `PATCH /admin/categories/:id`, `DELETE /admin/categories/:id` | Change or delete an unused category |
| `GET /admin/orders` | Orders, filtered by seller, buyer, status, payment, refund, date or text |
| `PATCH /admin/orders/:id/refund/approve`, `/reject` | Decide on a refund |
| `GET /admin/transactions` | All payments, with buyer and seller |
| `GET /admin/reviews`, `DELETE /admin/reviews/:id` | All reviews, remove one |
| `GET /analytics/admin` | Platform statistics |

Stripe calls `GET /payments/callback` and `POST /payments/webhook`.

### Responses

```json
{ "success": true, "data": [], "meta": { "page": 1, "limit": 12, "total": 16, "totalPages": 2 } }
```

```json
{ "success": false, "message": "Your seller account is not approved yet", "code": "SELLER_NOT_APPROVED" }
```

Validation errors also carry `details`. Status codes: 400 invalid data, 401 not logged in, 403 not allowed, 404 not found, 409 conflict, 429 too many messages, 502 or 503 an outside service failed.

## Database

| Collection | Holds |
|---|---|
| `users` | Accounts, role, seller status, wishlist |
| `sellerApplications` | Requests to become a seller |
| `categories`, `listings` | What is for sale |
| `orders`, `payments` | Purchases and their Stripe transactions |
| `reviews` | One per delivered order |
| `notifications` | In-app messages |

Good to know:

- Passwords are not stored in `users`. Better Auth keeps their hashes in its own `account` collection, and the profile image in the field `image`.
- An order that is never paid stays `unpaid` and becomes `cancelled`. The failed attempt is kept in `payments` as `failed`.
- Prices go from BDT 100 to 999,999, the range Stripe can charge.
- Uploaded pictures, including a seller's ID or business document, are stored on ImgBB. Anyone with the link can open them, so use sample documents only.

## Environment variables

Copy `.env.example` to `.env`. The server stops at startup and names each variable that is missing or invalid.

| Name | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `MONGODB_DB` | Yes | Database name |
| `CLIENT_URL` | Yes | The website's address, for CORS and login tokens |
| `IMGBB_API_KEY` | For uploads | ImgBB key |
| `STRIPE_SECRET_KEY` | For payments | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | For payments | Signing secret of the Stripe webhook |
| `USD_BDT_RATE` | No | Only if your Stripe account cannot charge BDT: charges USD at this rate |
| `GEMINI_API_KEY` | For the assistant | Google Gemini key |
| `GEMINI_MODEL` | No | Defaults to `gemini-3.5-flash-lite` |
| `RESERVATION_MINUTES` | No | How long an unpaid order holds an item, defaults to `30` |
| `NODE_ENV` | No | Defaults to `development` |
| `PORT` | No | Defaults to `5000` |

## Run locally

You need Node.js 22.24 or newer and a MongoDB database.

1. Install the packages: `npm install`
2. Copy `.env.example` to `.env` and fill it in. Locally, `CLIENT_URL` is `http://localhost:3000`.
3. Create the database indexes: `npm run indexes`
4. Start the API: `npm run dev`
5. Check http://localhost:5000/api/health

For demo data, start the website too (it creates the demo accounts), then run these in order:

1. `npm run seed:categories`
2. `npm run seed:users`
3. `npm run seed:listings`

| Other scripts | Purpose |
|---|---|
| `npm run typecheck` | Check the types |
| `npm run build`, `npm start` | Build and run the compiled server |
| `npm run ai:models` | Test the Gemini key and list its models |

## Deployment (Vercel)

- **Detection:** Vercel finds Express through `src/app.ts`, which exports the app. No `vercel.json` is needed.
- **Region:** Mumbai (`bom1`), close to the database.
- **Addresses:** `CLIENT_URL` must be exactly the same as `BETTER_AUTH_URL` on the website, with no trailing slash. Otherwise every login token is rejected.
- **Deployment Protection:** turn Vercel Authentication off on both projects.
- **MongoDB Atlas:** allow access from anywhere (`0.0.0.0/0`), because Vercel functions have no fixed IP address.
- **Stripe webhook:** send `checkout.session.completed` and `checkout.session.expired` to `/api/payments/webhook`.
- **Changes:** redeploy after changing a variable.

## Test credentials

| Role | Email | Password |
|---|---|---|
| Admin | admin@bechedaw.com | Test1234 |
| Seller (approved) | seller@bechedaw.com | Test1234 |
| Seller (waiting for approval) | pending@bechedaw.com | Test1234 |
| Buyer | buyer@bechedaw.com | Test1234 |

Stripe runs in test mode. Pay with card `4242 4242 4242 4242`, any future date and any CVC.
