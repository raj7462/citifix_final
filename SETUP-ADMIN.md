# Quick setup — admin login

`.env` files have already been created for you (`server/.env` and `client/.env`), based on
`server/.env.example` / `client/.env.example`, with safe local-dev defaults filled in and a
random `JWT_SECRET` already generated.

## All you need to do

1. Open **`server/.env`** and fill in just these three lines near the bottom:

   ```env
   ADMIN_EMAIL=
   ADMIN_PASSWORD=
   ADMIN_PHONE=
   ```

   Example:

   ```env
   ADMIN_EMAIL=admin@cityfix.in
   ADMIN_PASSWORD=ChangeThisStrongPass123!
   ADMIN_PHONE=9999999999
   ```

   (Password must satisfy the rules in `server/src/utils/validate.js`.)

2. Make sure MongoDB is running locally on the default port (`mongodb://127.0.0.1:27017`).
   If you're using MongoDB Atlas or a different port instead, update `MONGO_URI` in
   `server/.env` too.

3. Install dependencies and create the admin account:

   ```bash
   cd server
   npm install
   npm run create-admin
   ```

   You should see: `[Admin] Created administrator <your email>.`

4. Start the server:

   ```bash
   npm run dev
   ```

5. Log in as admin:

   ```bash
   curl -X POST http://localhost:5000/api/auth/admin/login \
     -H "Content-Type: application/json" \
     -d '{"email": "admin@cityfix.in", "password": "ChangeThisStrongPass123!"}'
   ```

   (Swap in the email/password you set in step 1.) You'll get back a JSON response with a
   `token` — use it as a `Bearer` token on requests to `/api/admin/...` routes.

6. **After you're done testing:** clear `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_PHONE` from
   `server/.env` so your admin password isn't sitting in a plaintext file (the script only
   needs them at the moment you run `npm run create-admin`).

## Everything else already set

- `JWT_SECRET` — randomly generated for you, 96 hex characters (64+ required).
- `MONGO_URI` — defaults to local MongoDB (`mongodb://127.0.0.1:27017/cityfix`).
- `CLIENT_URL` — defaults to the Vite dev server ports (`5173`, `4173`).
- `client/.env` — `VITE_API_URL` already points at `http://localhost:5000/api`.
- Cloudinary / Brevo / escalation-email settings are left blank — they're only required in
  **production** (`NODE_ENV=production`); in development, uploads fall back to local disk and
  OTP codes print to the server console instead of emailing.

## Important

These `.env` files now contain a real secret (`JWT_SECRET`) generated specifically for this
copy of the project. Don't commit them to a public repo — they're already covered by
`.gitignore` if one exists in the project, but double-check before pushing.
