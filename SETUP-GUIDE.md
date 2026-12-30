# Crypto Academy Telugu website: setup guide

Ee guide follow ayithe, ee 3 free ga 24/7 pani chestayi:

- **Server scan:** GitHub prathi 5 min ki market scan chestundi
- **Live track record:** prathi published setup result automatic ga record avtundi
- **Telegram alerts:** high-score setups mee channel ki auto post avtayi

Mottham time: 30–45 minutes. Okkasari setup chesthe chalu.

## V5: SMC 15M (Dec 2026)

Active strategy ippudu SMC 15M hybrid, **paper signals matrame**. Rules: `docs/strategy/SMC15.md`. Results: `docs/strategy/SMC15-REPORT.md`.
Kinda unna V3 breakout rules backup lo unnayi, kotha signals publish cheyavu.

## V3: Bitget futures + kotha strategy (Dec 2026)

- **Data:** website, server scan, backtest, journal, live prices anni **Bitget USDT-M perpetual futures** nundi matrame. Spot ledu, Binance ledu. Bitget API India lo, GitHub servers lo rendu chotla open (Binance futures block problem ika ledu).
- **Strategy:** okate rule – **trend breakout**. 30 candles high (short ki low) paina close + 200 EMA correct side + pai timeframe (4H ki 1D, 1D ki 1W) same direction + BTC daily close 200 EMA same side.
- **Timeframes:** 4H, 1D matrame. 15M / 1H / 1W fees tharuvatha backtest lo loss, anduke teesesam.
- **Plan:** stop = 2 × ATR(14). TP1 = 1R daggara half close, stop entry ki. TP2 = 3R.
- **Backtest (25 Bitget coins, 4H ~2 years, 1D ~3 years, fees+slippage 0.1%/side):**

  | | Trades | Profit tho close (win+BE) | Stop hit | Avg R/trade |
  |---|---|---|---|---|
  | Paatha rules (anni TFs) | 3,903 | 42% | ~58% | -0.11R |
  | Kotha rule, in-sample | 637 | 60% | 39% | +0.08R |
  | Kotha rule, out-of-sample | 575 | 56% | 44% | +0.08R |
  | Kotha rule + sentiment, in-sample | 293 | 66% | 33% | +0.22R |
  | Kotha rule + sentiment, out-of-sample | 325 | **63%** | 37% | **+0.31R** |

- **Market sentiment filter (Crypto Fear & Greed index, 2018 nundi history):** F&G 55+ (greed) unte long breakouts ivvadu. F&G 20 kante thakkuva (extreme fear) unte shorts ivvadu (late shorts squeeze avtayi). Website lo "Sentiment" chip lo ippudu longs/shorts allowed aa kanipistundi.
- Bitget funding / long-short ratio ki 4 months / 4 days history matrame undi. Avi test cheyyalem kabatti filter kaadu: funding crowded unte warning + score thaggutundi.

  Idi guarantee kaadu. Bear/bull market maarithe numbers maaruthayi. Max 1% risk per trade.
- Bitget lo levani paatha record coins (stocks lantivi) track record lo **Void** ga untayi (stats lo count avvavu).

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
5. Ippudu token, chat ID ni GitHub lo secret ga save cheyali:
   1. Mee repo page open cheyandi (`github.com/MEE-NAME/cat-intelligence`).
   2. Paina tabs row lo kudi chivara **⚙️ Settings** click cheyandi. Phone/chinna screen lo kanipinchakapothe **⋯** menu lo untundi.
   3. Left side menu lo **Security** heading kinda **Secrets and variables** click cheyandi. Adi open ayyaka kinda **Actions** click cheyandi.
   4. Green button **New repository secret** click cheyandi.
   5. **Name** lo `TELEGRAM_BOT_TOKEN`, **Secret** lo BotFather ichina token paste chesi **Add secret** click cheyandi.
   6. Malli **New repository secret** click chesi: **Name** lo `TELEGRAM_CHAT_ID`, **Secret** lo `@mee_channel_username` (leda `-100...` ID) pettandi. **Add secret** click cheyandi.

   Shortcut: browser lo direct ga ee link open cheyandi: `https://github.com/MEE-NAME/cat-intelligence/settings/secrets/actions`

   Save chesaka secret value malli kanipinchadu, name matrame kanipistundi. Adi normal. Tappu unte **Update** click chesi kotha value pettochu.

## Step 5: First scan run cheyadam

1. Mee repo page open cheyandi. Paina tabs row lo (**Code · Issues · Pull requests · Actions · Projects · Security · Insights · Settings**) **▶ Actions** tab click cheyandi.
   - Konni sarlu "Workflows aren't being run on this repository" ani message, daani kinda green button **I understand my workflows, go ahead and enable them** vastundi. Vaste click cheyandi. Raakapothe ee step skip cheyandi, already enable ayyi undi.
   - Left side lo **Market scan** kanipinchakapothe, `.github/workflows/scan.yml` file upload avvaledu. Step 2 lo `.github` note chudandi.
2. Left side lo **Market scan** → **Run workflow** → **Run workflow** click cheyandi.
3. 1–2 minutes lo green tick ✅ vastundi. Branches lo kotha **`data`** branch kanipistundi.
4. Ikkadi nundi prathi 5 min ki automatic ga run avtundi.
   - GitHub busy ga unnappudu konni minutes late avvochu.
   - 4H/1D setups ki ee delay problem kaadu.

Run red ❌ ayithe, aa run open chesi log chudandi:

- **`429` / `Too Many Requests` from Bitget:** konchem sepu aagi malli run avtundi (script retry chestundi). Repeat ayithe naku cheppandi.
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

---

# Part 2: V2 upgrade (futures data, deep backtest)

## A. Kotha files GitHub ki upload cheyadam

1. Zip ni unzip cheyandi.
2. Repo lo **Add file → Upload files** click cheyandi.
3. Folder lopala unnavi anni drag cheyandi: `index.html`, `record.html`, `journal.html`, `risk.html`, `sw.js`, `assets/`, `scripts/`, `data/`. Same name unna files replace avtayi.
4. **Commit changes** click cheyandi.

**Workflow files (`.github` hidden folder) web lone marchali:**

1. **`.github/workflows/scan.yml`:** repo lo aa file open chesi ✏️ click cheyandi. Content mottham delete chesi, zip lo unna kotha `scan.yml` content paste chesi commit cheyandi.
2. **Kotha file `.github/workflows/backtest.yml`:**
   - **Add file → Create new file** click cheyandi.
   - Name box lo `.github/workflows/backtest.yml` type cheyandi.
   - Zip lo unna content paste chesi commit cheyandi.

**Telegram chat ID:** mee channel invite link `t.me/+...` ane private link. Private channel ki `@username` pani cheyadu, number ID kavali (`-100` tho start avtundi):

1. Channel lo edaina okka post ni **@userinfobot** (leda @RawDataBot) ki forward cheyandi.
2. Adi chupinche `-100...` number ni `TELEGRAM_CHAT_ID` secret lo pettandi.
3. Bot channel lo **Admin** ga undali.

## B. Futures data kosam own free server (Oracle Cloud)

> **V3 nundi idi avasaram ledu:** data Bitget nundi vastundi, adi GitHub servers lo pani chestundi. Ee section paatha Binance setup kosam matrame.

**Enduku (paatha):** GitHub servers US lo untayi, India network lo kuda Binance futures API (`fapi.binance.com`) block lo undi. Europe lo oka free server petti, daanni GitHub ki "runner" ga connect chestham. Scan, backtest rendu akkada run avtayi.

### B1. Oracle Cloud account

1. https://www.oracle.com/cloud/free ki velli **Start for free** click cheyandi.
2. Account create cheyandi.
   - Card verification adugutundi. Always Free resources ki charge undadu.
   - **Home Region** lo **Germany Central (Frankfurt)** select cheyandi. US, India select cheyakandi. Ee region tarvata marchalemu.

### B2. Server (VM) create cheyadam

1. Oracle console lo **☰ menu → Compute → Instances → Create instance** ki vellandi.
2. **Image:** **Change image → Ubuntu** (22.04 leda 24.04) select cheyandi.
3. **Shape:** **Change shape** click chesi, **"Always Free-eligible"** ani unnadi select cheyandi:
   - **Ampere VM.Standard.A1.Flex** (1 OCPU, 6 GB) best.
   - Adi lekapothe **VM.Standard.E2.1.Micro**.
4. **Add SSH keys** daggara **Save private key** click cheyandi. Aa `.key` file ni safe ga unchandi.
5. **Create** click cheyandi. 1–2 min lo **Running** ani vastundi. Page lo **Public IP address** note cheyandi.

### B3. Server ki connect avvadam (Windows)

1. Start menu lo **PowerShell** open cheyandi.
2. Ee command type cheyandi. `C:\Users\MEE-NAME\Downloads\ssh-key.key` ki badulu mee key file path, `IP` ki badulu mee public IP pettandi:
   ```
   ssh -i C:\Users\MEE-NAME\Downloads\ssh-key.key ubuntu@IP
   ```
3. "Are you sure…?" ani adigithe `yes` type cheyandi.
4. Futures reach avtundo test cheyandi:
   ```
   curl -s https://fapi.binance.com/fapi/v1/ping
   ```
   `{}` vaste perfect. Error vaste naku screenshot pampandi.

### B4. GitHub runner install cheyadam

1. GitHub repo lo **Settings → Actions → Runners → New self-hosted runner** ki vellandi.
2. **Linux** select cheyandi. Architecture:
   - Ampere server ayithe **ARM64**
   - Micro server ayithe **x64**
3. Akkada chupinche **Download** commands, taruvata **Configure** commands ni okkokkati copy chesi PowerShell (ssh) window lo paste chesi Enter kottandi.
   - Configure lo prathi question ki Enter kottandi (default values chalu).
4. Runner ni 24/7 run cheyadaniki service ga install cheyandi:
   ```
   sudo ./svc.sh install
   sudo ./svc.sh start
   ```
5. GitHub **Settings → Actions → Runners** lo mee runner **Idle** (green) ga kanipistundi.

### B5. Workflows ni mee server ki marchadam

1. **Settings → Secrets and variables → Actions** ki vellandi. **Variables** tab (Secrets pakkana) open cheyandi.
2. **New repository variable** click chesi: Name `RUNNER`, Value `self-hosted` → **Add variable**.
3. **Actions → Deep backtest → Run workflow** click cheyandi. 10–20 min padutundi.
4. Taruvata **Actions → Market scan → Run workflow** click cheyandi.
5. Scan log lo **`scanning futures…`** ani vaste futures data vastundi ✅. `using spot data` ani vaste futures inka block lo undi, screenshot pampandi.

**Safety (public repo + own server):** Settings → Actions → General → **Fork pull request workflows from outside collaborators** lo **Require approval for all external contributors** select cheyandi. Mee workflows pull requests tho run avvavu, idi extra safety.

**Server lekapothe:** `RUNNER` variable delete cheyandi. Workflows malli GitHub servers meeda spot data tho run avtayi.

## C. V2 lo emi marindi (viewers ki kuda cheppandi)

- **Entry:** signal candle close ayyaka **next candle open** daggara entry. Price 0.3R kanna dooram velthe setup **"Entry passed"** ga maarutundi.
- **Plan:**
  - TP1 (1R, V3 nundi; mundu 1.5R) daggara half close chesi, stop ni entry ki marchali.
  - TP2 (3R) daggara migatha half close.
  - Track record, backtest rendu ade plan follow chestayi.
- **NO TRADE:** target daari lo 2R lopala level unte setup ivvadu. "Filtered out" list lo enduku ivvalledo kanipistundi.
- **Position size:** fees, slippage kalipi mottham loss = mee risk % undela calculate avtundi.
- **12-month deep backtest (daily):**
  - Data ni in-sample, out-of-sample ani rendu bhagalu chestundi.
  - Rendu bhagallo profit vachina rule/timeframe matrame **Validated** avtundi.
  - Telegram, live record ki validated setups matrame velthayi.
- **Structure, liquidity sweep, MTF filters:** backtest lo improve chupiste matrame automatic ga ON avtayi.
- **Score** ranking matrame, win probability kaadu.
