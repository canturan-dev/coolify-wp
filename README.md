# Coolify WordPress

A Next.js application for managing WordPress deployments via Coolify.

> v0.1.1 — last updated 2026-08-03

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Database

```bash
# Generate migrations
npm run db:generate

# Run migrations
npm run db:migrate

# Push schema changes
npm run db:push

# Open Drizzle Studio
npm run db:studio
```

## Built With

- [Next.js](https://nextjs.org) — React framework
- [Drizzle ORM](https://orm.drizzle.team) — Database ORM
- [Better Auth](https://better-auth.com) — Authentication
- [Tailwind CSS](https://tailwindcss.com) — Styling
