# Architecture

bandter is one Node server ([Hono](https://hono.dev)) that renders HTML on the server.
It runs on Cloud Run, stores everything in Firestore, and uses Firebase Auth for Google
sign-in. There is no build step and no client-side framework.

## One server, four sites

`src/app.js` looks at the `Host` header and hands the request to one of four small apps:

| Host | Routes in | Purpose |
| --- | --- | --- |
| `bandter.org` | `src/sites/main.js` | Front page, band blogs, fan pages, forms |
| `login.bandter.org` | `src/sites/login.js` | Sign in / sign out |
| `admin.bandter.org` | `src/sites/admin.js` | Approvals and moderation |
| `bestof.bandter.org` | `src/sites/bestof.js` | Top 1% by claps |

`www.bandter.org` redirects to the apex. Locally the same thing runs on
`bandter.localhost:8080` and its sub-domains.

### URLs on the main site

```
/                         front page
/bands                    every approved band
/next                     hop to a random band ("next blog »")
/register                 registration form (signed in)
/me                       your fan name, your bands, your requests (signed in)
/me/feed                  newest entries from the bands you subscribe to
/me/crowdmates            your crowdmates, requests, and where they've clapped and commented
/me/top                   your albums-of-the-year list (editable in December)
/fan/<fan-name>/top/<year>   a fan's posted list for that year
/<band>/<entry>/setlist.png  the setlist as a square picture
/covers/<id>.webp         album cover thumbnails
/uploads/banner/…         custom banner images
/fan/<fan-name>           public fan profile
/<band>/                  a band's blog (?year=2005, ?page=2)
/<band>/feed.xml          Atom feed
/<band>/new               write an entry (band admins)
/<band>/drafts            drafts (band admins)
/<band>/settings          band details and admin e-mails (band admins)
/<band>/billmates         the band's billmates and requests (band admins)
/<band>/suggestions       fans' suggestions and recording problem reports (band admins)
/<band>/<entry>           one entry, its claps and comments
/<band>/<entry>/edit      edit (band admins)
/<band>/<entry>/history   every published version, with diffs
/<band>/<short>           an entry's short link; redirects to its long address
/fliers/<band>/<entry>/<id>/…   an entry's flier: preview.webp and original.<ext>
```

Band slugs start with a letter and entry slugs start with the show date
(`2005-06-11-the-rust-room`), so the two can never collide with each other. Words the
site needs for itself are reserved in `src/lib/slug.js`.

Each entry may also have one **short link** (`bandter.org/kgw/12-4-26`). It defaults to
the show date, the band can change or clear it at any time, and it only ever redirects
to the long address, which never changes. A short link can't be shaped like a long
address or like one of the blog's own pages (`new`, `drafts`, …).

## Sign-in and sessions

1. The login page runs the Firebase Auth browser SDK and opens Google's sign-in popup
   (`public/js/login.js`).
2. The browser posts the resulting ID token to `POST login.bandter.org/session`.
3. The server verifies it and sets a 14-day Firebase **session cookie** with
   `Domain=bandter.org`, so every sub-site sees the same sign-in (`src/auth.js`).

The cookie is `HttpOnly`, `Secure` and `SameSite=Lax`. On top of that, every
state-changing request must carry an `Origin` header from one of our own hosts; that is
the CSRF defence. Pages send a strict Content-Security-Policy (only the login site may
load Google's sign-in scripts; only the main site may frame the YouTube and Drive
players, for show recordings).

**Who can do what**

- *Site admins* are the Google accounts listed in the `ADMIN_EMAILS` environment
  variable. They can use the admin site and can edit any band's blog.
- *Band admins* are matched by verified e-mail against the band's `adminEmails` (the
  person who registered plus any extra addresses they listed).
- *Superfans* are everyone who is signed in, band admins included.

### Two identities: the fan and the band

Someone who runs a band is still a fan with their own fan name. The two are kept apart:

- Clapping, commenting and crowdmates happen **as the fan**.
- Writing entries and managing billmates happen **as the band**. Publicly, the band wrote
  the entry and the band asked to be billmates; which admin pressed the button is stored
  only as a uid for the band's own audit trail and is never shown.
- A fan's profile never says which bands they run.

## Data model (Firestore)

The browser never talks to Firestore; `firestore.rules` denies everything and all access
goes through `src/data/*` using the Admin SDK.

| Collection | Document | Notes |
| --- | --- | --- |
| `users/{uid}` | `fanName`, `email`, `createdAt`, `lastCommentAt` | E-mail is private |
| `fanNames/{name}` | `uid` | Keeps fan names unique |
| `registrations/{id}` | submitted band details, `requesterUid`, `status` | `pending` → `approved` / `rejected` |
| `bands/{slug}` | band details, `adminEmails`, `status`, `entryCount` | `approved` or `suspended` |
| `entries/{band}.{slug}` | `showDate`, `title`, `venue`, `city`, `setlist`, `body`, `status`, `version`, `clapTotal`, `clapCount`, `commentCount` | `draft` or `published` |
| `entries/…/versions/{n}` | snapshot of the content fields | One per published change |
| `claps/{entryId}_{uid}` | `value` (1–11) plus entry title/date for profiles | One per fan per entry |
| `comments/{id}` | `entryId`, `uid`, `fanName`, `body` | Plain text |
| *(Cloud Storage)* `fliers/{band}/{entry}/{id}/` | `original.<ext>`, `preview.webp` | The entry's `flier` field describes it |
| `albums/{id}` | `url`, `source`, `title`, `artist`, `year`, `cover` | What we learned from an album's page; fetched once |
| `shelf/{uid}_{albumId}` | album summary, `addedAt` | A fan's self-shelf |
| `yearLists/{uid}_{year}` | `ranked`, `posted`, `albums[]` | One top 10–20 list per fan per year |
| `shortlinks/{band}.{short}` | `band`, `slug` | Keeps an entry's short link unique within its band |
| `suggestions/{id}` | `band`, `slug`, `section`, `body`, `uid`, `status` | A fan's private note to the band; `open` → `thanked` / `declined` |
| `recordingReports/{entryId}_{uid}` | `band`, `slug`, `recording`, `reason`, `note`, `status` | A fan says the entry's recording won't play or isn't that show; `open` → `cleared` |
| `subscriptions/{uid}_{band}` | `uid`, `band` | A fan follows a band; feeds `/me/feed` |
| `crowdmates/{uidA}_{uidB}` | `members`, `status`, `requestedBy` | Fan ↔ fan |
| `billmates/{slugA}_{slugB}` | `members`, `status`, `requestedBy` | Band ↔ band |
| `crowdmatesTurnaways/{by}_{other}`, `billmatesTurnaways/…` | `declines`, `tafloc` | One-directional: declines counted, and the block |

Counters on the entry (`clapTotal`, `clapCount`, `commentCount`) are updated in the same
transaction as the clap or comment, so list pages never add anything up. The composite
indexes the queries need are in `firestore.indexes.json`.

**The emulator does not enforce indexes.** A query that filters on one field and orders
by, ranges over or sums another passes every test locally and fails on the real database
until its index is in that file and deployed. When you add such a query, add the index
in the same change. (Several equality filters on their own need none.)

### Crowdmates and billmates

The two social lists share one implementation (`src/data/mates.js`) but live in separate
collections and never mix. A pair has a single document, `pending` until the other side
accepts. Either side can ask; asking someone who already asked you accepts. Declining,
cancelling and removing all just delete the document.

- **Crowdmates** are between fans. Accepted crowdmates show on both public profiles, and
  each fan gets a private feed of what their crowdmates clapped for and commented on.
  Nothing else is promoted anywhere.
- **Billmates** are between bands and can only be managed by a band's admins, acting as
  the band. Accepted billmates show in a box on both blogs.

### Subscriptions

Separate from both lists above: a fan can **subscribe** to a band (one-way, instant, no
approval) and reads those bands' new entries at `/me/feed`, an in-app feed reader. The
band sees a subscriber count, never who. Stored as `subscriptions/{uid}_{band}`.

### Suggestions

Any signed-in fan (other bands' admins included, as fans) can leave a band a note about
an entry's setlist or banter. It is private to the band, it is not a conversation, and
nothing is applied automatically: an admin edits the entry if they agree and clears the
note with **Thanks** or **No Thanks**; the fan sees which. Stored in `suggestions/{id}`.

### Who else was on the bill

An entry can list other registered bands that played the same show (`bill` on the entry);
their names appear under the title, linking to their blogs. Each band has to approve
first (`billPending` until then) on its billmates page, except that existing billmates
are approved automatically. This is per show and never changes the billmates list.

#### TAFLOC (the block)

*Turn Away For Lack Of Chill / Class / Composure / Common-decency.* Each time one side
declines the other's request, a counter goes up in `crowdmatesTurnaways/{by}_{other}`
(or `billmatesTurnaways/…`). After two declines, a third request shows a **TAFLOC?**
button, which leads to a confirmation page. Once TAFLOC'd, the other side:

- can't send another request;
- gets "no such page" for the blocker: a fan's profile and comments, or a band's blog,
  entries, history and feed (for everyone who runs the turned-away band);
- isn't told, and can be let back in later with a clean slate.

The same goes for suggestions, band to fan: after two No Thanks to the same fan, their
next suggestion can be TAFLOC'd (`suggestersTurnaways/{band}_{uid}`). That fan can no
longer suggest, or see the band's blog.

Whoever moderates an entry (its band's admins) and site admins still see everything.

Since every page is public, signing out would normally undo this. So a second cookie,
`bandter_seen`, remembers which fan last signed in on the browser and is deliberately
not cleared on sign-out. It is HMAC-signed with `COOKIE_SECRET`, grants no access, and
is only consulted for these visibility checks (`blockedAs()` in `src/auth.js`).
Clearing cookies gets around it until the next sign-in; that's accepted.

### Version history

Each time the *published* content of an entry changes, `version` goes up by one and a
snapshot is written to `versions/{n}`. Draft saves before the first publish are not
versioned. The history page diffs version *n* against *n − 1* (`src/lib/history.js`).

### Fliers

An entry can carry one flier or poster (JPEG, PNG, GIF, WebP, AVIF, TIFF, SVG or PDF, up
to 15 MB). `src/data/fliers.js` works out the type from the file's contents, makes a
WebP preview with `sharp` (any shape, at most 2000 px on the long side) and stores both
in a **private** Cloud Storage bucket. The server serves them itself at `/fliers/…`
with the same visibility as the entry, so a draft's flier is as private as the draft.

- Pages only ever show the preview. That makes TIFF and SVG viewable everywhere and
  means an uploaded SVG's scripts can never run on a bandter page.
- "Download" hands out the original, sandboxed by its own Content-Security-Policy; SVG
  originals are only ever sent as attachments. JPEG originals are re-saved without EXIF,
  because phone photos carry a location.
- Every upload gets a new random id, so a flier's address never changes and can be
  cached forever. Replacing or removing a flier deletes the old files.
- Fliers are not part of the version history, and are used as the link-preview image.

### Recordings

An entry can link one recording of the show, hosted by the band: a YouTube video (listed
or unlisted) or a Google Drive video or audio file. Nothing else, and no playlists or
folders. bandter never stores or proxies the media.

- `src/lib/recordings.js` reads the pasted link down to `{ provider, id, kind }` (plus a
  YouTube start time) and stores that on the entry's `recording` field. The player's
  address is always built from the id (`youtube-nocookie.com/embed/…`,
  `drive.google.com/file/d/…/preview`), never from what was pasted, and those two hosts
  are the only ones the main site's Content-Security-Policy lets a page frame.
- A Drive link doesn't say whether the file is video or audio, so the band picks; audio
  gets a short player instead of a 16:9 one.
- On save, `checkRecording` asks the service whether other people can play it (YouTube's
  oEmbed endpoint; a plain request for the Drive file). A private video or an unshared
  file plays fine for the band, who are signed in to Google, and for nobody else, so the
  link is still saved but the editor says what to fix. If the service can't be reached,
  nothing is said.
- Like the flier, the recording is not part of the version history.
- **Problem reports.** A signed-in fan can report that the recording won't play or isn't
  this show, with an optional note: one report per fan per recording. The band sees
  reports on the entry and in its suggestions inbox and marks them *Sorted*; changing or
  removing the link deletes the reports about the old one. Site admins see every open
  report on the admin site and can take the recording off an entry.

### Albums: the self-shelf and year-end lists

Fans collect albums by pasting a **Bandcamp or Subvert** link. Those two because each
album page states its own release date (schema.org JSON-LD, Open Graph), which lets the
server verify the year instead of trusting what someone typed.

- `src/lib/albums.js` checks and tidies the link and reads title, artist, release date
  and cover out of the page. `src/data/albums.js` does the fetching, fenced in: https
  only, public host names only (re-checked on every redirect), with a time and size cap
  and an hourly limit per fan. Each album is fetched once and remembered in
  `albums/{id}`; a small copy of its cover goes in the uploads bucket.
- **Self-shelf** (`shelf/{uid}_{albumId}`): shown on the fan's profile, newest release
  year first.
- **Year-end list** (`yearLists/{uid}_{year}`): 10 to 20 albums, ranked or unranked.
  They are expected to be that year's releases; one from another year is allowed but is
  flagged wherever the list appears ("2011 BUT NEW TO ME"), and the fan is told when
  they add it. It can only be made and changed during that December, New York time
  (`src/lib/clock.js`); posting makes it public; on January 1 it locks for good. The
  whole list can be deleted at any time, but a locked year can't be redone.

If a site answers with a robot check (Subvert did at the time of writing), the lookup
says so and adds nothing.

### Banners and the setlist square

- A band's **bandner** and a fan's **fandner** are custom banners. `src/lib/banner-image.js`
  crops any upload to the banner shape around its most interesting part, enlarging small
  pictures, and also makes a glitched-out twin; both are stored, so the glitch is a
  switch (`banner: { id, glitch }` on the band or user document).
- `/<band>/<entry>/setlist.png` renders the setlist as a 1080×1080 picture
  (`src/lib/setlist-square.js`): two columns when it is long, with the date, venue and
  the other bands on the bill. It is also the link-preview image for entries with no
  flier. Text is drawn with fonts shipped in the repo, because the server image has none.

### Best-of ranking

An entry's rank is its total claps. The best-of page shows the top
`max(11, ceil(1% × published entries))`. Both numbers live in `src/lib/rank.js`.

## Content safety

- Banter is Markdown rendered with `marked`, then cleaned with `sanitize-html` down to a
  short allow-list (no images, no raw HTML, links get `rel="nofollow ugc"`).
- Setlists and comments are plain text and escaped on output.
- Views are built with Hono's `html` tag, which escapes every interpolated value.

## Things deliberately left out (good first projects)

- More images: band avatars, photos inside the banter
- A site-wide roundup of everyone's albums of the year
- E-mail notifications when a registration is approved or rejected
- Threaded comments, comment reporting
- Hiding TAFLOC'd bands and fans from lists too (front page, best-of), not just their own pages
- Search
- Per-band themes beyond the automatic accent colour
