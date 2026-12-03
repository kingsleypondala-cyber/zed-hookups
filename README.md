# ZED HOOKUPS

A starter production-oriented web application for an **18+ dating and social connection community**. It includes account registration/login, member discovery, editable profiles, moderated profile-photo uploads, private one-to-one messages, member reports and a single owner-admin dashboard.

> This is a deployable codebase, not a live hosted website. It needs a PostgreSQL database, hosting, environment variables and an owner-admin account before public launch. Review the security checklist below before inviting members.

## Requirements

- Node.js 20 or newer
- PostgreSQL database
- A hosting provider that supports a persistent Node web service and persistent file storage (or replace local uploads with object storage)

## Run locally

1. Install Node.js and PostgreSQL.
2. Create a database named `zed_hookups`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` and a long random `SESSION_SECRET` (at least 32 characters).
4. Install dependencies:

   ```bash
   npm install
   ```

5. Create database tables:

   ```bash
   npm run db:init
   ```

6. Create the one owner administrator. This command only creates an admin if no admin exists:

   ```bash
   npm run admin:create
   ```

   Enter your own email, a strong password of at least 12 characters, display name, date of birth and country. Do not share the admin password. There is no public admin registration.

7. Start the website:

   ```bash
   npm start
   ```

8. Open `http://localhost:3000`.

## Deploy online

1. Create a PostgreSQL database with your chosen host.
2. Create a Node web service from this project folder/repository. Build command: `npm install`. Start command: `npm start`.
3. Set these environment variables in the host dashboard:
   - `NODE_ENV=production`
   - `DATABASE_URL` = your hosted PostgreSQL connection string
   - `SESSION_SECRET` = a newly generated random secret of 32+ characters
   - `APP_ORIGIN` = your final HTTPS website origin (for example `https://your-domain.example`)
   - `UPLOAD_DIR` = a writable persistent disk path if your host provides one (for example `/var/data/uploads`)
4. Run the database setup command once against the production database: `npm run db:init`.
5. Run the owner setup command once against production: `npm run admin:create`.
6. Attach a persistent disk for uploaded photos. The app stores photo files on disk; without persistent storage, a redeploy may delete uploaded images. For larger production use, migrate uploads to private object storage.
7. Add a custom domain and enable HTTPS before inviting members.

Do not put `.env`, database credentials, admin passwords or uploaded member photos in a public repository.

## Owner administration

The first admin is created manually with `npm run admin:create`. The setup script refuses to create another admin if one already exists. Only the admin role can call `/api/admin/*`. From the Owner admin page, the owner can suspend/restore member accounts, approve/reject photos and review/dismiss reports.

If the owner password is lost, reset it through a secure database/operations procedure; do not create a public admin-signup page.

## Included features and current limits

- Adult-only registration (18+ enforced by the server)
- Email/password accounts and server-side sessions
- Member discovery (up to 100 most recently registered active accounts)
- Profile editing
- Profile photo upload with administrator approval before display
- Private text messaging between signed-in members
- Report and moderation workflows
- Single owner administrator

Not included yet: email verification, password reset emails, payment/subscriptions, automated identity/age verification, real-time chat/push notifications, likes/mutual matches, location-based search, advanced search filters, content scanning, image object storage, backups or a privacy-policy/terms workflow. Do not advertise these as available until implemented and tested.

## Launch safety checklist

Before opening registration to the public, configure HTTPS, automated database backups, persistent/private photo storage, email verification and account recovery, a privacy policy and terms, a process for abuse reports and urgent safety requests, and moderation coverage. Test account suspension, report handling, photo moderation, access control and data deletion. Keep the service restricted to adults 18+ and do not claim age verification beyond the date-of-birth check currently implemented.
