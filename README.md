# ResumeShelf

A private home for role-specific resumes. ResumeShelf includes account registration and sign-in, a searchable library, file-type filters, version history, and downloads. Resume files live in a private S3 bucket; MongoDB stores account and resume metadata.

## What you need

- Node.js 20.19+
- MongoDB (local or hosted)
- An AWS S3 bucket in a region you control, with server-side encryption enabled and public access blocked
- AWS credentials available to the server through its environment, profile, or role

The server uses the AWS SDK credential chain. For local work, you can use an AWS profile or set the access key variables in `server/.env`. Grant the server identity only the S3 permissions it needs on this bucket: `s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject`.

## Run locally

1. Copy `server/.env.example` to `server/.env`.
2. Set `MONGODB_URI`, a random `JWT_SECRET` of at least 32 characters, `AWS_REGION`, and `AWS_S3_BUCKET`. Set AWS credentials only if your local AWS profile is not configured.
3. From the project root, install dependencies and start both apps:

   ```sh
   npm install
   npm run dev
   ```

4. Open the Vite URL printed in your terminal (usually `http://localhost:5173`) and create an account.

The Vite development server proxies `/api` requests to Express on port 4000. The API will not start without MongoDB and a valid JWT secret. Upload and download actions also require S3 configuration.

## Production build

```sh
npm run build
```

Set `NODE_ENV=production` and the same server environment variables, then run `npm start`. Express serves the built client and API from the same origin. Terminate TLS at your hosting platform so the authentication cookie can use the `Secure` flag.

## Notes

- Passwords are hashed with bcrypt. Authentication uses a seven-day, HTTP-only, same-site cookie; the JWT is not exposed to browser JavaScript.
- Uploads are limited to PDF, DOC, and DOCX files up to 10 MB.
- Every upload creates a distinct S3 object and version record. Adding a new version keeps prior versions available in storage.
- For reliable deployment, configure MongoDB backups and S3 lifecycle/versioning policies according to your retention needs.
