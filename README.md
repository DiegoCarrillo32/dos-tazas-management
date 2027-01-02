This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
# dos-tazas-management

## Roasting app connection

The Inventory page shows coffee balances from the roasting app when these server-only variables are set (never with `NEXT_PUBLIC_`):

- `VENTAS_API_KEY`: the read-only key, or the full key once picking is on.
- `VENTAS_USER_ID`: the id of the account that may see the balances.
- `VENTAS_ALISTAR`: `true` turns on packing orders from the containers ("Empacar"), which deducts coffee in the roasting app. Pending orders then only become packed (`roasted` in the database) by picking them. Needs the full key. It also turns on "Empacar por la caja" (`/pack`), which packs several orders at once starting from the containers.
