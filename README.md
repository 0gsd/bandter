# bandter

**[bandter.org](https://bandter.org)** is a tree of blogs. Every band gets a branch
(`bandter.org/<slug>/`) where they keep the **setlists** they played and the **banter**
they said between songs, one date-stamped entry per show. Superfans sign in, clap for
entries on a scale of 1 to 11, and comment.

| Site | What it is |
| --- | --- |
| `bandter.org` | Front page, the directory of bands, every band's blog, fan profiles |
| `login.bandter.org` | Google sign-in for all of the above |
| `admin.bandter.org` | Approve band registrations, suspend bands, delete comments |
| `bestof.bandter.org` | The top 1% of entries by total claps |

## How it works, briefly

- **Bands** sign in with Google and fill in a registration form (only the band name and
  slug are required). An admin approves it and the blog goes live at `/<slug>/`.
- **Entries** have a show date that the author always picks by hand (nothing is
  time-stamped), a title, optional venue and city, an optional setlist (one song per
  line) and banter written in Markdown. Save as a draft or publish. Editing a published
  entry keeps every earlier version in a public history with diffs. Each entry also gets
  an editable short link such as `bandter.org/kgw/12-4-26`, and can carry the show's
  flier, which visitors can view full size or download, and one **recording** of the
  show: a link to a YouTube video (unlisted is fine) or a Google Drive video or audio
  file, played on the entry. Fans can report a recording that won't play or isn't that show.
- **Superfans** are anyone signed in. They get a random fan name (changeable), can give
  each entry 1–11 claps and leave comments, and have a small public profile listing both.
- **Suggestions** let a fan privately point out a fix to a setlist or banter; the band
  answers with Thanks or No Thanks. Entries can also name the **other bands on the bill**,
  once those bands approve.
- **Self-shelf and albums of the year.** A fan's profile has a shelf of albums, filed by
  release year. Albums are added by pasting a Bandcamp or Subvert link; the release year
  is read from the album's own page. Each December a fan can post one top 10 to 20 list,
  ranked or not, which locks on January 1. Albums from other years are allowed on it but
  are flagged "[year] BUT NEW TO ME".
- **Bandners and fandners.** A band can upload its own banner (a "bandner") for the top of
  its pages; a fan can upload a "fandner" for their profile. Any picture is cropped to
  shape, and can optionally be glitched out to match the house style.
- **Setlist squares.** Any setlist can be downloaded or shared as a square picture with
  the date, venue and the other bands on the bill.
- **Subscriptions** let a fan follow bands and read their new entries in one feed.
- **Crowdmates and billmates** are the two social lists: fans add fans, bands add bands.
  Either side asks, the other accepts. Fans get a private feed of where their crowdmates
  clapped and commented; nothing else is promoted. Someone who keeps asking after two
  declines can be TAFLOC'd (turned away for lack of chill), which hides you from them.
- **Best of** ranks entries by total claps and shows the top 1% (never fewer than 11).

It is one small Node server with server-rendered pages. No build step, no client
framework. Data is in Firestore; sign-in is Firebase Auth. See
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it locally

You need Node 22+ and Java 21+ (for the Firebase emulators: auth, database and file storage). No cloud account needed.

```bash
npm install
npm run dev      # emulators + server on http://bandter.localhost:8080
npm run seed     # in another terminal: made-up bands, entries, fans
```

Then open <http://bandter.localhost:8080>. The local sign-in page has one-click buttons
for three seeded accounts: a site admin, a band admin and a fan. The other sites are at
`login.`, `admin.` and `bestof.bandter.localhost:8080`.

## Tests

```bash
npm test          # unit tests for the helpers in src/lib
npm run test:e2e  # whole product flow against the emulators (stop `npm run dev` first)
```

## Deploying

The live site runs on Cloud Run. [docs/DEPLOY.md](docs/DEPLOY.md) covers one-time
project setup and the deploy command.

## Repository layout

```
src/
  server.js      entry point
  app.js         picks the site from the Host header; security headers
  auth.js        session cookie, sign-in guard, CSRF check
  config.js      environment variables, site URLs
  sites/         routes for each of the four sites
  data/          everything that touches Firestore
  lib/           pure helpers: slugs, dates, Markdown, validation, ranking, diffs
  views/         HTML templates (plain functions)
public/          stylesheet, images, two small browser scripts (sign-in, page flourishes)
design/          static mockups and the markup/style guide
tools/           script that generates the crunchy image textures
scripts/         seed data, deploy
test/            unit and end-to-end tests
```

## Contributing

Issues and pull requests are welcome. Please keep it small and readable: no build step,
few dependencies, tests for behaviour changes.

## License

[MIT](LICENSE)
