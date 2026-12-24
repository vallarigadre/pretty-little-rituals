# Pretty Little Rituals

A beauty blog pairing luxury and everyday Amazon products, built as a fast static site for Netlify. Every post is a markdown file in the `posts/` folder.

## Put it online (one time, about 15 minutes)

1. **Create a GitHub repository.** Sign in at github.com, click New repository, name it `pretty-little-rituals`, and create it.
2. **Upload the files.** On the new repo page, click "uploading an existing file", drag in everything from this folder (including the `posts`, `pages` and `static` folders), and commit.
3. **Connect Netlify.** In Netlify, choose Add new site, then Import an existing project, pick GitHub and the `pretty-little-rituals` repo. Netlify reads `netlify.toml`, so the build settings fill themselves in. Click Deploy.
4. **Name the site.** In Site configuration, choose Change site name and enter `prettylittlerituals`. Your site is then at https://prettylittlerituals.netlify.app. If that name is taken, pick another and update `url` in `site.config.json` to match.
5. **Turn on the newsletter form.** In Netlify, open Forms and click Enable form detection, then redeploy once. Sign-ups appear under Forms, newsletter.
6. **Tell Amazon.** In Amazon Associates, go to Account settings, Edit your website list, and add the new site URL.

## Publish a new post (twice a week, automatic)

1. At 8:53 am IST the blog task writes the post and uploads it here as a draft (`draft: true`). The draft has its own preview page with a "Draft preview" banner, but it stays off the home page, section pages, sitemap, RSS and Google.
2. Photos: in a Claude desktop task on your laptop, attach the photos file and paste the photo request from the blog message. It makes the photos in ChatGPT with the built-in browser and uploads them to `static/images`.
3. Links: on the Link Swap page, paste a SiteStripe link for each product and press Publish. The "Pretty Little Rituals: publish post" task swaps the links, removes `draft: true` and pushes. The post is live a few minutes later.

You can still edit any post right on GitHub: open the file, click the pencil icon, change text or links, and commit.

Good to know:
- Full amazon.com links get the `your new tracking ID` tag automatically (any other tag is swapped for it), and all Amazon links are marked as sponsored for Google. Short SiteStripe links (link.amazon or amzn.to) keep whatever tracking ID was picked in SiteStripe when the link was made, so choose `your new tracking ID` in the SiteStripe tracking ID menu before copying a link.
- Em dashes are swapped for commas when the site builds.
- Posts dated in the future wait until their date.
- The homepage photo is `static/images/hero.jpg`. Replace it with a portrait JPG (about 900 x 1350) to change it.

## Post format (Nov 2026 refresh)

Every post follows the same shape, based on what ranks and converts for beauty affiliate blogs in 2026 (answer first, scannable picks, real detail, FAQ).

```yaml
---
title: "Post title"
subtitle: "One-line subtitle"
date: 2026-11-10
updated: 2026-11-20        # optional: shows "Updated" and tells Google the page is fresh
category: Skincare          # Skincare, Makeup, K-Beauty, Hair & Tools, Fragrance & Body or Gift Guides
description: "Under 155 characters, used by Google and social shares"
verdict: "One or two sentences: the short answer, shown in a box at the top"
tags: [winter skincare routine, splurge or save]
trending: true              # optional: shows the post in the homepage Trending now row
pin_title: "Pinterest title"
pin_description: "Pinterest description"
cover: "/images/slug.jpg"
cover_alt: "Cover photo description"
---
```

Body, in this order:

1. The italic affiliate disclosure line.
2. A short hook intro (2 to 3 short paragraphs).
3. One `##` section per step or category. Inside, pick paragraphs written exactly like this (the site turns them into pick cards and builds the Quick picks box at the top of the post automatically):
   `**The splurge:** [Product name](https://www.amazon.com/dp/ASIN?tag=creativedi03c-20) why it earns the spot.`
   `**The everyday:** [Product name](https://www.amazon.com/dp/ASIN?tag=creativedi03c-20) why it earns the spot.`
   Then one or two sentences on who should pick which.
4. `## Side by side`: a markdown comparison table (pick, type, size, texture or finish, best for). No prices.
5. `## Worth the splurge?`: the honest verdict.
6. `## FAQ`: 3 to 5 real questions as `### Question?` with a short answer under each (the site adds FAQ data for Google).
7. A short close with a link to a related post, then: "Prices change often, so check the current price on Amazon before you buy."

Rules: 1,200 to 1,800 words, real Amazon products found on amazon.com and linked by /dp/ASIN, no prices, no medical or results claims, never claim V tested a product, no em dashes. Set `quickpicks: false` in the front matter to hide the Quick picks box on a post.

## Change site settings

`site.config.json` holds the name, tagline, site URL, author, Amazon tag and the sections. `pages/` holds About, Affiliate disclosure and Privacy. `static/style.css` holds the design.

## Preview on your own computer (optional)

Install Node.js, then in this folder run `npm install` and `npm start`.

## Your private stats page

Open https://prettylittlerituals.netlify.app/admin/ and sign in with your stats password. It shows:

- Views and read-throughs for every post (a read-through means the reader scrolled at least 60% of the post).
- Amazon clicks: which products, from which post, in the story or in the shop list.
- Where readers came from: Pinterest, Instagram, Threads, Google, Direct and more.
- Day-by-day views and clicks, devices and countries.

Counts are anonymous, with no cookies. Once you sign in, that browser stops counting your own visits.

To get credit for Instagram and Threads traffic (those apps often hide where a visit came from), add a tag to links you share there:
`https://prettylittlerituals.netlify.app/posts/your-post/?utm_source=instagram` (or `threads`, `pinterest`, `newsletter`).

To change the password: in Netlify, open Site configuration, Environment variables, add `STATS_PASSWORD` with your new password, and redeploy. Sales and earnings are in Amazon Associates under the `your new tracking ID` tracking ID.

How it works: `static/t.js` sends each event to `netlify/functions/t.mjs`, which stores it in Netlify Blobs. Every hour `compact-stats.mjs` rolls events into daily totals, and `/api/stats` (`stats.mjs`) serves them to `static/admin/index.html`.

## See how many people read each post (optional extras)

The site is ready for Cloudflare Web Analytics, which is free and uses no cookies.

1. Create a free account at cloudflare.com and open Web Analytics.
2. Add a site, enter your Netlify address (for example prettylittlerituals.netlify.app), and choose the JavaScript snippet option.
3. Copy the token from the snippet. It is the long code after `"token":`.
4. Open `site.config.json` on GitHub, paste it between the quotes on the `cloudflareAnalyticsToken` line, and commit.

Netlify rebuilds the site and every page starts counting. Your numbers (page views, top posts, where readers came from, countries) appear in the Cloudflare dashboard.

### Google Analytics (GA4)

1. Go to analytics.google.com, create an account and a property for Pretty Little Rituals, then add a Web data stream with the address https://prettylittlerituals.netlify.app.
2. Copy the Measurement ID (it starts with `G-`).
3. Open `site.config.json` on GitHub, paste it between the quotes on the `googleAnalyticsId` line, and commit.

Every page starts reporting within a day. Clicks on Amazon links are also counted as an `affiliate_click` event, so you can see which posts send readers to shop.

## Get found on Google and Pinterest

Each post already gets a meta description (the `description:` line), social preview tags, article structured data and a sitemap with dates and cover photos.

1. Google Search Console: at search.google.com/search-console add a "URL prefix" property for https://prettylittlerituals.netlify.app, choose "HTML tag", and copy only the `content="..."` code into the `googleSiteVerification` line of `site.config.json`. Commit, press Verify, then submit `sitemap.xml` under Sitemaps.
2. Pinterest: in Pinterest business settings, claim the website with the HTML tag option and paste the code into the `pinterestVerification` line.

Write a description of 140 to 160 characters that uses the phrase people search for (for example "how to decorate with plaid").

### Amazon product photos (Dec 2026)
End every "**The splurge:**" and "**The everyday:**" paragraph with the product's ASIN as `{asin:B0XXXXXXXX}` (the 10-character ID from its amazon.com/dp/ link). The site hides the token and shows the official Amazon product photo beside the pick, loaded in the browser through /api/covers (Amazon Creators API, refreshed within 24 hours). Keep the token when swapping in SiteStripe links, because link.amazon links don't carry the ASIN. Never download Amazon images into the site.
