// Pretty Little Rituals: static site builder.
// Reads posts/*.md and pages/*.md, writes a complete site to dist/.
// Run locally with `npm run build`. Netlify runs the same command on every deploy.

const fs = require("fs");
const CSS_VERSION = require("crypto").createHash("md5").update(require("fs").readFileSync(require("path").join(__dirname, "static/style.css"))).digest("hex").slice(0, 10);
const path = require("path");
const T_VERSION = require("crypto").createHash("md5").update(fs.readFileSync(path.join(__dirname, "static/t.js"))).digest("hex").slice(0, 10);
const matter = require("gray-matter");
const { marked } = require("marked");

const ROOT = __dirname;
const OUT = path.join(ROOT, "dist");
const site = JSON.parse(fs.readFileSync(path.join(ROOT, "site.config.json"), "utf8"));
const SITE_URL = site.url.replace(/\/$/, "");

marked.setOptions({ gfm: true });

// ---------- helpers ----------
const esc = (s = "") =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const slugify = (s) =>
  String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

const stripEmDashes = (s) => s.replace(/\s*—\s*/g, ", ");

function write(rel, html) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

function formatDate(d) {
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

function sectionFor(name) {
  const want = String(name || "").toLowerCase().trim();
  const found = site.sections.find((s) => s.name.toLowerCase() === want || s.slug === want || (s.aliases || []).some((a) => a.toLowerCase() === want));
  return found || site.sections[0];
}

// Guess a section when a post file has no category in its front matter.
function guessSection(text) {
  const t = text.toLowerCase();
  const score = (words) => words.reduce((n, w) => n + (t.split(w).length - 1), 0);
  const skin = score(["serum", "moisturizer", "cleanser", "skincare", "sunscreen", "toner", "cream"]);
  const makeup = score(["lipstick", "mascara", "foundation", "concealer", "blush", "makeup", "highlighter"]);
  const hair = score(["hair", "shampoo", "blowout", "curl", "dryer", "brush", "tool"]);
  const scent = score(["perfume", "fragrance", "scent", "eau de", "cologne", "body mist", "body lotion"]);
  const kbeauty = score(["k-beauty", "korean", "medicube", "cosrx", "anua"]);
  const best = Math.max(skin, makeup, hair, scent, kbeauty);
  if (best === kbeauty && kbeauty > 0) return "K-Beauty";
  if (best === makeup && makeup > 0) return "Makeup";
  if (best === hair && hair > 0) return "Hair & Tools";
  if (best === scent && scent > 0) return "Fragrance & Body";
  return "Skincare";
}

// Clean up a raw file from the scheduled task if it was dropped in as is:
// remove the private "Editor notes" block and pull the title from the first H1.
function cleanRawMarkdown(body) {
  let b = body.replace(/\r\n/g, "\n");
  b = b.replace(/^#{1,3}[^\n]*editor notes[\s\S]*?(?=^---\s*$|^#\s)/im, "");
  b = b.replace(/^---\s*\n/, "");
  return b.trim();
}

// Tag Amazon links, mark them sponsored, and open outside links in a new tab.
function processLinks(html) {
  return html.replace(/<a href="([^"]+)"([^>]*)>/g, (m, href, rest) => {
    let url = href.replace(/&amp;/g, "&");
    const isAmazon = /^https?:\/\/(www\.)?(amazon\.com|amzn\.to|a\.co|link\.amazon)\//i.test(url);
    if (isAmazon && /amazon\.com/i.test(url) && site.amazonTag) {
      if (/[?&]tag=/.test(url)) url = url.replace(/([?&])tag=[^&#]*/, "$1tag=" + site.amazonTag);
      else url += (url.includes("?") ? "&" : "?") + "tag=" + site.amazonTag;
    }
    const external = /^https?:\/\//i.test(url) && !url.startsWith(SITE_URL);
    let attrs = "";
    if (isAmazon) attrs = ' rel="sponsored nofollow noopener" target="_blank" class="shop-link"';
    else if (external) attrs = ' rel="noopener" target="_blank"';
    return `<a href="${esc(url)}"${rest}${attrs}>`;
  });
}

// In-story photos: show the ones that exist in static/images, hide the rest until uploaded.
function inlinePhotos(html) {
  return html.replace(/<p>\s*<img src="(\/images\/[^"]+)" alt="([^"]*)"[^>]*>\s*<\/p>/g, (m, src, alt) =>
    fs.existsSync(path.join(ROOT, "static", src))
      ? `<figure class="story-photo"><img src="${src}" alt="${alt}" loading="lazy"></figure>`
      : "");
}

// "**The splurge:** ..." and "**The everyday:** ..." paragraphs become labelled pick cards.
// A product photo written at the start of a pick (![alt](/images/x.jpg)) shows as a small photo
// beside the text once the file is in static/images, and stays hidden until then.
// Amazon product photos: a pick ending in {asin:B0XXXXXXXX} (or whose first link is an amazon.com/dp/ link)
// gets the product's official Amazon image, loaded in the browser from /api/covers (Amazon Creators API).
// Amazon's images are always shown straight from Amazon's servers, never saved into the site.
const ASIN_TOKEN = /\s*\{asin:\s*([A-Z0-9]{10})\s*\}/i;
function renderPicks(html) {
  return html.replace(/<p><strong>The (splurge|everyday):?<\/strong>:?\s*(?:<img src="(\/images\/[^"]+)" alt="([^"]*)"[^>]*>\s*)?([\s\S]*?)<\/p>/gi, (m, kind, src, alt, rest) => {
    const k = kind.toLowerCase();
    let asin = "";
    const tok = rest.match(ASIN_TOKEN);
    if (tok) { asin = tok[1].toUpperCase(); rest = rest.replace(ASIN_TOKEN, ""); }
    const first = rest.match(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!asin && first) { const d = first[1].match(/amazon\.com\/(?:[^/]+\/)?dp\/([A-Z0-9]{10})/i); if (d) asin = d[1].toUpperCase(); }
    const photo = src && fs.existsSync(path.join(ROOT, "static", src));
    const text = `<span class="pick__label">The ${k}</span>${rest}`;
    if (asin && first) {
      const name = esc(first[2].replace(/<[^>]+>/g, "").trim());
      const inner = photo ? `<img class="pick__img" src="${src}" alt="${alt}" loading="lazy" width="200" height="200">` : "";
      const amz = `<a class="pick__amz" href="${first[1]}" rel="sponsored nofollow noopener" target="_blank" data-asin="${asin}" data-alt="${name}" aria-label="${name} on Amazon">${inner}</a>`;
      return `<div class="pick pick--${k}${photo ? " pick--photo" : ""}"><p>${text}</p>${amz}</div>`;
    }
    return photo
      ? `<div class="pick pick--${k} pick--photo"><img class="pick__img" src="${src}" alt="${alt}" loading="lazy" width="200" height="200"><p>${text}</p></div>`
      : `<p class="pick pick--${k}">${text}</p>`;
  });
}

function stripAsin(html) { return html.replace(/\s*\{asin:\s*[A-Z0-9]{10}\s*\}/gi, ""); }

// Give every h2 an id so the Quick picks box can jump to it.
function headingIds(html) {
  const used = {};
  return html.replace(/<h2>([\s\S]*?)<\/h2>/g, (m, inner) => {
    let id = slugify(inner.replace(/<[^>]+>/g, "")) || "section";
    used[id] = (used[id] || 0) + 1;
    if (used[id] > 1) id += "-" + used[id];
    return `<h2 id="${id}">${inner}</h2>`;
  });
}

// Quick picks: one row per section that has a splurge or everyday pick, built from the pick cards.
function quickPicks(html) {
  const rows = [];
  const parts = html.split(/(?=<h2 id=")/);
  for (const part of parts) {
    const h = part.match(/^<h2 id="([^"]+)">([\s\S]*?)<\/h2>/);
    if (!h) continue;
    const pick = (kind) => {
      const m = part.match(new RegExp(`class="pick pick--${kind}[^"]*">[\\s\\S]*?(<a href="[^"]+"[^>]*>[\\s\\S]*?<\\/a>)`));
      return m ? m[1] : "";
    };
    const splurge = pick("splurge"), everyday = pick("everyday");
    if (!splurge && !everyday) continue;
    const label = h[2].replace(/<[^>]+>/g, "").replace(/^Step \d+:\s*/i, "");
    rows.push(`<tr><th scope="row"><a href="#${h[1]}">${label}</a></th><td>${splurge || "&nbsp;"}</td><td>${everyday || "&nbsp;"}</td></tr>`);
  }
  if (rows.length < 2) return html;
  const box = `<aside class="quickpicks" aria-labelledby="qp-h"><p class="quickpicks__h" id="qp-h">Quick picks</p>
  <table><thead><tr><th scope="col">For</th><th scope="col">The splurge</th><th scope="col">The everyday</th></tr></thead><tbody>${rows.join("")}</tbody></table></aside>`;
  const i = html.indexOf('<h2 id="');
  return i < 0 ? html : html.slice(0, i) + box + "\n" + html.slice(i);
}

// FAQ: an h2 called FAQ (or "Frequently asked questions") followed by h3 questions.
function faqBlock(html) {
  const faq = [];
  const out = html.replace(/<h2 id="([^"]+)">(FAQ|FAQs|Frequently asked questions|Your questions, answered)<\/h2>([\s\S]*?)(?=<h2 id="|$)/i, (m, id, title, rest) => {
    const qs = rest.split(/(?=<h3>)/).filter((x) => x.startsWith("<h3>"));
    qs.forEach((q) => {
      const mm = q.match(/^<h3>([\s\S]*?)<\/h3>([\s\S]*)$/);
      if (mm) faq.push({ q: mm[1].replace(/<[^>]+>/g, "").trim(), a: mm[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() });
    });
    return `<section class="faq" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>${rest}</section>`;
  });
  return { html: out, faq };
}

// ---------- load posts ----------
function loadPosts() {
  const dir = path.join(ROOT, "posts");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .map((file) => {
      const raw = fs.readFileSync(path.join(dir, file), "utf8");
      const { data, content } = matter(raw);
      let body = cleanRawMarkdown(content);

      let title = data.title;
      if (!title) {
        const h1 = body.match(/^#\s+(.+)$/m);
        if (h1) { title = h1[1].trim(); body = body.replace(h1[0], "").trim(); }
      }
      // A post that repeats its title as an H1 at the top: drop the duplicate.
      if (title) body = body.replace(new RegExp("^#\\s+" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\n"), "");

      const updated = data.updated ? (data.updated instanceof Date ? data.updated : new Date(String(data.updated).slice(0, 10))) : null;
      const fileDate = file.match(/(\d{4}-\d{2}-\d{2})/);
      const date = data.date instanceof Date ? data.date : new Date(data.date ? String(data.date).slice(0, 10) : fileDate ? fileDate[1] : Date.now());

      const fileSlug = file.replace(/\.md$/, "").replace(/^blog-/, "").replace(/^\d{4}-\d{2}-\d{2}-/, "");
      const slug = data.slug || fileSlug || slugify(title);
      const section = sectionFor(data.category || guessSection(body));

      body = stripEmDashes(body);
      let html = headingIds(stripAsin(renderPicks(shopBlocks(renderProducts(inlinePhotos(processLinks(marked.parse(body)))), "post"))))
        .replace(/^\s*<p><em>([^<]*Amazon Associate[^<]*)<\/em><\/p>/i, '<p class="disclosure">$1</p>');
      if (data.quickpicks !== false) html = quickPicks(html);
      const faqOut = faqBlock(html);
      html = faqOut.html;
      if (data.verdict) {
        const v = `<aside class="verdict"><p class="verdict__h">The short answer</p><p>${esc(stripEmDashes(String(data.verdict)))}</p></aside>`;
        html = /^\s*<p class="disclosure">/.test(html) ? html.replace(/(<p class="disclosure">[\s\S]*?<\/p>)/, "$1" + v) : v + html;
      }
      const text = html.replace(/<[^>]+>/g, " ");
      const words = text.split(/\s+/).filter(Boolean).length;
      const firstPara = (html.match(/<p>([\s\S]*?)<\/p>/) || [, ""])[1].replace(/<[^>]+>/g, "");

      return {
        file, slug, title: stripEmDashes(title || slug), date,
        subtitle: data.subtitle ? stripEmDashes(data.subtitle) : "",
        description: stripEmDashes(data.description || firstPara.slice(0, 155)),
        section, tags: data.tags || [], cover: data.cover || "", coverAlt: data.cover_alt || "",
        pinTitle: data.pin_title || "", pinDescription: data.pin_description || "",
        draft: data.draft === true,
        updated: updated && !isNaN(updated) ? updated : null,
        trending: data.trending === true,
        faq: faqOut.faq,
        hasDisclosure: /amazon associate/i.test(body),
        hasShopLinks: /class="shop-link"/.test(html),
        readMinutes: Math.max(3, Math.round(words / 230)),
        html, url: `/posts/${slug}/`,
      };
    })
    .sort((a, b) => b.date - a.date);
}

function loadPages() {
  const dir = path.join(ROOT, "pages");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((file) => {
    const { data, content } = matter(fs.readFileSync(path.join(dir, file), "utf8"));
    const slug = data.slug || file.replace(/\.md$/, "");
    return { slug, title: data.title || slug, description: data.description || "", html: processLinks(marked.parse(stripEmDashes(content))) };
  });
}


// ---------- your own products (from site.config.json "products") ----------
// In a post, a paragraph that is only {{product:ID}} becomes a product card.
const PRODUCTS = Object.fromEntries((site.products || []).map((p) => [p.id, p]));
function productCard(p, variant = "") {
  if (!p) return "";
  return `<aside class="product${variant ? " product--" + variant : ""}" aria-label="${esc(p.free ? "Free download" : "From the shop")}">
  <a class="product__img" href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" width="600" height="600"></a>
  <div class="product__body">
    <p class="product__kicker">${p.free ? "Free download" : "Pretty Little Rituals"}</p>
    <p class="product__name"><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a></p>
    <p class="product__blurb">${esc(p.blurb)}</p>
    <p class="product__buy"><a class="btn ${p.free ? "btn--sage" : "btn--peach"} product-link" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.button || (p.free ? "Get it free" : "Get it"))}</a><span class="product__price">${esc(p.price)}</span></p>
  </div>
</aside>`;
}

// V's own shop (Pretty Little Rituals on Shopify). Product data lives in shop.json.
const shop = fs.existsSync(path.join(ROOT, "shop.json")) ? JSON.parse(fs.readFileSync(path.join(ROOT, "shop.json"), "utf8")) : null;
const shopUrl = (p, place) => `${shop.url}/${p}?utm_source=prettylittlerituals.blog&utm_medium=blog&utm_campaign=${place}`;
const shopProduct = (h) => shop && shop.products.find((p) => p.handle === h);
function shopCard(p, place) {
  return `<a class="ownshop__item" href="${esc(shopUrl("products/" + p.handle, place))}" target="_blank" rel="noopener">
    <img src="${esc(p.image)}&width=600" alt="${esc(p.title)}" loading="lazy" width="600" height="600">
    <span class="ownshop__title">${esc(p.title)}</span>
    <span class="ownshop__price">$${esc(p.price)}</span>
  </a>`;
}
function shopBlockHtml(items, place) {
  return `<aside class="ownshop" id="our-shop" aria-label="From the Pretty Little Rituals shop">
  <p class="ownshop__kicker">From my own little line</p>
  <div class="ownshop__grid ownshop__grid--${items.length}">${items.map((p) => shopCard(p, place)).join("")}</div>
  <p class="ownshop__note">Made for this blog. ${esc(shop.note)} <a href="/shop/">See the whole shop</a>.</p>
</aside>`;
}
// In a post, a paragraph with {{shop:handle}} or {{shop:handle-one,handle-two}} becomes a card row of V's own pieces.
function shopBlocks(html, place) {
  if (!shop) return html.replace(/<p>\s*\{\{shop:[^}]*\}\}\s*<\/p>/g, "");
  return html.replace(/<p>\s*\{\{shop:([^}]*)\}\}\s*<\/p>/g, (m, list) => {
    const items = list.split(",").map((h) => shopProduct(h.trim())).filter(Boolean).slice(0, 4);
    return items.length ? shopBlockHtml(items, place) : "";
  });
}
function renderProducts(html) {
  return html.replace(/<p>\s*\{\{\s*product:\s*([a-z0-9-]+)\s*\}\}\s*<\/p>/gi, (m, id) => productCard(PRODUCTS[id]) || "");
}

// ---------- pieces ----------
const motifs = {
  skincare: `<svg viewBox="0 0 160 160" aria-hidden="true"><path d="M58 62h44v76a8 8 0 0 1-8 8H66a8 8 0 0 1-8-8z"/><path d="M68 62V44h24v18M72 44V26h16v18M80 26c0-8 8-10 16-10"/></svg>`,
  makeup: `<svg viewBox="0 0 160 160" aria-hidden="true"><path d="M58 92h44v54H58zM66 92V62h28v30"/><path d="M68 62V34l24-16v44"/></svg>`,
  "hair-and-tools": `<svg viewBox="0 0 160 160" aria-hidden="true"><path d="M40 24h80v44H40zM52 68v68M68 68v68M84 68v68M100 68v68M116 68v48M44 68v48"/></svg>`,
  "k-beauty": `<svg viewBox="0 0 160 160" aria-hidden="true"><path d="M52 70h56v68a8 8 0 0 1-8 8H60a8 8 0 0 1-8-8z"/><path d="M60 70V56h40v14M70 56V40h20v16M52 100h56"/></svg>`,
  "gift-guides": `<svg viewBox="0 0 160 160" aria-hidden="true"><path d="M32 70h96v76H32zM26 50h108v20H26zM80 50v96"/><path d="M80 50c-10-24-38-24-34-6 2 8 22 6 34 6zM80 50c10-24 38-24 34-6-2 8-22 6-34 6z"/></svg>`,
  fragrance: `<svg viewBox="0 0 160 160" aria-hidden="true"><path d="M46 64h68a8 8 0 0 1 8 8v64a8 8 0 0 1-8 8H46a8 8 0 0 1-8-8V72a8 8 0 0 1 8-8z"/><path d="M68 64V48h24v16M64 48V30h32v18"/></svg>`,
};

function cover(post, size = "md") {
  const s = post.section.slug;
  const coverReady = post.cover && (!post.cover.startsWith("/") || fs.existsSync(path.join(ROOT, "static", post.cover)));
  if (coverReady) {
    return `<div class="cover cover--${size} cover--photo"><img src="${esc(post.cover)}" alt="${esc(post.coverAlt || post.title)}" loading="${size === "lg" ? "eager" : "lazy"}"></div>`;
  }
  return `<div class="cover cover--${size} cover--${s}" aria-hidden="true">
    <span class="cover__section">${esc(post.section.name)}</span>
    <span class="cover__motif">${motifs[s] || motifs.skincare}</span>
    <span class="cover__title">${esc(post.title)}</span>
  </div>`;
}

function meta(post) {
  return `<p class="meta"><time datetime="${post.date.toISOString().slice(0, 10)}">${formatDate(post.date)}</time>, in <a href="/${post.section.slug}/">${esc(post.section.name)}</a>, ${post.readMinutes} min read</p>`;
}

function card(post) {
  return `<article class="card">
    <a class="card__link" href="${post.url}">${cover(post, "sm")}
      <h3 class="card__title">${esc(post.title)}</h3></a>
    <p class="card__dek">${esc(post.subtitle || post.description)}</p>
    ${meta(post)}
  </article>`;
}

const newsletter = !site.newsletter ? "" : `<section class="letter" aria-labelledby="letter-h">
  <div class="letter__inner">
    <p class="kicker">Free printable + The Sunday Ritual</p>
    <h2 id="letter-h">Get the free Splurge or Save Routine Planner</h2>
    <p>Sign up and download it right away: a morning and night routine planner, the K-beauty layering order, a splurge or save tracker and a beauty shelf log. Then get one short letter every Sunday with the week's new stories. Never spam.</p>
    ${process.env.CF_PAGES ? `<form name="newsletter" method="POST" action="/api/subscribe" class="letter__form">` : `<form name="newsletter" method="POST" action="/thanks/" data-netlify="true" netlify-honeypot="company" class="letter__form">
      <input type="hidden" name="form-name" value="newsletter">`}
      <p class="hp"><label>Company <input name="company"></label></p>
      <label for="email" class="sr">Email address</label>
      <input id="email" type="email" name="email" placeholder="you@example.com" required autocomplete="email">
      <button type="submit">Send me the planner</button>
    </form>
  </div>
</section>`;

const PREVIEW = {};
function layout({ title, description, body, path: pagePath = "/", image = "", imageAlt = "", type = "website", jsonld = "", noindex = false, published = null, tags = [] }) {
  if (!noindex) PREVIEW[pagePath] = { title: title || site.name, body };
  if (image && image.startsWith("/")) image = SITE_URL + image;
  const fullTitle = title ? `${title} | ${site.name}` : `${site.name}: ${site.tagline}`;
  const canonical = SITE_URL + pagePath;
  const nav = site.sections.map((s) => `<a href="/${s.slug}/"${pagePath.startsWith("/" + s.slug + "/") ? ' aria-current="page"' : ""}>${s.name}</a>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description || site.description)}">
${noindex ? '<meta name="robots" content="noindex, nofollow">' : ""}
<link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title || site.name)}">
<meta property="og:description" content="${esc(description || site.description)}">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${canonical}">
${image ? `<meta property="og:image" content="${esc(image)}">` : ""}
${image && imageAlt ? `<meta property="og:image:alt" content="${esc(imageAlt)}">` : ""}
<meta property="og:locale" content="en_US">
${published ? `<meta property="article:published_time" content="${published.toISOString()}">\n<meta property="article:author" content="${esc(site.author)}">` : ""}
${tags.map((t) => `<meta property="article:tag" content="${esc(t)}">`).join("\n")}
<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${esc(title || site.name)}">
<meta name="twitter:description" content="${esc(description || site.description)}">
${image ? `<meta name="twitter:image" content="${esc(image)}">` : ""}
${noindex ? "" : '<meta name="robots" content="index, follow, max-image-preview:large">'}
${site.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(site.googleSiteVerification)}">` : ""}
${site.pinterestVerification ? `<meta name="p:domain_verify" content="${esc(site.pinterestVerification)}">` : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(site.name)}" href="/rss.xml">
<link rel="preload" href="/fonts/bodoni-moda-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/dm-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css?v=${CSS_VERSION}">
${jsonld}
${/^G-[A-Z0-9]+$/.test(site.googleAnalyticsId || "") ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${site.googleAnalyticsId}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());gtag("config","${site.googleAnalyticsId}");
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(a&&/(amazon\\.com|amzn\\.to|a\\.co|link\\.amazon)/.test(a.hostname))gtag("event","affiliate_click",{link_url:a.href,link_text:(a.textContent||"").trim().slice(0,100)});});</script>` : ""}
${noindex || !site.stats ? "" : `<script defer src="/t.js?v=${T_VERSION}"></script>`}
${site.cloudflareAnalyticsToken ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${esc(site.cloudflareAnalyticsToken)}"}'></script>` : ""}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <div class="masthead__inner">
    <a class="wordmark" href="/"><span>${esc(site.name)}</span></a>
    <nav class="nav" aria-label="Sections">${nav}${(shop || (site.products || []).length) ? `<a href="/shop/"${pagePath === "/shop/" ? ' aria-current="page"' : ""}>Shop</a>` : ""}<a href="/about/"${pagePath === "/about/" ? ' aria-current="page"' : ""}>About</a></nav>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <div class="foot__inner">
    <div>
      <p class="wordmark wordmark--small">${esc(site.name)}</p>
      <p class="foot__tag">${esc(site.tagline)}</p>
    </div>
    <nav aria-label="Site">
      ${site.sections.map((s) => `<a href="/${s.slug}/">${s.name}</a>`).join("")}
      <a href="/archive/">All stories</a>
      <a href="/about/">About</a>
      <a href="/disclosure/">Affiliate disclosure</a>
      <a href="/privacy/">Privacy</a>
      <a href="/rss.xml">RSS</a>
    </nav>
    <p class="foot__fine">As an Amazon Associate I earn from qualifying purchases. &copy; ${new Date().getFullYear()} ${esc(site.name)}</p>
  </div>
</footer>
<script>(function(){var c=document.querySelectorAll(".pick__amz[data-asin]");if(!c.length||!window.fetch)return;var a=[];c.forEach(function(e){a.indexOf(e.dataset.asin)<0&&a.push(e.dataset.asin)});fetch("/api/covers?asins="+a.join(",")).then(function(r){return r.ok?r.json():{}}).then(function(m){c.forEach(function(e){var u=m[e.dataset.asin];if(!u)return;var i=new Image();i.onload=function(){i.className="pick__img pick__img--amz";i.alt=e.dataset.alt||"";i.width=200;i.height=200;e.innerHTML="";e.appendChild(i);e.parentNode.classList.add("pick--photo")};i.src=u})})["catch"](function(){})})();</script>
</body>
</html>`;
}

// ---------- pages ----------
function mini(post) {
  return `<article class="mini">
    <a class="mini__link" href="${post.url}">${cover(post, "sm")}<span class="mini__text"><span class="mini__section mini__section--${post.section.slug}">${esc(post.section.name)}</span><span class="mini__title">${esc(post.title)}</span></span></a>
  </article>`;
}

function homePage(posts) {
  const img = (f) => fs.existsSync(path.join(ROOT, "static/images", f));
  const latest = posts.slice(1, 7);
  const heroImg = img("hero.jpg")
    ? `<img src="/images/hero.jpg" alt="${esc(site.heroAlt)}" fetchpriority="high">`
    : `<div class="ph ph--oat" aria-hidden="true">${motifs.fragrance}</div>`;
  const aboutImg = img("about.jpg")
    ? `<img src="/images/about.jpg" alt="A marble vanity with a few pretty beauty products in soft light" loading="lazy">`
    : `<div class="ph ph--oat" aria-hidden="true">${motifs.skincare}</div>`;

  const hero = `<section class="hero wrap" aria-labelledby="hero-h">
  <div class="hero__media"><div class="hero__frame">${heroImg}</div></div>
  <div class="hero__text">
    <p class="kicker">The beauty blog</p>
    <h1 id="hero-h" class="hero__title">Honest beauty picks: <em>one splurge, one save</em></h1>
    <p class="hero__lede">Real stories on skincare, K-beauty, makeup and fragrance, so you know where your money is worth it.</p>
    <div class="hero__actions">
      <a class="btn btn--peach" href="#newest">Read the newest story</a>
      <a class="btn btn--line" href="/archive/">All stories</a>
    </div>
  </div>
</section>`;

  const top = posts[0];
  const newest = !top ? "" : `<section class="newest wrap" id="newest" aria-labelledby="newest-h">
  <a class="newest__img" href="${top.url}" tabindex="-1" aria-hidden="true">${cover(top, "lg")}</a>
  <div class="newest__text">
    <p class="kicker">New on the blog</p>
    <h2 id="newest-h" class="newest__title"><a href="${top.url}">${esc(top.title)}</a></h2>
    <p class="newest__dek">${esc(top.subtitle || top.description)}</p>
    ${top.verdict ? `<p class="newest__verdict"><strong>The short answer:</strong> ${esc(top.verdict.split(/(?<=\.)\s/)[0])}</p>` : ""}
    <a class="btn btn--peach" href="${top.url}">Read the story</a>
  </div>
</section>`;

  const welcome = `<section class="hello wrap" aria-labelledby="hello-h">
  <div class="hello__img">${aboutImg}</div>
  <div class="hello__text">
    <p class="kicker">About the blog</p>
    <h2 id="hello-h" class="h-sec">Hi, welcome to Pretty Little Rituals</h2>
    <p>This is a beauty blog for women who love a good routine but don't want to overspend on it. I write about skincare, Korean skincare and K-beauty finds, makeup, hair tools, fragrance and beauty gifts.</p>
    <p>Every story pairs a splurge with an everyday pick, so you can decide where your money goes.</p>
    <blockquote class="quote"><span aria-hidden="true">&ldquo;</span>Splurge where you'll notice it.<br>Save where you won't.</blockquote>
    <p class="hello__actions"><a class="btn btn--line" href="/about/">More about me</a>${site.amazonStorefront ? ` <a class="btn btn--peach" href="${site.amazonStorefront}" rel="sponsored noopener" target="_blank">Shop my Amazon storefront</a>` : ""}</p>
  </div>
</section>`;

  const sections = `<section class="topics wrap" aria-labelledby="topics-h">
  <p class="kicker">Shop the shelf</p>
  <h2 id="topics-h" class="h-sec">Browse by ritual</h2>
  <div class="topics__grid">${site.sections.map((s) => {
    const f = [`section-${s.slug}.jpg`, s.image].filter(Boolean).find(img);
    return `<a class="topic" href="/${s.slug}/">
      <span class="topic__img">${f ? `<img src="/images/${f}" alt="" loading="lazy">` : `<span class="ph ph--${s.slug}" aria-hidden="true">${motifs[s.slug] || motifs.skincare}</span>`}</span>
      <span class="topic__name">${s.name}</span>
      <span class="topic__blurb">${esc(s.blurb)}</span>
    </a>`;
  }).join("")}</div>
</section>`;

  // Trending row: only when it adds posts that are not already in Latest stories.
  const hot = posts.filter((p) => p.trending).slice(0, 3);
  if (hot.every((p) => latest.includes(p))) hot.length = 0;
  const trending = !hot.length ? "" : `<section class="trending wrap" aria-labelledby="trend-h">
  <p class="kicker">What everyone is searching for</p>
  <h2 id="trend-h" class="h-sec">${esc(site.trendingLabel || "Trending now")}</h2>
  <div class="grid">${hot.map(card).join("")}</div>
</section>`;

  const blog = !latest.length ? "" : `<section class="latest wrap" aria-labelledby="latest-h">
  <p class="kicker">Fresh from the blog</p>
  <h2 id="latest-h" class="h-sec">Latest stories</h2>
  <div class="grid">${latest.map(card).join("")}</div>
  ${posts.length > 7 ? `<p class="center"><a class="btn btn--line" href="/archive/">See every post</a></p>` : ""}
</section>`;

  const homePicks = shop ? (shop.home || []).map(shopProduct).filter(Boolean).slice(0, 4) : [];
  const freebies = !homePicks.length ? "" : `<section class="free home-shop" aria-labelledby="free-h">
  <div class="wrap">
    <p class="kicker center">My own little line</p>
    <h2 id="free-h" class="h-sec center">Shop Pretty Little Rituals</h2>
    <p class="home-shop__dek center">Lip gloss and blush named after the small moments that make a day feel good. ${esc(shop.note)}</p>
    <div class="ownshop__grid ownshop__grid--${homePicks.length}">${homePicks.map((p) => shopCard(p, "home")).join("")}</div>
    <p class="center"><a class="btn btn--line" href="/shop/">Shop all</a></p>
  </div>
</section>`;

  const body = `${hero}\n${newest}\n${welcome}\n\n${sections}\n${trending}\n${blog}\n${freebies}\n${newsletter}`;
  write("index.html", layout({ path: "/", body, description: site.description }));
}

function sectionPages(posts) {
  for (const s of site.sections) {
    const list = posts.filter((p) => p.section.slug === s.slug);
    const body = `<section class="wrap listing">
      <header class="listing__head listing__head--${s.slug}"><h1>${s.name}</h1><p>${esc(s.blurb)}</p></header>
      ${list.length ? `<div class="grid">${list.map(card).join("")}</div>` : `<p class="empty-note">The first ${s.name.toLowerCase()} story is on its way. Meanwhile, <a href="/archive/">browse every story</a>.</p>`}
    </section>${newsletter}`;
    write(`${s.slug}/index.html`, layout({ title: s.name, description: s.blurb, path: `/${s.slug}/`, body }));
  }
}

function archivePage(posts) {
  const byMonth = {};
  posts.forEach((p) => {
    const k = p.date.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    (byMonth[k] = byMonth[k] || []).push(p);
  });
  const body = `<section class="wrap narrow archive"><h1>All stories</h1>
    ${Object.entries(byMonth).map(([m, list]) => `<h2>${m}</h2><ul>${list.map((p) => `<li><a href="${p.url}">${esc(p.title)}</a><span>${esc(p.section.name)}</span></li>`).join("")}</ul>`).join("") || "<p>No stories yet.</p>"}
  </section>`;
  write("archive/index.html", layout({ title: "All stories", path: "/archive/", body }));
}

function postPages(posts, drafts = []) {
  [...posts, ...drafts].forEach((post, i) => {
    const related = posts.filter((p) => p !== post && p.section.slug === post.section.slug).slice(0, 3);
    const more = related.length ? related : posts.filter((p) => p !== post).slice(0, 3);
    const pageUrl = SITE_URL + post.url;
    const coverAbs = post.cover ? (post.cover.startsWith("/") ? SITE_URL + post.cover : post.cover) : "";
    const pinText = post.pinDescription || post.description;
    const pinHref = `https://www.pinterest.com/pin/create/button/?url=${encodeURIComponent(pageUrl)}&description=${encodeURIComponent((post.pinTitle || post.title) + ". " + pinText)}${coverAbs ? "&media=" + encodeURIComponent(coverAbs) : ""}`;
    const disclosure = post.hasShopLinks && !post.hasDisclosure
      ? `<p class="disclosure">This post contains affiliate links. As an Amazon Associate I earn from qualifying purchases, at no extra cost to you. <a href="/disclosure/">Read the disclosure</a>.</p>` : "";

    const jsonld = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title, description: post.description,
      datePublished: post.date.toISOString(), dateModified: (post.updated && post.updated > post.date ? post.updated : post.date).toISOString(), author: { "@type": "Person", name: site.author, url: SITE_URL + "/about/" },
      publisher: { "@type": "Organization", name: site.name, url: SITE_URL + "/", logo: { "@type": "ImageObject", url: SITE_URL + "/favicon.svg" } },
      mainEntityOfPage: { "@type": "WebPage", "@id": pageUrl }, url: pageUrl, articleSection: post.section.name,
      ...(post.tags.length ? { keywords: post.tags.join(", ") } : {}), ...(coverAbs ? { image: [coverAbs] } : {}),
    })}</script>${post.faq.length ? `\n<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: post.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    })}</script>` : ""}`;

    const banner = post.draft ? `<div class="draft-banner wrap">Draft preview: only people with this link can see it. It is not on the home page, the section pages or Google yet.</div>` : "";
    const body = `${banner}<article class="post">
  <header class="post__head wrap">
    <a class="post__section post__section--${post.section.slug}" href="/${post.section.slug}/">${esc(post.section.name)}</a>
    <h1>${esc(post.title)}</h1>
    ${post.subtitle ? `<p class="post__dek">${esc(post.subtitle)}</p>` : ""}
    <p class="meta">By <a href="/about/">${esc(site.author)}</a>. <time datetime="${post.date.toISOString().slice(0, 10)}">${formatDate(post.date)}</time>${post.updated && post.updated > post.date ? `, updated <time datetime="${post.updated.toISOString().slice(0, 10)}">${formatDate(post.updated)}</time>` : ""}, ${post.readMinutes} min read</p>
  </header>
  <div class="post__cover wrap">${cover(post, "lg")}</div>
  <div class="prose">
    ${disclosure}
    ${post.html}
  </div>
  <footer class="post__foot prose">
    ${post.tags.length ? `<p class="tags">${post.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}
    <a class="button button--ghost" href="${pinHref}" target="_blank" rel="noopener">Save this story to Pinterest</a>
    <aside class="byline-box">
      <p class="byline-box__h">Why trust these picks</p>
      <p>${esc(site.authorBio || "")} <a href="/about/">More about me</a>.</p>
    </aside>
  </footer>
</article>
${more.length ? `<section class="wrap recent" aria-labelledby="more-h"><h2 id="more-h" class="rule-h">Keep reading</h2><div class="grid">${more.map(card).join("")}</div></section>` : ""}
${newsletter}`;
    write(`posts/${post.slug}/index.html`, layout({ title: post.title, description: post.description, path: post.url, body, image: post.cover, imageAlt: post.coverAlt, type: "article", jsonld, noindex: post.draft, published: post.date, tags: post.tags }));
  });
}

function shopPage() {
  if (!shop) return;
  const section = (c, list) => `<section class="ownshop-col" id="${esc(c.handle)}" aria-labelledby="h-${esc(c.handle)}">
    <div class="ownshop-col__head"><h2 id="h-${esc(c.handle)}">${esc(c.name)}</h2>${c.blurb ? `<p>${esc(c.blurb)}</p>` : ""}
    <a class="ownshop-col__all" href="${esc(shopUrl("collections/" + c.handle, "shop-page"))}" target="_blank" rel="noopener">Shop ${esc(c.name.toLowerCase())}</a></div>
    <div class="ownshop__grid ownshop__grid--4">${list.map((p) => shopCard(p, "shop-page")).join("")}</div>
  </section>`;
  const cols = shop.collections.map((c) => [c, shop.products.filter((p) => p.collection === c.handle)]).filter(([, l]) => l.length);
  const body = `<section class="wrap shop-page">
  <header class="listing__head"><h1>The Pretty Little Rituals shop</h1>
  <p>My own little line of lip gloss, blush and gifts, named after the small moments that make a day feel good. ${esc(shop.note)}</p></header>
  ${cols.map(([c, l]) => section(c, l)).join("")}
  <p class="shop-page__foot"><a class="btn btn--line" href="${esc(shopUrl("collections/all", "shop-page"))}" target="_blank" rel="noopener">Visit the full shop</a></p>
</section>${newsletter}`;
  write("shop/index.html", layout({ title: "Shop", description: "Lip gloss, blush and gifts from Pretty Little Rituals, made for everyday rituals. Free US shipping over $50.", path: "/shop/", body }));
}

function staticPages(pages) {
  pages.forEach((pg) => {
    const body = `<article class="post"><header class="post__head wrap"><h1>${esc(pg.title)}</h1></header><div class="prose">${pg.html}</div></article>`;
    write(`${pg.slug}/index.html`, layout({ title: pg.title, description: pg.description, path: `/${pg.slug}/`, body }));
  });
  write("thanks/index.html", layout({ title: "You're on the list", path: "/thanks/", body: `<section class="wrap narrow empty"><h1>You're on the list</h1><p>Here's your free Splurge or Save Routine Planner. Print it or fill it in on your tablet.</p><p><a class="btn btn--peach" href="/freebies/splurge-or-save-routine-planner.pdf" download>Download the planner (PDF)</a></p><p>The next Sunday letter will land in your inbox. Until then, <a href="/">read the latest story</a>.</p></section>` }));
  write("404.html", layout({ title: "Page not found", path: "/404/", body: `<section class="wrap narrow empty"><h1>This page has moved or never existed</h1><p>Try the <a href="/archive/">full list of stories</a> or head back to the <a href="/">front page</a>.</p></section>` }));
}

function feeds(posts, pages) {
  const items = posts.slice(0, 30).map((p) => `<item><title>${esc(p.title)}</title><link>${SITE_URL}${p.url}</link><guid>${SITE_URL}${p.url}</guid><pubDate>${p.date.toUTCString()}</pubDate><category>${esc(p.section.name)}</category><description>${esc(p.description)}</description></item>`).join("");
  write("rss.xml", `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(site.name)}</title><link>${SITE_URL}/</link><description>${esc(site.description)}</description><language>en-us</language>${items}</channel></rss>`);
  const day = (d) => d.toISOString().slice(0, 10);
  const latest = posts.length ? day(posts[0].date) : "";
  const urls = [
    ...["/", "/archive/", ...site.sections.map((s) => `/${s.slug}/`)].map((u) => ({ u, lastmod: latest })),
    ...pages.map((p) => ({ u: `/${p.slug}/` })),
    ...((site.products || []).length ? [{ u: "/shop/", lastmod: latest }] : []),
    ...posts.map((p) => ({ u: p.url, lastmod: day(p.date), img: p.cover && fs.existsSync(path.join(ROOT, "static", p.cover)) ? SITE_URL + p.cover : "" })),
  ];
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls.map(({ u, lastmod, img }) => `<url><loc>${SITE_URL}${u}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}${img ? `<image:image><image:loc>${esc(img)}</image:loc></image:image>` : ""}</url>`).join("")}</urlset>`);
  write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: ${SITE_URL}/sitemap.xml\n`);
}

// ---------- one-file preview (for reviewing the design inside Claude) ----------
function buildPreview() {
  const css = fs.readFileSync(path.join(ROOT, "static/style.css"), "utf8");
  const imgCache = {};
  const dataUri = (src) => {
    if (imgCache[src] !== undefined) return imgCache[src];
    const f = path.join(ROOT, "static", src);
    imgCache[src] = fs.existsSync(f) ? `data:image/${src.endsWith(".png") ? "png" : "jpeg"};base64,${fs.readFileSync(f).toString("base64")}` : "";
    return imgCache[src];
  };
  const fix = (html) => html
    .replace(/src="\/(images\/[^"]+)"/g, (m, src) => `src="${src}"`)
    .replace(/href="\/([^"]*)"/g, (m, rest) => /\.(xml|svg)$/.test(rest) ? `href="#/"` : `href="#/${rest}"`)
    .replace(/<form name="newsletter"[^>]*>/g, '<form class="letter__form" data-preview-form>');
  const sample = layout({ path: "/__shell__/", body: "@@BODY@@" });
  delete PREVIEW["/__shell__/"];
  const header = sample.slice(sample.indexOf('<header class="masthead">'), sample.indexOf('<main id="main">'));
  const footer = sample.slice(sample.indexOf('<footer class="foot">'), sample.indexOf("</body>"));
  const sections = Object.entries(PREVIEW).filter(([r]) => r !== "/404/")
    .map(([route, pg]) => `<section class="pv-page" data-route="${route}" data-title="${esc(pg.title)}" hidden>${fix(pg.body)}</section>`).join("\n");
  const html = `<title>${esc(site.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,wght@0,400..900;1,400..900&family=DM+Sans:ital,wght@0,400..700;1,400..700&display=swap" rel="stylesheet">
<style>${css}
.pv-banner{font:500 .85rem/1.4 var(--sans);background:var(--ink);color:#fff;text-align:center;padding:.55rem 1rem}
</style>
<div class="pv-banner">Design preview with placeholder images until the photos are made. Every link works.</div>
${fix(header)}
<main id="main">${sections}</main>
${fix(footer)}
<script>
(function(){
  var pages=[].slice.call(document.querySelectorAll('.pv-page'));
  function show(){
    var r=(location.hash||'#/').slice(1)||'/'; if(r.charAt(r.length-1)!=='/') r+='/';
    var hit=pages.filter(function(p){return p.dataset.route===r})[0]||pages.filter(function(p){return p.dataset.route==='/'})[0];
    pages.forEach(function(p){p.hidden=p!==hit});
    document.querySelectorAll('.nav a').forEach(function(a){
      var t=a.getAttribute('href').slice(1); if(r.indexOf(t)===0&&t!=='/') a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');});
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange',show); show();
  document.addEventListener('submit',function(e){
    if(!e.target.matches('[data-preview-form]'))return; e.preventDefault();
    e.target.innerHTML='<p class="letter__done">You\\'re on the list. On the live site this saves the email in Netlify.</p>';});
})();
</script>`;
  fs.mkdirSync(path.join(ROOT, "preview"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "preview/index.html"), html);
}

// ---------- run ----------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(path.join(ROOT, "static"), OUT, { recursive: true });

// Drafts (draft: true) get a private preview page but stay off every list, the sitemap and RSS.
const allPosts = loadPosts();
const drafts = allPosts.filter((p) => p.draft);
const posts = allPosts.filter((p) => !p.draft && p.date <= new Date(Date.now() + 864e5));
const pages = loadPages();
homePage(posts);
sectionPages(posts);
archivePage(posts);
postPages(posts, drafts);
staticPages(pages);
shopPage();
feeds(posts, pages);

buildPreview();
console.log(`Built ${posts.length} post(s), ${drafts.length} draft preview(s) and ${pages.length} page(s) into dist/`);
