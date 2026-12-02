# GaonLoop Server

Node.js and Express API for GaonLoop. It uses Microsoft SQL Server for application data and listens on port `5000` by default.

## Requirements

- Node.js 18 or newer
- npm
- Microsoft SQL Server reachable from this machine, with TCP/IP enabled and a SQL login

## Run locally

From this directory:

```sh
npm install
```

Copy `.env.example` to `.env` and set `DB_CONNECTION` to your SQL Server connection string. For example:

```env
DB_CONNECTION=Server=localhost,1433;Database=GaonLoop;User Id=sa;Password=YourPassword;Encrypt=false;TrustServerCertificate=true
```

Set a private, long random value for `JWT_SECRET` before using the server outside local development. Keep `.env` out of Git; it contains credentials and signing secrets.

Start the API:

```sh
npm start
```

For development with automatic restarts:

```sh
npm run dev
```

The API is available at `http://localhost:5000` unless `PORT` is set. The frontend's `VITE_API_URL` should point to this address.

## Database setup

On startup, the server initializes the `GaonLoop` database and schema and applies available migrations. The first run also loads demo data. To run the explicit initialization script:

```sh
npm run db:init
```

SQL Server must accept TCP connections. For a local default instance, enable TCP/IP in SQL Server Configuration Manager and ensure the port (commonly `1433`) is reachable. Use SQL authentication; this application does not configure Windows integrated authentication.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No | API listening port; defaults to `5000`. |
| `UPLOAD_ROOT` | No | Writable root directory for `uploads/` and `private_uploads/`; defaults to the server directory locally and `/tmp/gaonloop-storage` on Vercel. |
| `DB_CONNECTION` | Yes | SQL Server connection string. |
| `JWT_SECRET` | Yes for deployment | Signs authentication tokens. The code has a development fallback; configure a secret for real use. |
| `CLIENT_URL` | No | Frontend URL used in notification links; defaults to `http://localhost:5173`. |
| `GOOGLE_MAPS_API_KEY` | No | Enables Google Places lookups. |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | No | Credentials for WhatsApp Cloud API notifications. |
| `WHATSAPP_TEMPLATE`, `WHATSAPP_TEMPLATE_LANG` | No | Optional approved template for WhatsApp messages outside Meta's free text window. |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | No | SMS gateway endpoint and optional bearer token for mobile OTP delivery. |
| `DATA_GOV_API_KEY` | No | Enables live mandi prices from data.gov.in. |
| `MANDI_RESOURCE_ID` | No | data.gov.in resource identifier; the app has a default. |

Without optional integration credentials, related features remain unconfigured or use the development fallback described in the app. Do not commit real credentials.

## Upload storage

Public listing and profile images are stored under `uploads/` and served at `/uploads/`. Identity and provider verification documents are stored under `private_uploads/` and must never be exposed as static files. Both directories contain runtime user data and are excluded from Git. Back them up and protect them according to your deployment's data retention needs.

On Vercel, the server uses `/tmp/gaonloop-storage` because the deployed application directory is read-only. Files in `/tmp` are temporary and may disappear between invocations or deployments; use persistent object storage for uploads that need to survive.

## Deployment notes

- Build and serve the frontend separately; set its `VITE_API_URL` to the deployed API URL.
- Set `CLIENT_URL`, `DB_CONNECTION`, and a strong `JWT_SECRET` for the deployment environment.
- Use HTTPS and restrict database/network access to the application server.
- Persist `uploads/` and `private_uploads/` outside ephemeral containers if user files must survive redeployments.
