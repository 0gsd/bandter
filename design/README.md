# bandter design: the markup contract

Everything a server template needs to reproduce the mockups in `design/mockups/`.
All sample content in the mockups (band details, setlists, banter, fans, e-mail
addresses) is invented placeholder text.

- [1. Files](#1-files)
- [2. The idea](#2-the-idea)
- [3. Official artwork: logo and favicon](#3-official-artwork-logo-and-favicon)
- [4. Page skeleton](#4-page-skeleton)
- [5. Body classes and per-site mood](#5-body-classes-and-per-site-mood)
- [6. Palette and the per-band hue](#6-palette-and-the-per-band-hue)
- [7. Components](#7-components)
- [8. JavaScript hooks](#8-javascript-hooks)
- [9. Page by page](#9-page-by-page)
- [10. Data the mockups assume](#10-data-the-mockups-assume)
- [11. Regenerating things](#11-regenerating-things)

## 1. Files

| Path | What |
| --- | --- |
| `public/css/bandter.css` | The one stylesheet. Table of contents at the top. |
| `public/js/glitch.js` | Optional progressive enhancement (section 8). Every page works without it. |
| `public/img/bandter-logo.svg` | **Official logo. Never edit, never regenerate.** |
| `public/img/bandter-favicon.svg`, `.png` | **Official favicon, the only one. Never edit.** |
| `public/img/*.png`, `public/img/88x31/*.png` | Generated textures and badges (`tools/make_crunch.py`). |
| `tools/make_crunch.py` | Generates every other raster in `public/img/`. Pillow + numpy. |
| `tools/rasterize_logo.sh` | Logo SVG to `tools/assets/bandter-logo@4x.png` (input for the crunched logo). |
| `tools/build_mockups.py` | Wraps `design/src/*.html` in the shared skeleton, writes `design/mockups/*.html`. |
| `design/src/*.html` | One file per page: front matter + that page's unique content. |
| `design/mockups/*.html` | The built static mockups. Open these. |

## 2. The idea

Crisp + crunchy. Every piece of text is live HTML in an era-correct system font
(Verdana, Trebuchet MS, Georgia, Impact, Courier New, a little Comic Sans), so it
is sharp on any screen. Every surface underneath is a tiny PNG that went through
real JPEG compression at quality 2 to 12, sometimes a hundred generations, and is
scaled up 2x to 4x with `image-rendering: pixelated`, so the 8x8 DCT blocks are
razor sharp too. Layout is a 2005 hosted-blog template (navbar strip, banner,
dated posts, right sidebar) wearing profile-page furniture (label/value details
tables, a Top 8, a contact-button grid), and the login site is a parked-domain
redirect page.

`body` sets `image-rendering: pixelated` and it inherits, so any `<img>` you add
is blocky by default. That is intended.

## 3. Official artwork: logo and favicon

The owner supplied both. They are used as-is; the glitch happens around them.

**Logo** (`bandter-logo.svg`, 4:1). It is the masthead on every site, always as
an `<img alt="bandter">` inside the home link:

| Where | Markup | Size |
| --- | --- | --- |
| Navstrip, every page of main / admin / bestof | `a.navstrip__logo > img` | 128x32 |
| Site banner, main-site pages that are not a band's | `p.banner__logo > a > img` | 440x110 |
| Best-of banner | `p.banner__logo > a > img` | 300x75 |
| Login gateway | `p.gateway__brand > a > img` | 320x80 |

Sub-sites put their own label next to it: `<span class="navstrip__site">admin</span>`
/ `best of` in the navstrip, `<span class="gateway__site">login</span>` on the
gateway. CSS adds a cyan and a magenta `drop-shadow` to the logo (a print out of
register) and, on banners, lays two thin slices of `logo-crunch.png` (a
JPEG-crunched copy made from the SVG by `tools/`) across it. The SVG itself is
never altered. Its colours are in the palette as `--logo-*` and drive the main
site's chrome.

**Favicon.** In every `<head>`:

```html
<link rel="icon" type="image/svg+xml" href="/img/bandter-favicon.svg">
<link rel="alternate icon" type="image/png" href="/img/bandter-favicon.png">
```

There is no other favicon in the repo. The favicon "b" is reused decoratively
through generated derivatives only: `b-crunch.png` (root of the tree, footer mark)
and the chip on the six `88x31/` badges.

## 4. Page skeleton

Used by main, admin and bestof. (Login is different: section 9.) In the mockups,
`href`s point at sibling mockup files and asset paths are `../../public/...`; the
real targets are noted in comments here.

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>…</title>
<link rel="stylesheet" href="/css/bandter.css">
<link rel="icon" type="image/svg+xml" href="/img/bandter-favicon.svg">
<link rel="alternate icon" type="image/png" href="/img/bandter-favicon.png">
</head>
<body class="site-main page-band">
<a class="skip-link" href="#content">Skip to content</a>

<div class="navstrip">…</div>

<div class="wrap" style="--band-hue: 33">   <!-- style only on band pages -->
  <header class="banner banner--band">…</header>
  <nav class="strip …">…</nav>
  <div class="cols">                         <!-- or class="cols cols--full" with no aside -->
    <main id="content" class="col-main">…</main>
    <aside class="col-side">…</aside>
  </div>
  <footer class="footer">…</footer>
</div>

<script src="/js/glitch.js" defer></script>
</body>
</html>
```

### Navstrip

Identical on every page; only the right-hand list changes with sign-in state.

```html
<div class="navstrip">
  <a class="navstrip__logo" href="https://bandter.org/"><img src="/img/bandter-logo.svg" alt="bandter" width="128" height="32"></a>
  <span class="navstrip__site">admin</span>        <!-- sub-sites only: "admin" / "best of" -->
  <ul class="navstrip__links">
    <li><a href="https://bandter.org/bands">all bands</a></li>
    <li><a href="https://bestof.bandter.org/">best of</a></li>
    <li><a href="https://bandter.org/next" title="A random band">next blog &raquo;</a></li>
  </ul>
  <ul class="navstrip__user">
    <!-- signed out -->
    <li><a href="https://login.bandter.org/?return_to=…">sign in</a></li>
    <!-- signed in -->
    <li>hi, <a href="/fan/42">dana_from_row_3</a></li>
    <li><a href="/me">your stuff</a></li>
    <li><a href="https://admin.bandter.org/">admin</a></li>   <!-- site admins only -->
    <li><form class="inline-form" method="post" action="/logout"><button class="linkbtn" type="submit">sign out</button></form></li>
  </ul>
</div>
```

`next blog »` is the old hosted-blog navbar joke: it wants a route that redirects
to a random approved band. Drop the `<li>` if you do not want the route.

### Banner

One of three. The title element can be `<h1>` or `<p>`: use `<h1>` where the
banner text is the page's main heading (a band's index page), `<p>` elsewhere
(the page then has its own `h1.pagehead` or `h1.entry__title`).

```html
<!-- site pages -->
<header class="banner banner--site">
  <p class="banner__logo"><a href="/"><img src="/img/bandter-logo.svg" alt="bandter" width="440" height="110"></a></p>
  <p class="banner__tagline">A tree of blogs. Bands write down <b>what they played</b> and <b>what they said</b>, one show at a time. You clap. The amp goes to 11.</p>
</header>

<!-- band pages (index, entry, editor, drafts, history, settings) -->
<header class="banner banner--band">
  <p class="banner__kicker"><a href="/kgw/">bandter.org/kgw/</a></p>
  <p class="banner__title"><a href="/kgw/" data-text="Kleenex Girl Wonder">Kleenex Girl Wonder</a></p>
  <p class="banner__tagline">Setlists &amp; stage banter, written down before we forget.</p>
</header>

<!-- bestof -->
<header class="banner banner--bestof">
  <p class="banner__logo"><a href="https://bandter.org/"><img src="/img/bandter-logo.svg" alt="bandter" width="300" height="75"></a></p>
  <p class="banner__title"><a href="/" data-text="Best Of">Best Of</a></p>
  <p class="banner__tagline">The top 1% most-clapped entries of all time. Certified loud.</p>
</header>
```

`data-text` on a `.banner__title a` **must repeat the link text** (HTML-escaped):
CSS draws the two displaced glitch slices from it. Without it the title just has
no slices. The band tagline is fixed copy in the mockups; there is no per-band
tagline field.

#### Fan banners and uploaded banners

Not in the mockups; added with banner uploads. Three more classes go on the
same `<header class="banner …">`:

| Class | Meaning |
| --- | --- |
| `banner--fan` | A fan's profile banner. A sibling of `banner--band`: the same default art, mirrored, a little lower (160px), with a smaller name. Takes `--band-hue` from the wrap like a band's. Same kicker / title / tagline markup. |
| `banner--custom` | The banner shows an uploaded picture instead of the default art. Needs `style="--banner-image: url('…')"` on the header. The picture covers the banner (cropped, never stretched), is not hue-rotated, and gets a deeper dark foot so the text stays readable over anything. The banner is taller (240px, 176px on phones) so more of the picture shows. The drips under it turn dark grey. |
| `banner--glitched` | With `banner--custom`: the picture is the pre-crunched version, so it is drawn `pixelated`. Without this class an uploaded picture is smoothed like a photograph. |

```html
<header class="banner banner--band banner--custom banner--glitched" style="--banner-image: url('/uploads/…/banner.webp')">
  …kicker, title, tagline as above…
</header>

<header class="banner banner--fan">          <!-- add banner--custom [banner--glitched] + the style the same way -->
  <p class="banner__kicker"><a href="/fan/dana_from_row_3">bandter.org/fan/dana_from_row_3</a></p>
  <p class="banner__title"><a href="/fan/dana_from_row_3" data-text="dana_from_row_3">dana_from_row_3</a></p>
  <p class="banner__tagline">superfan</p>
</header>
```

- Give `--banner-image` an address that starts with `/` or `https:`. A relative
  one is resolved against the stylesheet, not the page.
- The pictures come from `makeBanner()` in `src/lib/banner-image.js`. It stores
  them at `BANNER`: **1440x480, ratio 3:1**; ask people for a 3:1 picture. The
  banner itself runs from about 5:1 (desktop) to under 2:1 (a phone with a
  wrapped name), so a desktop trims the top and bottom of the picture and a
  phone trims the sides: anything important belongs in the middle.
- `makeBanner()` also returns `glitchedSmall`, the glitched picture at 240x80.
  Browsers only honour `pixelated` when a picture is enlarged, so the 1440px
  glitched file goes soft on a 1x desktop screen (it is shrunk to 998px) while
  the small one is sharp on every screen. Same classes for both.

The square setlist picture (`src/lib/setlist-square.js`) is a small copy of a
band page drawn with the same textures. Its text cannot use the system fonts
this stylesheet names (the server has none), so it carries stand-ins from npm:
Anton for Impact, Courier Prime for Courier New, Gelasio for Georgia.

### Strip: tabs or crumbs

Directly under the banner. Site pages get tabs, band pages get a breadcrumb path
(the tree, literally). Mark the current item with `aria-current="page"`.

```html
<!-- site pages -->
<nav class="strip tabs" aria-label="Site">
  <ul>
    <li><a href="/" aria-current="page">Home</a></li>
    <li><a href="/bands">All bands</a></li>
    <li><a href="https://bestof.bandter.org/">Best of</a></li>
    <li><a href="/me">Your stuff</a></li>                         <!-- signed in only -->
    <li class="tabs__cta"><a href="/register">Register your band</a></li>
  </ul>
</nav>

<!-- band pages: add strip--band so the drips take the band's hue -->
<nav class="strip strip--band crumbs" aria-label="You are here">
  <ul>
    <li><a href="/">bandter.org/</a></li>
    <li><a href="/kgw/">kgw/</a></li>
    <li><span aria-current="page">2026-11-21</span></li>
  </ul>
</nav>
```

On the band index the path is two items and `kgw/` is the
`<span aria-current="page">`.

The datamosh drips under the banner are drawn by `.strip::before`, behind the
tab and crumb labels, and hang `--drip` (12px, 9px on phones) below the strip.
That is deliberately less than the top padding of `.col-main` / `.col-side`
(22px, 16px on phones) so the first heading always clears them; keep that
relationship if you change either number.

### Footer

Identical everywhere (login has its own short version). The "related searches"
link farm is real navigation with silly labels.

```html
<footer class="footer">
  <p class="linkfarm"><b>Related searches:</b>
    <a href="/bands">Free Setlists</a>
    <a href="https://bestof.bandter.org/">Top Rated Banter</a>
    <a href="/register">Register Band Online</a>
    <a href="/next">Random Blog</a>
    <a href="https://login.bandter.org/">Sign In Free</a>
  </p>
  <p class="badges">
    <img src="/img/88x31/bandter-now.png" width="88" height="31" alt="bandter now!">
    <img src="/img/88x31/clap-enabled.png" width="88" height="31" alt="Clap enabled">
    <img src="/img/88x31/best-viewed-at-11.png" width="88" height="31" alt="Best viewed at eleven">
    <img src="/img/88x31/valid-banter.png" width="88" height="31" alt="Valid banter 1.0">
    <img src="/img/88x31/made-with-setlists.png" width="88" height="31" alt="Made with setlists">
    <img src="/img/88x31/tree-of-blogs.png" width="88" height="31" alt="Tree of blogs">
  </p>
  <p class="footer__legal">bandter.org &mdash; a tree of blogs. Not affiliated with any social network you are thinking of. Entries belong to the bands who wrote them.</p>
</footer>
```

## 5. Body classes and per-site mood

`<body class="site-X page-Y">`. `site-X` picks the mood; `page-Y` is a free hook
(the stylesheet does not currently target any `page-*`).

| Class | Host | Mood |
| --- | --- | --- |
| `site-main` | bandter.org | Purple crunch backdrop, cream paper, the full show. |
| `site-login` | login.bandter.org | Washed-out grey backdrop, Arial and Times, one centred box. A redirect page for a domain that might be for sale. |
| `site-admin` | admin.bandter.org | Greyscale backdrop, Tahoma, bevelled grey controls, navy title bar. No fun allowed. |
| `site-bestof` | bestof.bandter.org | Gold and red, starburst banner, ticker, giant rank numerals. |

The backdrop is one tile (`crunch-bg.png`) on `body::before`; each site only
changes `--backdrop-filter`.

## 6. Palette and the per-band hue

Custom properties on `:root` (section 1 of the stylesheet):

| Variable | Value | Use |
| --- | --- | --- |
| `--logo-purple` | `#6363ad` | from the logo: tabs, buttons on login |
| `--logo-deep` | `#362d67` | from the logo: dark chrome |
| `--logo-night` | `#241d4a` | a shade below, for strip and footer |
| `--logo-blue` | `#609dc9` | from the logo: progress bar |
| `--logo-cream` | `#fbf6ef` | from the logo: this is `--paper` |
| `--ink`, `--ink-soft` | `#1b1424`, `#5b5068` | body text, secondary text |
| `--paper`, `--paper-dim`, `--rule` | cream, `#efe8da`, `#b7ad95` | content background, panels, dotted rules |
| `--void` | `#0b0618` | behind everything |
| `--orange` | `#ff6600` | primary buttons, register tab |
| `--hot`, `--cyan` | `#ff00be`, `#00dcff` | the two "misregistered" fringes on everything |
| `--acid` | `#c6ff00` | hover highlight, clap counts, kickers |
| `--gold` | `#ffcc00` | bestof, pending status |
| `--link`, `--link-visited` | `#0033cc`, `#6a1b9a` | links |
| `--ok`, `--warn`, `--err` | green, amber, red | notices and statuses |
| `--band-hue` | `244` | the per-band accent, see below |

### `--band-hue` (band pages) and `--hue` (avatars)

Profile-page variety without letting anyone upload CSS. Put a hue (0 to 359) on
the band page's wrapper:

```html
<div class="wrap" style="--band-hue: 33">
```

It recolours the banner photo, the drips, box heads, the details table, entry
titles, date chips, table heads, blockquotes and comment rows. (The stylesheet
derives `--band`, `--band-mid`, `--band-dark`, `--band-head`, `--band-label` and
`--band-value` from it; text only ever sits on the dark or the pale ones, so any
hue stays readable.) The same works on any single
element that should take a band's colour in a mixed list, as on the home page:
`<article class="entry" style="--band-hue: 288">`, `<li style="--band-hue: 288">`
in the tree.

Derive it from the slug so it never needs storing. The mockups use:

```js
const hue = [...slug].reduce((h, c) => (h * 17 + c.charCodeAt(0)) % 360, 0);   // "kgw" -> 33
```

Avatars take `--hue` instead (so a fan avatar inside a band page is not forced to
the band's colour): `<span class="avatar" style="--hue: 33" aria-hidden="true">K</span>`.
The hue picks both the tint and which crop of `gigs.png` shows; the content is the
first letter of the name. For fans, any stable number works (the mockups use
arbitrary values; fan id times 47 mod 360 would do).

## 7. Components

Class names are flat BEM-ish: `block`, `block__part`, `block--variant`.

### Page headings

```html
<h1 class="pagehead">All bands <small>&mdash; every approved branch of the tree</small></h1>
<h2 class="subhead">The tree of blogs</h2>          <!-- dark crunchy bar -->
<h2 class="sectionhead">Banter</h2>                 <!-- loud Impact heading inside an entry -->
<p class="lede">Intro paragraph in Georgia.</p>
```

### Box (sidebar module) and details table

```html
<section class="box">
  <h2 class="box__head">Kleenex Girl Wonder&rsquo;s Details</h2>
  <div class="box__body">
    <p style="text-align:center"><span class="avatar" style="--hue: 33" aria-hidden="true">K</span></p>
    <table class="details">
      <tr><th scope="row">Band</th><td>Kleenex Girl Wonder</td></tr>
      <tr><th scope="row">Formed</th><td>1994</td></tr>
      <tr><th scope="row">Locality</th><td>New York, NY</td></tr>
      <tr><th scope="row">Members</th><td>4<br><span class="small">Name, Name, Name, Name</span></td></tr>
      <tr><th scope="row">Bandcamp</th><td><a href="…" rel="noopener">example.bandcamp.com</a></td></tr>
      <tr><th scope="row">Website</th><td><a href="…" rel="noopener">example.com</a></td></tr>
    </table>
  </div>
</section>
```

Leave out any row whose value is empty. Variants: `box--admin` (dashed, yellow:
band-admin-only links) and `box--cta` (double magenta border, centred).
`table.details` also works on its own (fan profile, admin request cards).

Other sidebar bits:

```html
<p class="extended">Kleenex Girl Wonder is in your extended network</p>

<ul class="contact-grid">                 <!-- 2-column grid of button-links -->
  <li><a href="/kgw/new">New entry</a></li>
  <li><a href="/kgw/drafts">Drafts (2)</a></li>
  <li><a href="/kgw/settings">Band settings</a></li>
</ul>

<ul class="archive">                      <!-- label left, count right -->
  <li><a href="/kgw/" aria-current="true">All shows</a> <span>14</span></li>
  <li><a href="/kgw/2026">2026</a> <span>7</span></li>
</ul>

<!-- hit-counter digits; pad with zeros; keep a readable copy for screen readers -->
<span class="odometer" aria-hidden="true"><i>0</i><i>1</i><i>9</i><i>0</i><i>2</i></span><span class="visually-hidden">1,902</span>
```

### Entry (in a list)

```html
<h2 class="datehead"><time datetime="2026-11-21">Saturday, November 21, 2026</time></h2>
<article class="entry">
  <time class="datechip" datetime="2026-11-21" aria-hidden="true"><span class="datechip__mon">Nov</span><span class="datechip__day">21</span><span class="datechip__year">2026</span></time>
  <p class="entry__band"><a href="/kgw/">Kleenex Girl Wonder</a></p>     <!-- cross-band lists only -->
  <h3 class="entry__title"><a href="/kgw/2026-11-21-…">We played the bridge twice and nobody stopped us</a></h3>
  <p class="entry__where"><span class="venue">The Sump Room</span> <span class="city">Brooklyn, NY</span></p>
  <div class="entry__excerpt"><p>…</p></div>
  <p class="entry__foot">posted at 2:14 AM <span class="entry__stats"><a class="stat stat--claps" href="…#claps"><b>247</b> claps</a> <a class="stat stat--comments" href="…#comments"><b>12</b> comments</a></span></p>
</article>
```

- The date shown is always the **show date**. `datehead` is the real, readable
  date; `datechip` is a decorative ticket stub (`aria-hidden`), three spans.
- Heading levels shift with context (`h2`/`h3` on a band page, `h3`/`h4` under a
  `subhead` on the home page); only the classes matter.
- `.venue` and `.city` are both optional; CSS adds the "@" and the dash.
- `<span class="blinkie">new!</span>` is an optional blinking badge (the home page
  puts it on the newest entry).

### Entry (full page), setlist, banter

```html
<article class="entry entry--full">
  <h2 class="datehead"><time datetime="2026-11-21">Saturday, November 21, 2026</time></h2>
  <h1 class="entry__title">We played the bridge twice and nobody stopped us</h1>
  <p class="entry__where"><span class="venue">The Sump Room</span> <span class="city">Brooklyn, NY</span></p>
  <p class="entry__edited">Edited Nov 23, 2026 &mdash; <a href="…/history">view history (3 versions)</a></p>   <!-- only if edited -->

  <section class="setlist-sheet" aria-labelledby="setlist-h">
    <h2 id="setlist-h">Setlist</h2>
    <ol class="setlist">
      <li>Opening Remarks</li>
      <li>Tall Glass of Nothing</li>
      <li class="setlist__break">encore</li>      <!-- optional, see below -->
      <li>The Bridge (Again)</li>
    </ol>
  </section>

  <h2 class="sectionhead" id="banter-h">Banter</h2>
  <div class="banter">
    …rendered Markdown: p, blockquote, strong, em, a, ul, ol, h2–h4, code, pre, hr, img…
  </div>

  <p class="entry__foot">posted by <a href="/kgw/">Kleenex Girl Wonder</a> at <a href="…" rel="bookmark"><time datetime="2026-11-22T02:14">2:14 AM, Nov 22, 2026</time></a> <span class="entry__stats">…</span></p>
</article>
```

- The setlist numbers itself with a CSS counter, so `<ol class="setlist">` needs
  no `start`/`value` attributes. `li.setlist__break` is not counted.
- `setlist__break` is an **optional extra**: the editor hint says a line of just
  `---` makes an encore break. If you would rather not, drop the hint and never
  emit the class; a plain list of songs is the baseline.
- `.banter` styles whatever your Markdown renderer emits. Headings inside banter
  should start at `h3` (the mini preview maps `#` to `h2`, `##` to `h3`, etc.).

### Clap-o-meter

```html
<section class="clapometer" id="claps" aria-labelledby="claps-h">
  <h2 class="clapometer__head" id="claps-h">Clap-o-meter <small>goes to 11</small></h2>
  <div class="clapometer__readout">
    <span class="odometer" aria-hidden="true"><i>0</i><i>2</i><i>4</i><i>7</i></span>
    <p class="clapometer__total"><strong>247</strong> claps from <strong>31</strong> clappers</p>
  </div>
  <form class="clapometer__form" method="post" action="/kgw/2026-11-21-…/clap" data-clapometer>
    <fieldset>
      <legend>How hard are you clapping? <span>1 is polite. 11 is 11.</span></legend>
      <div class="clapometer__scale" style="--avg: 8.0">
        <label class="clap"><input type="radio" name="claps" value="1" required><span>1</span></label>
        <label class="clap"><input type="radio" name="claps" value="2"><span>2</span></label>
        …
        <label class="clap"><input type="radio" name="claps" value="9" checked><span>9</span></label>
        <label class="clap"><input type="radio" name="claps" value="10"><span>10</span></label>
        <label class="clap"><input type="radio" name="claps" value="11"><span>11</span></label>
      </div>
      <p class="clapometer__actions">
        <button class="btn btn--primary" type="submit">Clap</button>
        <span class="clapometer__you">You gave this <output data-clap-output>9</output> claps. Change your mind any time.</span>
      </p>
    </fieldset>
  </form>
</section>
```

- Exactly 11 `label.clap` children, in order 1 to 11, each `input` then `span`.
  The bar heights and colours come from `:nth-child`, the "light up everything
  up to my choice" effect from `:has()`. Without `:has()` only the chosen bar
  lights; it is still a normal radio group.
- `checked` on the fan's existing rating, if any. Before a first clap, replace
  the `clapometer__you` text with something like "Pick a number."
- `style="--avg: 8.0"` on the scale is optional: it draws a small "avg" marker
  (total claps / clappers). Omit the attribute when nobody has clapped.
- **Signed out:** same markup, but the `<form>` becomes
  `<div class="clapometer__form">`, the fieldset is `<fieldset disabled>`, and the
  actions row sits after the fieldset with
  `<a class="btn btn--primary" href="…login…">Sign in to clap</a>` instead of the
  button. (See `post.html`, second meter.)

### Comments

```html
<section class="comments" id="comments" aria-labelledby="comments-h">
  <h2 class="sectionhead" id="comments-h">12 comments</h2>
  <ol class="comments__list">
    <li class="comment" id="comment-311">
      <div class="comment__who"><span class="avatar avatar--sm" style="--hue: 77" aria-hidden="true">D</span><a href="/fan/42">dana_from_row_3</a></div>
      <div class="comment__body">
        <div class="comment__meta"><time datetime="2026-11-22T09:41">Nov 22, 2026 9:41 AM</time>
          <form method="post" action="/comments/311/delete"><button class="linkbtn linkbtn--danger" type="submit">delete</button></form>   <!-- only if allowed -->
        </div>
        <p class="comment__text">Escaped plain text. Line breaks are kept by CSS.</p>
      </div>
    </li>
  </ol>

  <!-- signed in -->
  <form class="comment-form" method="post" action="/kgw/2026-11-21-…/comments">
    <p><label for="comment-text"><strong>Leave a comment</strong> as <a href="/fan/42">dana_from_row_3</a></label></p>
    <p><textarea id="comment-text" name="text" rows="4" maxlength="2000" required></textarea></p>
    <p><button class="btn btn--primary" type="submit">Post comment</button></p>
  </form>
  <!-- signed out -->
  <div class="comment-form">
    <p><a class="btn" href="…login…">Sign in to comment</a> <span class="small muted">Superfans only.</span></p>
  </div>
</section>
```

"Delete" reads as a link but is a POST: a `<button class="linkbtn">` in its own
tiny form. `.comment__text` is `white-space: pre-line`, so emit the escaped text
as-is, no `<br>`s.

### Forms

```html
<form class="form" method="post" action="…">
  <div class="field field--required">
    <label class="field__label" for="name">Band name</label>
    <input type="text" id="name" name="name" required>
    <p class="field__error">Shown only on a validation error.</p>
    <p class="field__hint">Optional help text.</p>
  </div>
  <p class="form__actions">
    <button class="btn btn--primary" type="submit">Save</button>
    <a href="…">Cancel</a>
  </p>
</form>
```

- `.field` is label-left / control-right on wide screens and stacks on phones.
  Children in this order: label, control, optional `field__error`, optional
  `field__hint`. `field--required` adds the red star. `field--stack` forces the
  stacked layout (the editor uses it).
- `form--wide` removes the 720px cap. `form__legend` is the "* required" line.
- The slug control:

  ```html
  <div class="slugfield">
    <span class="slugfield__pre">bandter.org/</span>
    <input type="text" id="slug" name="slug" required pattern="[a-z0-9][a-z0-9-]*" data-slug-input>
    <span class="slugfield__post">/</span>
  </div>
  ```
  Add `readonly` to the input on band settings.

### Buttons

`<button>` or `<a>` with `.btn`, plus `btn--primary` (orange), `btn--danger`
(red), `btn--ok` (green), `btn--small`, `btn--big`, `btn--google` (the login
button: plain text, no third-party logo). On `site-admin` they all render as
grey bevelled system buttons with coloured text.

### Markdown editor

```html
<form class="form form--wide editor" method="post" action="/kgw/new" data-md-editor>
  <div class="editor__row">            <!-- date / venue / city side by side -->
    <div class="field field--stack field--required">…<input type="date" name="show_date" required>…</div>
    <div class="field field--stack">…venue…</div>
    <div class="field field--stack">…city…</div>
  </div>
  <div class="field field--stack field--required">…title…</div>
  <div class="field field--stack">…<textarea class="mono" name="setlist">…</textarea>…</div>

  <label class="editor__label" for="banter">Banter <span class="muted small">(Markdown…)</span></label>
  <div class="editor__panes">
    <div class="editor__pane">
      <div class="toolbar" role="toolbar" aria-label="Formatting" aria-controls="banter">
        <button type="button" data-md="bold" title="Bold"><b>B</b></button>
        <button type="button" data-md="italic" title="Italic"><i>I</i></button>
        <button type="button" data-md="link" title="Link"><u>link</u></button>
        <span class="toolbar__sep" aria-hidden="true"></span>
        <button type="button" data-md="quote" title="Quote">&ldquo;&rdquo;</button>
        <button type="button" data-md="ul" title="Bulleted list">&bull; list</button>
        <button type="button" data-md="ol" title="Numbered list">1. list</button>
        <button type="button" data-md="heading" title="Heading">H</button>
        <span class="toolbar__help">Markdown: <code>**bold**</code> …</span>
      </div>
      <textarea class="mono" id="banter" name="banter" rows="16" data-md-input>…</textarea>
    </div>
    <div class="editor__pane">
      <p class="preview__label">Live preview</p>
      <div class="preview banter" data-md-preview aria-live="polite">
        <p class="preview__empty">The preview needs JavaScript. Without it, <em>Save draft</em> and open the draft…</p>
      </div>
    </div>
  </div>

  <p class="form__actions">
    <!-- new entry or draft -->
    <button class="btn" type="submit" name="action" value="draft">Save draft</button>
    <button class="btn btn--primary" type="submit" name="action" value="publish">Publish</button>
    <!-- already published: only this one -->
    <button class="btn btn--primary" type="submit" name="action" value="update">Update</button>
  </p>
</form>
```

The show date input has no default value on purpose (always chosen by hand).
One submit name (`action`) with three values is a suggestion, not a requirement.

### Tables, statuses, diff

```html
<div class="tablewrap">                   <!-- scrolls sideways on phones -->
  <table class="datatable">
    <thead><tr><th scope="col">Band</th><th scope="col" class="num">Entries</th></tr></thead>
    <tbody><tr><td>…</td><td class="num">14</td></tr></tbody>
  </table>
</div>

<span class="status status--approved">approved</span>
<!-- also: status--pending, status--suspended, status--rejected, status--draft -->

<form class="compare" method="get" action="…/history">
  <label for="from">Compare version</label> <select id="from" name="from">…</select>
  <label for="to">with</label> <select id="to" name="to">…</select>
  <button class="btn btn--small" type="submit">Compare</button>
</form>

<div class="diff" role="group" aria-label="Setlist">
  <h3 class="diff__field">Setlist</h3>
  <span class="diff__line">Dial Tone Lullaby</span>                         <!-- unchanged -->
  <ins class="diff__line">Everyone I Know Is in the Opening Band</ins>      <!-- added -->
  <del class="diff__line">The Bridge</del>                                  <!-- removed -->
  <span class="diff__skip">&hellip; 9 unchanged lines &hellip;</span>       <!-- optional -->
</div>
```

Cell helpers: `.num` (right-aligned mono), `.nowrap`. One `.diff` block per
changed field (title, venue, city, setlist, banter); each line is one element,
and CSS adds the `+` / `−` gutter. Diff the raw source text (Markdown, not HTML).

### Tree of blogs, Top 8

```html
<ul class="tree">
  <li class="tree__root"><a href="/">bandter.org/</a>
    <ul>
      <li style="--band-hue: 33"><a class="tree__band" href="/kgw/">kgw/</a> <span class="tree__name">Kleenex Girl Wonder</span> <span class="tree__meta">New York, NY &middot; 14 entries</span>
        <ul>
          <li class="tree__leaf"><time datetime="2026-11-21">2026-11-21</time> <a href="…">We played the bridge twice…</a> <span class="tree__claps">247 claps</span></li>
          <li class="tree__leaf tree__more"><a href="/kgw/">12 more&hellip;</a></li>
        </ul>
      </li>
      <li style="--band-hue: 332"><a class="tree__band" href="/wetcement/">wetcement/</a> <span class="tree__name">Wet Cement Summer</span> …</li>
      <li class="tree__more"><a href="/bands">3 more branches &mdash; see all bands&hellip;</a></li>
    </ul>
  </li>
</ul>

<ol class="top8">
  <li><a href="/kgw/"><span class="avatar" style="--hue: 33" aria-hidden="true">K</span>Kleenex Girl Wonder</a></li>
  … eight of these …
</ol>
```

The tree is plain nested lists; the connector lines are CSS. Any depth works.
The home page shows the most recently active bands expanded with their two
newest entries, a few more collapsed, then a link to `/bands`.

`<figure class="figure"><img …><figcaption>…</figcaption></figure>` is the
floated, tilted photo frame (the tree picture on the home page).

### Notices, pager, small things

```html
<p class="notice">Neutral / warning.</p>
<p class="notice notice--ok">Saved.</p>
<p class="notice notice--err">That address is taken.</p>
<div class="notice notice--pending"><p>…multi-paragraph is fine in a div…</p></div>

<nav class="pager" aria-label="Pages">
  <span class="pager__off">&laquo; Newer shows</span>          <!-- or <a rel="prev"> -->
  <ol class="pager__pages">
    <li><span aria-current="page">1</span></li>
    <li><a href="?page=2">2</a></li>
  </ol>
  <a href="?page=2" rel="next">Older shows &raquo;</a>
</nav>

<p class="empty">No drafts.</p>                       <!-- empty-state panel -->
<ul class="plainlist"><li>…</li></ul>                 <!-- unstyled list with dotted rules -->
<span class="count">2</span>                          <!-- red counter badge (admin) -->
<span class="blinkie">new!</span>
<div class="marquee"><span>scrolling text</span></div>
```

Utilities: `.small`, `.muted`, `.right`, `.visually-hidden`, `.linkbtn`,
`.inline-form`.

`.mock-note` is **mockup-only**: it labels alternative states that the mockups
show one after another on a single page. Never render it.

## 8. JavaScript hooks

`public/js/glitch.js`, loaded with `defer`. No dependencies, everything keyed
off `data-*` attributes, nothing breaks if it is missing.

| Attribute | On | Effect |
| --- | --- | --- |
| `data-md-editor` | the editor `<form>` | Enables toolbar and preview inside it. |
| `data-md-input` | the banter `<textarea>` | Source for the preview, target of the toolbar. |
| `data-md="bold\|italic\|link\|quote\|ul\|ol\|heading"` | toolbar `<button type="button">` | Wraps / prefixes the selection. |
| `data-md-preview` | the preview `<div>` | Replaced with rendered HTML as you type. |
| `data-md-preview-url="…"` | optional, on the form | If set, the preview POSTs the raw Markdown (`text/plain`) there and inserts the returned HTML fragment, so preview and saved entry use the same renderer. If unset or the request fails, a small built-in Markdown subset renders it locally. |
| `data-slug-source` | band name `<input>` | Suggests a slug while the slug field is untouched. |
| `data-slug-input` | slug `<input>` | Receives the suggestion. Ignored when `readonly` or pre-filled. |
| `data-clapometer` | the clap `<form>` | Keeps `data-clap-output` in sync with the chosen radio. |
| `data-clap-output` | `<output>` | See above. |
| `data-glitch` | any element | Gets an occasional extra twitch (`.is-glitching`). Not under `prefers-reduced-motion`. |

The built-in preview escapes all HTML first and only allows `http(s)` links, but
it is only a preview: the server's renderer and sanitiser decide what is saved.

All CSS animation is step-timed and stops under `prefers-reduced-motion`
(titles keep their static misaligned slices, the ticker becomes normal text).
No sound anywhere.

## 9. Page by page

| Mockup | Site | Notes |
| --- | --- | --- |
| `home.html` | main | Site banner, tabs. Lede + tree figure, the tree, "Fresh from the stage" (recent entries across bands, each with `entry__band` and its own `--band-hue`). Sidebar: sign-in nudge, Top 8, register CTA, best-of top 3, total-claps odometer. |
| `bands.html` | main | `cols--full`. One `datatable`: name, address, locality, formed, entry count. |
| `band.html` | main | Band banner + crumbs. Entry list newest show date first, pager. Sidebar: extended-network line, `box--admin` (band admins only), details, total claps, archive by year, links. |
| `post.html` | main | Full entry, both clap-o-meter states, comments with both form states. Sidebar: details, neighbouring shows, archive. |
| `editor.html` | main | `cols--full`. New and edit share the form; only the action row differs (both shown). |
| `drafts.html` | main | `cols--full`. Table of drafts + empty state. |
| `history.html` | main | `cols--full`. Version table, compare form, one `.diff` per changed field. |
| `register.html` | main | Form with an example validation error, then the "pending approval" notice state. |
| `band-settings.html` | main | Same fields, slug `readonly`. |
| `fan.html` | main | Deliberately plain: `details` table, claps table, comments list. |
| `me.html` | main | Fan-name form, your bands, your registrations (with status and admin note), empty state. |
| `bestof.html` | bestof | Navstrip label "best of", `banner--bestof`, ticker, `table.chart`. |
| `login.html` | login | No navstrip, no `.wrap`. Three states. |
| `admin.html` | admin | Navstrip label "admin", no banner, `div.titlebar`, anchor tabs, request cards, bands table, comments table. |
| `error.html` | main | Three states: 404, band pending approval, generic error. |

### login.bandter.org

```html
<body class="site-login page-login">
<main id="content" class="gateway">
  <p class="gateway__brand"><a href="https://bandter.org/"><img src="/img/bandter-logo.svg" alt="bandter" width="320" height="80"></a><span class="gateway__site">login</span></p>
  <p class="gateway__slogan">The #1 Source for Signing In to bandter on the Web!</p>

  <div class="gateway__box">
    <h1>You are being redirected&hellip;</h1>
    <p>To clap or comment, bandter needs to know which superfan you are.<br>You will go back to:</p>
    <p><span class="gateway__dest">bandter.org/kgw/2026-11-21-…</span></p>
    <form method="post" action="/auth/google">
      <input type="hidden" name="return_to" value="https://bandter.org/kgw/2026-11-21-…">
      <button class="btn btn--google" type="submit">Sign in with Google</button>
    </form>
    <div class="progress" aria-hidden="true"><span></span></div>
    <p class="gateway__small">…</p>
  </div>

  <p class="linkfarm">…</p>
  <p class="gateway__legal">login.bandter.org is the real sign-in page for bandter.org, even though it looks like this.…</p>
</main>
```

The other two boxes in the mockup are the post-sign-in bounce ("Welcome back…
You are now being redirected to…", which pairs well with a
`<meta http-equiv="refresh">` or a plain 302 if you skip the page) and the
failure state. The button can equally be a plain link to your OAuth start URL.
The progress bar is decoration and never completes. Since the page is dressed as
a sketchy redirect on purpose, the legal line saying it is the real one should
stay.

### admin.bandter.org

```html
<div class="wrap">
  <div class="titlebar">
    <h1>bandter :: administration</h1>
    <p>signed in as owner@example.com &middot; 10 bands &middot; 2 pending &middot; 61 fans</p>
  </div>
  <nav class="strip tabs" aria-label="Admin sections"><ul>
    <li><a href="#pending" aria-current="page">Pending registrations <span class="count">2</span></a></li>
    <li><a href="#bands">Bands</a></li>
    <li><a href="#comments">Recent comments</a></li>
    <li><a href="https://bandter.org/">&laquo; bandter.org</a></li>
  </ul></nav>
  <div class="cols cols--full"><main id="content" class="col-main">

    <article class="reqcard" id="request-58">
      <h3 class="reqcard__head"><span>Band name &rarr; <code>bandter.org/slug/</code></span> <span class="status status--pending">pending</span></h3>
      <div class="reqcard__body">
        <table class="details">…every submitted field + requester e-mail + submitted time…</table>
        <form class="reqcard__decide" method="post" action="/requests/58">
          <label for="note-58">Note to the requester <span class="small muted">(optional…)</span></label>
          <textarea id="note-58" name="note" rows="3"></textarea>
          <button class="btn btn--ok" type="submit" name="decision" value="approve">Approve</button>
          <button class="btn btn--danger" type="submit" name="decision" value="reject">Reject</button>
        </form>
      </div>
    </article>
    …
```

The suspend toggle is a one-button form per row
(`name="status" value="suspended"` or `"approved"`); comment delete likewise.
The tabs here are in-page anchors; if you split admin into several pages, move
`aria-current="page"` accordingly.

### bestof.bandter.org

```html
<div class="ticker marquee" aria-hidden="true"><span>&#9733; NOW AT No. 1: … &#9733;</span></div>   <!-- between banner and strip; optional -->

<div class="tablewrap">
  <table class="chart">
    <thead><tr><th scope="col">Rank</th><th scope="col">Claps</th><th scope="col">Entry</th><th scope="col" class="chart__date">Show date</th></tr></thead>
    <tbody>
      <tr>
        <td class="chart__rank">1</td>
        <td class="chart__claps">301<small>claps</small></td>
        <td class="chart__title"><a href="…">Entry title</a><small><a href="/kgw/">Band</a> &middot; Venue, City &middot; 34 clappers</small></td>
        <td class="chart__date"><time datetime="2026-10-30">2026-10-30</time></td>
      </tr>
    </tbody>
  </table>
</div>
```

Rows 1 to 3 get the podium treatment by position. The show-date column hides on
phones, so keep the band on the title cell's second line.

### Error pages

```html
<div class="errorpage">
  <p class="errorpage__code" data-text="404" data-glitch>404</p>
  <h1 class="errorpage__title">This page was lost in compression.</h1>
  <p class="errorpage__text">…</p>
  <p class="errorpage__tech">GET /kgww/ &rarr; 404 Not Found</p>
  <p><a class="btn btn--primary" href="/">Back to the tree</a></p>
</div>
```

`data-text` must repeat the code. The code can be a short word (`soon` for a
pending band); keep it to about five characters.

## 10. Data the mockups assume

Things a template needs that go beyond the obvious fields. Each is easy to drop.

1. **Publish time and author.** Entry footers say "posted at 2:14 AM" (lists) and
   "posted by {band} at {time, date}" (entry page). That is the publish
   timestamp, separate from the show date.
2. **Edited marker + version count** on an entry ("Edited Nov 23, 2026 — view
   history (3 versions)"), and per version: number, saved time, who (the mockup
   shows the admin's e-mail; a fan name would do).
3. **Per-entry totals:** total claps, number of clappers (and their average for
   the optional `--avg` marker), comment count. The signed-in fan's own rating to
   pre-check the radio.
4. **Per-band totals:** entry count, total claps (odometer), entry counts per
   year for the archive.
5. **Site totals** on the home page: bands, entries, claps.
6. **Top 8** on the home page: labelled "the eight most-clapped bands". Newest
   eight approved bands would be an honest substitute if you change the caption.
7. **Tree on the home page:** per band, entry count and the two newest entries
   with clap totals.
8. **Neighbouring shows** (previous / next entry by show date) in the entry
   sidebar.
9. **`/next`**: random approved band redirect, used by "next blog »" and the
   "Random Blog" footer link.
10. **Encore break** in setlists (`---` line): optional, see section 7.
11. **Admin note on a rejected/approved registration**, shown back to the
    requester on `me.html`. Also "(available)" next to the requested slug in
    admin, i.e. a uniqueness check at display time.
12. **Draft rows** show show date (may be empty), title (may be "(untitled)"),
    venue, last saved, and who saved it; drafts can be deleted.
13. **Fan profile:** member-since date, total claps given and how many entries,
    comment count; each clap row needs the date clapped.
14. **Best of:** rank, claps, clappers, title, band, venue/city, show date, plus
    "out of N entries, these M" for the blurb.
15. **Admin title bar counts:** bands, pending requests, fans.
16. **Markdown preview endpoint** (`data-md-preview-url`): optional.
17. **Delete permission per comment** (own comment, band admin, site admin).

## 11. Regenerating things

```sh
python3 tools/make_crunch.py      # every generated image in public/img/ (needs: pip install pillow numpy)
python3 tools/build_mockups.py    # design/src/*.html -> design/mockups/*.html (stdlib only)
sh tools/rasterize_logo.sh        # only if bandter-logo.svg changes; needs Chrome/Chromium
```

`make_crunch.py` is seeded and deterministic for a given Pillow/libjpeg and font
set. Text baked into images (badge captions) uses Impact and Verdana Bold from
the system and falls back to Pillow's built-in font where they are missing, so
regenerate on a machine that has them (macOS and Windows do). It never writes
the logo or the favicon.

Generated images, all scaled up by CSS with `image-rendering: pixelated`:

| File | Native size | Used for |
| --- | --- | --- |
| `crunch-bg.png` | 256x256 tile | Page backdrop (shown 3x), recoloured per site by a CSS filter. |
| `crunch-paper.png` | 128x128 tile | The cream content background. |
| `crunch-gray.png` | 128x128 tile | Neutral block noise; blended onto flat colours (`background-blend-mode`) for bars, the amp panel, tape, footer. |
| `banding.png` | 64x64 | A gradient re-saved 100 times; blended onto navstrip, tabs, box heads, buttons, table heads. |
| `banner-main.png` / `melt-main.png` | 320x64 / 320x24 | Site banner (logo ghost baked in) and the drips hanging off it. |
| `banner-band.png` / `melt-band.png` | 240x48 / 240x24 | Band banner and drips; hue-rotated by `--band-hue`. |
| `logo-crunch.png` | 216x54 | Crunched copy of the logo for the displaced slices. |
| `gigs.png` | 256x256 tile | Fake blown-out gig photos; avatars are crops. |
| `tree.png` | 160x160 | Fig. 1. |
| `b-crunch.png` | 32x32 | Decorative crunched favicon "b". |
| `88x31/*.png` | 88x31 | Footer badges. |

Total weight of `public/img/` including the official artwork: under 200 KB.
