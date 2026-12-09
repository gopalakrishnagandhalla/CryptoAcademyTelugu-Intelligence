# Crypto Academy Telugu website: setup guide

Ee guide follow ayithe, ee 3 free ga 24/7 pani chestayi:

- **Server scan:** GitHub prathi 5 min ki market scan chestundi
- **Live track record:** prathi published setup result automatic ga record avtundi
- **Telegram alerts:** high-score setups mee channel ki auto post avtayi

Mottham time: 30–45 minutes. Okkasari setup chesthe chalu.

> Server setup cheyakapoyina website pani chestundi. Appudu prathi viewer browser lone scan jarugutundi. Kani Telegram alerts, live track record server tho matrame vastayi.

---

## Step 1: GitHub account and repository

1. https://github.com lo free account create cheyandi.
2. Paina **+** → **New repository** click cheyandi.
3. Name: `cat-intelligence` (leda mee ishtam).
4. **Public** select cheyandi. Idi mukhyam:
   - Public repos ki Actions minutes unlimited free.
   - Private repo lo free limit (2,000 min/month) 5-min scan ki saripodu.
5. **Create repository** click cheyandi.

## Step 2: Files upload cheyadam

1. Zip ni unzip cheyandi.
2. Repo page lo **Add file → Upload files** click cheyandi.
3. Folder **lopala unna anni files, folders** drag cheyandi:
   - Files: `index.html`, `record.html`, `gems.html`, `earn.html`, `journal.html`, `risk.html`, `manifest.webmanifest`, `sw.js`, `robots.txt`
   - Folders: `assets/`, `scripts/`, `data/`
4. **Commit changes** click cheyandi.

**Mukhyamaina point: `.github` folder.** Mac/Windows lo `.` tho start ayye folders hidden ga untayi, so drag-and-drop lo miss avvochu. Upload tarvata repo lo `.github` kanipinchakapothe:

1. **Add file → Create new file** click cheyandi.
2. File name box lo exact ga ilaa type cheyandi: `.github/workflows/scan.yml`
3. Zip lo unna `.github/workflows/scan.yml` file content mottham copy chesi paste cheyandi.
4. **Commit changes** click cheyandi.

## Step 3: Actions ki write permission

1. Repo lo **Settings → Actions → General** ki vellandi.
2. Kinda **Workflow permissions** daggara **Read and write permissions** select chesi **Save** cheyandi.

## Step 4: Telegram bot (alerts kosam)

1. Telegram lo **@BotFather** open chesi `/newbot` pampandi. Bot ki name, username ivvandi.
2. BotFather oka **token** istundi (`123456:ABC-...` laaga). Daanni ekkadaina share cheyakandi.
3. Mee Telegram **channel** lo bot ni **Admin** ga add cheyandi. "Post messages" permission ivvandi.
4. Channel public ayithe chat ID = `@mee_channel_username`.
   - Private channel ayithe channel nundi okka message ni @userinfobot ki forward cheyandi. Adi `-100...` laanti ID chupistundi.
5. GitHub repo lo **Settings → Secrets and variables → Actions → New repository secret** ki vellandi. Ee 2 secrets add cheyandi:
   - `TELEGRAM_BOT_TOKEN` = BotFather ichina token
   - `TELEGRAM_CHAT_ID` = `@mee_channel_username` leda `-100...` ID

## Step 5: First scan run cheyadam

1. Repo lo **Actions** tab open cheyandi. Adigithe "I understand my workflows, enable them" click cheyandi.
2. Left side lo **Market scan** → **Run workflow** → **Run workflow** click cheyandi.
3. 1–2 minutes lo green tick ✅ vastundi. Branches lo kotha **`data`** branch kanipistundi.
4. Ikkadi nundi prathi 5 min ki automatic ga run avtundi.
   - GitHub busy ga unnappudu konni minutes late avvochu.
   - 15M setups ki idi konchem delay, 1H/4H/1D ki problem ledu.

Run red ❌ ayithe, aa run open chesi log chudandi:

- **`451` / `403` from Binance:** GitHub servers ni Binance block chesindi. Website browser-scan mode lo pani chestune untundi. Naku cheppandi, vere data source ki marchudam.
- **`telegram error`:** token leda chat ID tappu. Leda bot channel lo admin kaadu.

## Step 6: Website ni server data ki connect cheyadam

Repo lo `assets/core.js` open chesi, ✏️ (edit) click cheyandi. Paina ee lines marchandi:

```js
dataUrl: 'https://raw.githubusercontent.com/MEE-GITHUB-NAME/cat-intelligence/data/',
telegramUrl: 'https://t.me/mee_channel',
youtubeUrl: 'https://youtube.com/@mee_channel',
gaId: '',
```

`scripts/config.json` lo `"siteUrl"` lo mee website link pettandi. Adi Telegram posts lo vastundi. Rendu files commit cheyandi.

## Step 7: Website ni free ga publish cheyadam

**Option A, GitHub Pages:**

1. **Settings → Pages → Build and deployment → Deploy from a branch** ki vellandi.
2. Branch `main`, folder `/ (root)` select chesi **Save** cheyandi.
3. 1–2 min lo link vastundi: `https://MEE-NAME.github.io/cat-intelligence/`

**Option B, Netlify:** app.netlify.com/drop lo folder drag cheyandi. Kani core.js marchina prathisari malli upload cheyali.

## Step 8 (optional): Own domain, Google Analytics

**Own domain:**

1. GoDaddy, Hostinger, Namecheap laanti site lo `cryptoacademytelugu.in` laantidi konandi (~₹500–1,000/year).
2. GitHub **Settings → Pages → Custom domain** lo domain type cheyandi.
3. GitHub chupinche DNS records ni mee domain provider daggara add cheyandi.
4. **Enforce HTTPS** tick cheyandi.

**Analytics:**

1. analytics.google.com lo GA4 property create cheyandi.
2. **Measurement ID** (`G-XXXXXXX`) ni `core.js` lo `gaId` daggara pettandi.

---

## Settings ekkada marchali

| Emi marchali | File | Setting |
|---|---|---|
| Telegram ki post ayye minimum score | `scripts/config.json` | `telegram.minScore` (default 70) |
| Telegram ki post ayye timeframes | `scripts/config.json` | `telegram.timeframes` (15M default ga off, chala noisy) |
| Track record lo save ayye minimum score | `scripts/config.json` | `minScoreToRecord` (default 60) |
| Coins count, fees, ADX, funding, news window | `assets/engine.js` | Paina unna `CONF` |
| Telugu text | `assets/i18n.js` | `te:` section |
| Crypto-specific news (token unlock, ETF date) | `data/events.json` | `[{"title":"ETH ETF decision","time":"2026-12-20T18:30:00+05:30"}]` |

US high-impact news (CPI, FOMC, jobs data) ForexFactory calendar nundi automatic ga vastundi.

## Gurthunchukovalsinavi

- **Live track record lo:** score 60+ unna prathi setup, kanipinchina ventane time tho save avtundi. Taruvatha target leda stop varaku follow avtundi. Edit cheyadam, delete cheyadam kudaradu. Results fees + slippage (0.15% per side) tarvati numbers.
- **Funding / open interest filter:**
  - Binance futures data GitHub servers nundi block ayithe, server lo ee filter skip avtundi.
  - Viewer browser nundi ee data reach ayithe, browser scan lo apply avtundi.
- **Journal, paper trades, watchlist, risk settings:** prathi viewer browser lone save avtayi. Server ki vellavu.
