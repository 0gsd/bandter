#!/usr/bin/env python3
"""
build_mockups.py -- assembles design/mockups/*.html from design/src/*.html.

    python3 tools/build_mockups.py

Why this exists: sixteen static mockups share one header, navstrip and
footer, and they must stay byte-identical across pages because the server
templates are ported from them. So each page lives in design/src/ as just its
unique content plus a small front-matter comment, and this script wraps it in
the shared skeleton below. The generated files in design/mockups/ are checked
in and are what you open in a browser; nothing at runtime depends on this.
Standard library only.

Front matter (first thing in each source file):

    <!--
    title:  text for <title>
    site:   main | login | admin | bestof        -> body class site-*
    page:   short name                           -> body class page-*
    user:   out | fan | bandadmin | siteadmin    -> navstrip sign-in state
    banner: site | band | bestof | none
    tab:    which site tab is current (home | bands | bestof | me | register)
    crumb:  band pages only: text of the last breadcrumb (omit on band index)
    cols:   side | full     (side = main + sidebar, split at <!--side-->)
    -->

Inside sources, {{hue:slug}} expands to that slug's accent hue (same formula
the server should use, see slug_hue below).
"""
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, "..", "design", "src"))
OUT = os.path.normpath(os.path.join(HERE, "..", "design", "mockups"))
PUB = "../../public"

BAND = {"name": "Kleenex Girl Wonder", "slug": "kgw"}
FAN = "dana_from_row_3"


def slug_hue(slug):
    """Per-band accent hue, 0-359: a tiny rolling hash of the slug.
    JS: [...slug].reduce((h, c) => (h * 17 + c.charCodeAt(0)) % 360, 0)"""
    h = 0
    for c in slug:
        h = (h * 17 + ord(c)) % 360
    return h


# --------------------------------------------------------------------------
# Shared partials. These ARE the markup contract; design/README.md quotes them.
# --------------------------------------------------------------------------
def navstrip(user, site):
    label = {"admin": "admin", "bestof": "best of", "login": "login"}.get(site)
    site_label = f'\n  <span class="navstrip__site">{label}</span>' if label else ""
    if user == "out":
        who = '    <li><a href="login.html">sign in</a></li>'
    else:
        who = f'''    <li>hi, <a href="fan.html">{FAN}</a></li>
    <li><a href="me.html">your stuff</a></li>'''
        if user == "siteadmin":
            who += '\n    <li><a href="admin.html">admin</a></li>'
        who += '''
    <li><form class="inline-form" method="post" action="/logout"><button class="linkbtn" type="submit">sign out</button></form></li>'''
    return f'''<div class="navstrip">
  <a class="navstrip__logo" href="home.html"><img src="{PUB}/img/bandter-logo.svg" alt="bandter" width="128" height="32"></a>{site_label}
  <ul class="navstrip__links">
    <li><a href="bands.html">all bands</a></li>
    <li><a href="bestof.html">best of</a></li>
    <li><a href="band.html" title="A random band">next blog &raquo;</a></li>
  </ul>
  <ul class="navstrip__user">
{who}
  </ul>
</div>'''


def banner(kind):
    if kind == "site":
        return f'''  <header class="banner banner--site">
    <p class="banner__logo"><a href="home.html"><img src="{PUB}/img/bandter-logo.svg" alt="bandter" width="440" height="110"></a></p>
    <p class="banner__tagline">A tree of blogs. Bands write down <b>what they played</b> and <b>what they said</b>, one show at a time. You clap. The amp goes to 11.</p>
  </header>'''
    if kind == "band":
        return f'''  <header class="banner banner--band">
    <p class="banner__kicker"><a href="band.html">bandter.org/{BAND["slug"]}/</a></p>
    <p class="banner__title"><a href="band.html" data-text="{BAND["name"]}">{BAND["name"]}</a></p>
    <p class="banner__tagline">Setlists &amp; stage banter, written down before we forget.</p>
  </header>'''
    if kind == "bestof":
        return f'''  <header class="banner banner--bestof">
    <p class="banner__logo"><a href="home.html"><img src="{PUB}/img/bandter-logo.svg" alt="bandter" width="300" height="75"></a></p>
    <p class="banner__title"><a href="bestof.html" data-text="Best Of">Best Of</a></p>
    <p class="banner__tagline">The top 1% most-clapped entries of all time. Certified loud.</p>
  </header>'''
    return ""


def strip(meta):
    kind = meta.get("banner")
    if meta["site"] == "admin":
        return '''  <nav class="strip tabs" aria-label="Admin sections">
    <ul>
      <li><a href="#pending" aria-current="page">Pending registrations <span class="count">2</span></a></li>
      <li><a href="#bands">Bands</a></li>
      <li><a href="#comments">Recent comments</a></li>
      <li><a href="home.html">&laquo; bandter.org</a></li>
    </ul>
  </nav>'''
    if meta["site"] == "bestof":
        return '''  <nav class="strip tabs" aria-label="Best of">
    <ul>
      <li><a href="bestof.html" aria-current="page">The Top 1%</a></li>
      <li><a href="home.html">&laquo; back to bandter.org</a></li>
    </ul>
  </nav>'''
    if kind == "band":
        last = meta.get("crumb")
        mid = (f'<li><a href="band.html">{BAND["slug"]}/</a></li>\n      <li><span aria-current="page">{last}</span></li>'
               if last else f'<li><span aria-current="page">{BAND["slug"]}/</span></li>')
        return f'''  <nav class="strip strip--band crumbs" aria-label="You are here">
    <ul>
      <li><a href="home.html">bandter.org/</a></li>
      {mid}
    </ul>
  </nav>'''
    tabs = [("home", "home.html", "Home", ""), ("bands", "bands.html", "All bands", ""),
            ("bestof", "bestof.html", "Best of", "")]
    if meta.get("user", "out") != "out":
        tabs.append(("me", "me.html", "Your stuff", ""))
    tabs.append(("register", "register.html", "Register your band", ' class="tabs__cta"'))
    cur = meta.get("tab", "")
    lis = "\n".join(
        f'      <li{cls}><a href="{href}"{" aria-current=" + chr(34) + "page" + chr(34) if key == cur else ""}>{text}</a></li>'
        for key, href, text, cls in tabs)
    return f'''  <nav class="strip tabs" aria-label="Site">
    <ul>
{lis}
    </ul>
  </nav>'''


FOOTER = f'''  <footer class="footer">
    <p class="linkfarm"><b>Related searches:</b>
      <a href="bands.html">Free Setlists</a>
      <a href="bestof.html">Top Rated Banter</a>
      <a href="register.html">Register Band Online</a>
      <a href="band.html">Random Blog</a>
      <a href="login.html">Sign In Free</a>
    </p>
    <p class="badges">
      <img src="{PUB}/img/88x31/bandter-now.png" width="88" height="31" alt="bandter now!">
      <img src="{PUB}/img/88x31/clap-enabled.png" width="88" height="31" alt="Clap enabled">
      <img src="{PUB}/img/88x31/best-viewed-at-11.png" width="88" height="31" alt="Best viewed at eleven">
      <img src="{PUB}/img/88x31/valid-banter.png" width="88" height="31" alt="Valid banter 1.0">
      <img src="{PUB}/img/88x31/made-with-setlists.png" width="88" height="31" alt="Made with setlists">
      <img src="{PUB}/img/88x31/tree-of-blogs.png" width="88" height="31" alt="Tree of blogs">
    </p>
    <p class="footer__legal">bandter.org &mdash; a tree of blogs. Not affiliated with any social network you are thinking of. Entries belong to the bands who wrote them.</p>
  </footer>'''


def page(meta, body):
    site = meta["site"]
    head = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{meta["title"]}</title>
<link rel="stylesheet" href="{PUB}/css/bandter.css">
<link rel="icon" type="image/svg+xml" href="{PUB}/img/bandter-favicon.svg">
<link rel="alternate icon" type="image/png" href="{PUB}/img/bandter-favicon.png">
</head>
<body class="site-{site} page-{meta["page"]}">
'''
    tail = f'''<script src="{PUB}/js/glitch.js" defer></script>
</body>
</html>
'''
    if site == "login":                       # bare interstitial: no navstrip, no wrap
        return head + body.strip() + "\n" + tail

    main, _, side = body.partition("<!--side-->")
    full = meta.get("cols", "side") == "full" or not side.strip()
    cols = f'''  <div class="cols{" cols--full" if full else ""}">
    <main id="content" class="col-main">
{main.strip()}
    </main>'''
    if not full:
        cols += f'''
    <aside class="col-side">
{side.strip()}
    </aside>'''
    cols += "\n  </div>"
    hue = f' style="--band-hue: {slug_hue(BAND["slug"])}"' if meta.get("banner") == "band" else ""
    parts = [p for p in (banner(meta.get("banner")), meta.get("_pre", ""), strip(meta), cols, FOOTER) if p]
    return (head + '<a class="skip-link" href="#content">Skip to content</a>\n\n'
            + navstrip(meta.get("user", "out"), site) + "\n\n"
            + f'<div class="wrap"{hue}>\n' + "\n\n".join(parts) + "\n</div>\n\n" + tail)


def build():
    os.makedirs(OUT, exist_ok=True)
    for name in sorted(os.listdir(SRC)):
        if not name.endswith(".html"):
            continue
        raw = open(os.path.join(SRC, name), encoding="utf-8").read()
        m = re.match(r"\s*<!--(.*?)-->", raw, re.S)
        meta = dict((k.strip(), v.strip()) for k, v in
                    (line.split(":", 1) for line in m.group(1).strip().splitlines() if ":" in line))
        body = raw[m.end():]
        body = re.sub(r"\{\{hue:([a-z0-9-]+)\}\}", lambda mm: str(slug_hue(mm.group(1))), body)
        body = body.replace("{{PUB}}", PUB)
        # optional block that sits between banner and strip (e.g. the admin title bar)
        pre = re.search(r"<!--pre-->(.*?)<!--/pre-->", body, re.S)
        if pre:
            meta["_pre"] = pre.group(1).strip("\n")
            body = body.replace(pre.group(0), "")
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
            f.write(page(meta, body))
        print("built", name)


if __name__ == "__main__":
    build()
