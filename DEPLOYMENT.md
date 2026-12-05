# Deploy HomeLedger with Supabase and Vercel

1. Create a Supabase project for HomeLedger. In **Connect**, copy the **Transaction pooler** URI (port 6543) and replace the password placeholder with the URL-encoded database password. Add the full URI to Vercel as the server-side environment variable `DATABASE_URL`. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres)
2. Set the Vercel project root to the repository root and use Node.js 24. The checked-in `vercel.json` routes pages, assets, and API requests through the HomeLedger server. Deploy the commit containing that file. On the first request, the server creates its PostgreSQL tables and enables row-level security.
3. If you have local server records, import them before creating accounts. For a fresh setup, set `DATABASE_URL`, `HOMELEDGER_ADMIN_EMAIL`, and `HOMELEDGER_ADMIN_PASSWORD` in a local terminal, then run `npm ci` and `node server.cjs setup-super-admin`.

Accounts, sessions, property records, profile photos, lease agreement images, and admin activity live in PostgreSQL when `DATABASE_URL` is configured. Cash ledgers and receipts use browser storage. Local development uses SQLite when `DATABASE_URL` is unset.

The PostgreSQL connection uses verified TLS by default. For a private certificate authority, set `HOMELEDGER_DB_CA` to its PEM certificate. Vercel Functions have a 4.5 MB request and response limit, which also applies to profile and agreement uploads. [Vercel Function limits](https://vercel.com/docs/functions/limitations)

## Import an existing SQLite database

Stop the local server, set `DATABASE_URL` in your terminal, and run:

```powershell
npm ci
node server.cjs import-sqlite data/homeledger.sqlite
```

The command reads the SQLite source without modifying it, requires empty HomeLedger tables in the destination, and imports the server data in a transaction. Keep the SQLite file as a backup. An imported Super Admin can sign in with their existing password.
