# Bechedaw.com (server)

The REST API for Bechedaw.com, a community marketplace for buying and selling pre-owned goods in Bangladesh. It enforces who can do what: roles, seller approval and bans are read from the database on every request.

The website and the login system live in [bechedaw-client](https://github.com/tasdid-ahmed/bechedaw-client).

**Live API:** https://bechedaw-api-tasdid.vercel.app ([status](https://bechedaw-api-tasdid.vercel.app/api/health))

**Live site:** https://bechedaw-tasdid.vercel.app

## Stack

- Node.js, Express 5, TypeScript
- MongoDB (native driver)
- jose, to verify the login tokens issued by the client
- Zod for validation, Helmet and CORS
- Multer and ImgBB for image uploads
- Stripe and Google Gemini, installed for the planned payments and AI assistant

## API

| Path | Who | Purpose |
|---|---|---|
| `GET /api/health` | Anyone | API and database status |
| `GET /api/me` | Logged in | The current user |
| `GET /api/categories`, `GET /api/categories/:slug` | Anyone | Categories |
| `GET /api/listings` | Anyone | Search approved listings |
| `GET /api/listings/featured`, `GET /api/listings/:id` | Anyone | Featured listings, listing details |
| `/api/seller/listings` | Approved sellers | Create, edit and delete their own listings |
| `POST /api/uploads/image` | Logged in | Upload an image (2 MB limit) |
| `/api/seller-applications` | Buyers and sellers | Apply to become a seller, check the status |
| `/api/notifications` | Logged in | List notifications, mark them as read |
| `/api/admin/...` | Admin | Users, sellers, applications, listings and categories |

`GET /api/listings` accepts `q`, `category` (slug or id), `minPrice`, `maxPrice`, `condition` (one or more, separated by commas), `location`, `sort` (`newest`, `price-asc`, `price-desc`, `popular`), `page` and `limit` (12 by default).

Successful responses look like `{ success, data, meta?, message? }` and errors like `{ success: false, message, code, details? }`.

Passwords are never stored in the `users` collection. Better Auth keeps their hashes in its own `account` collection.

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `MONGODB_DB` | Yes | Database name |
| `CLIENT_URL` | Yes | The client's address, used for CORS and to verify login tokens |
| `IMGBB_API_KEY` | For uploads | ImgBB key |
| `STRIPE_SECRET_KEY` | For payments (planned) | Stripe key |
| `STRIPE_WEBHOOK_SECRET` | For payments (planned) | Stripe webhook signing secret |
| `USD_BDT_RATE` | For payments (planned) | Exchange rate, if payments are charged in USD |
| `GEMINI_API_KEY` | For the AI assistant (planned) | Gemini key |
| `GEMINI_MODEL` | For the AI assistant (planned) | Gemini model name |
| `NODE_ENV` | No | Defaults to `development` |
| `PORT` | No | Defaults to `5000` |
| `RESERVATION_MINUTES` | No | How long an unpaid order holds an item (planned), defaults to `30` |

The server stops at startup and names each variable that is missing or invalid.

## Run locally

You need Node.js 22.24 or newer and a MongoDB database.

1. Install the packages: `npm install`
2. Copy `.env.example` to `.env` and fill it in. Locally, `CLIENT_URL` is `http://localhost:3000`.
3. Create the database indexes: `npm run indexes`
4. Start the API: `npm run dev`
5. Check http://localhost:5000/api/health
6. Optional: add the starter categories with `npm run seed:categories`. With the client running too, create the test accounts with `npm run seed:users`.
7. Optional: add demo listings. Put ImgBB direct links in `src/scripts/demo-listing-images.json`, then run `npm run seed:listings`.

Other scripts: `npm run typecheck`, `npm run build`, `npm start`.

## Deployment (Vercel)

- **Detection:** Vercel detects Express from `src/app.ts`, which default-exports the app. There is no `vercel.json` or `api/` folder. `src/server.ts` is only used outside Vercel.
- **Region:** set the function region to Mumbai (`bom1`).
- **Addresses:** `CLIENT_URL` must be exactly the same as `BETTER_AUTH_URL` on the client, with no trailing slash. Otherwise every login token is rejected.
- **Deployment Protection:** turn Vercel Authentication off on both projects, so browsers can reach this API and this API can reach the client's `/api/auth/jwks`.
- **MongoDB Atlas:** allow access from anywhere (`0.0.0.0/0`), because Vercel functions have no fixed IP address.
- **Changes:** redeploy after changing any variable.

## Test credentials

| Role | Email | Password |
|---|---|---|
| Admin | admin@bechedaw.com | Test1234 |
| Seller (approved) | seller@bechedaw.com | Test1234 |
| Seller (pending approval) | pending@bechedaw.com | Test1234 |
| Buyer | buyer@bechedaw.com | Test1234 |
