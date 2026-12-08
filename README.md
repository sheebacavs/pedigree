# Pedigree

A private dog pedigree database: search, add and edit dogs, view a 4-generation
pedigree (3 on phones), print it on Letter paper or save it as a PDF, or share it
as a picture (Share Image) to send by text or email.
Sign-in is by invitation only.

Live address (once set up): **https://pedigree.sheebacav.com**
(`www.sheebacav.com/pedigree` redirects there.)

## What's in here

| Folder / file | What it is |
|---|---|
| `public/` | The web pages (plain HTML, CSS and JavaScript, no build step) |
| `netlify/functions/api.mjs` | The server code, one Netlify Function that answers `/api/*` |
| `netlify/lib/` | Server logic: rules for saving dogs, the spreadsheet import, roles |
| `netlify/database/migrations/` | SQL that creates the tables and the starter title list. Netlify runs these automatically on deploy. |
| `netlify.toml` | Netlify settings |
| `tests/`, `dev/` | Automated tests and a local test server (not used on Netlify) |

## Who can do what

| Access | Can |
|---|---|
| **Admin** | Everything, including inviting and removing people (People page) |
| **Editor** | Add, edit and delete dogs and titles; import and export spreadsheets |
| **Viewer** | Search, view and print pedigrees |

## One-time Netlify setup

1. **Create the site.** Netlify → *Add new project* → *Import an existing project* →
   GitHub → choose `sheebacavs/pedigree`. Leave the build settings as they are
   (they come from `netlify.toml`). Deploy.
2. **Name it.** *Project configuration → General → Change project name*
   (for example `sheebacav-pedigree`, giving `sheebacav-pedigree.netlify.app`).
3. **Check the database.** *Data & Storage → Database*. Netlify normally creates
   it during the first deploy. If none is listed, choose *Create a database manually*,
   then *Deploys → Trigger deploy* so the tables get created.
4. **Turn on sign-in.** *Project configuration → Identity → Enable Identity*.
   Under *Registration preferences* choose **Invite only**.
5. **Invite yourself.** *Identity → Users → Invite users* → your email.
   Open the email, click the link, and choose a password. You'll see
   "Waiting for access", which is expected.
6. **Make yourself an admin.** *Identity → Users* → click your email →
   *Edit settings* → **Roles: `admin`** → Save. Sign in again.
7. From now on, invite everyone else from the program's **People** page.

## Connecting pedigree.sheebacav.com

1. Netlify: *Domain management → Add a domain* → `pedigree.sheebacav.com`.
2. Wix (Karin's dashboard): *Domains → sheebacav.com → Manage DNS records* →
   add a **CNAME** record: Host `pedigree`, Value `<your-site-name>.netlify.app`.
3. Back in Netlify, wait for the domain to verify; the https certificate is automatic.
4. Netlify: *Identity → Emails / Settings*: make sure the site URL is
   `https://pedigree.sheebacav.com` so invitation links point there.
5. Wix: *SEO → URL Redirect Manager* → new 301 redirect from `/pedigree`
   to `https://pedigree.sheebacav.com`.

## Run it on your own computer

You can try everything locally, with a private database that is separate from
the live site. You need [Node.js](https://nodejs.org) (the LTS version, 22 or newer).

```
cd "C:\Users\Barry Ostmann\OneDrive\Desktop\pedigree"
npm install
npm start
```

Then open **http://localhost:8888**. Sign in with any email address. A password of
`viewer` or `editor` lets you try that level of access; any other password signs
you in as an admin. Press **Ctrl+C** in the window to stop it.

Your local dogs are saved in `C:\Users\<you>\.pedigree-local` (outside OneDrive,
which can interfere with an open database). Delete that folder to start over with
an empty database. It is never uploaded to GitHub.

## Automated tests

```
npm test
```

Runs the rule checks. The database tests run only where a local Postgres server
is available (`PGHOST` set) and are skipped otherwise.
