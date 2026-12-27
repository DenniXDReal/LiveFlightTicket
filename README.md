# SIA Student Flight Tracker (China + Vietnam)

Automated daily tracker and comparison dashboard for **Singapore Airlines (SQ) non-stop** round-trip flights departing Singapore (`SIN`) for **10+ day trips** across:

- **Mainland China (9 airports):** Beijing Capital (`PEK`), Beijing Daxing (`PKX`), Chengdu (`TFU`), Hangzhou (`HGH`), Shenzhen (`SZX`), Shanghai (`PVG`), Guangzhou (`CAN`), Xiamen (`XMN`), Chongqing (`CKG`)
- **Vietnam (2 airports):** Ho Chi Minh City (`SGN`), Da Nang (`DAD`)

Built using your uploaded **SIA Student Fares** PDF as persistent memory (`data/memory.json`).

## Quick Start

1. Launch the local server (enables one-click **Update Fares** and **+ Log Live Quote** persistence):
   ```powershell
   cd C:\Users\denni\Downloads\LiveFlightTicket
   py scripts\serve.py
   ```
2. Open **http://localhost:8765** in your browser.

## Enable Daily Automated Updates

### Option A: Windows Task Scheduler (Local, 08:00 daily)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup_windows_task.ps1
```

### Option B: GitHub Actions (Free, 24/7 Cloud)
Push this folder to a GitHub repository and enable **GitHub Pages**. The workflow in `.github/workflows/daily-update.yml` automatically runs daily at `00:00 UTC` (`08:00 SGT`).

### Live Fare Feed Providers
`scripts/update_fares.py` preserves verified PDF/recorded fares safely unless a live provider is configured:
- **Zero-key Google Flights:** `py -m pip install fast-flights`
- **SerpApi Google Flights API:** set `$env:SERPAPI_KEY = "your_key"` (or GitHub repo secret `SERPAPI_KEY`)
- **Manual KrisFlyer Student check:** click **+ Log Live Quote** in the UI or run:
  ```powershell
  py scripts\update_fares.py --set PEK 420 --note "KrisFlyer Student portal"
  ```

## Key Features
- **KrisFlyer Student Discount Calculator:** Slider from **10%–20%** off either estimated **base fare (~72% of ticket)** or full listed price, plus promo-bucket toggle.
- **Date & Trip-Length Filtering:** Filter your travel window (default **Mar 7 – Mar 27, 2027**), minimum **10-day** trips up to 21 days, region tabs (China / Vietnam / All), search, and sorting.
- **Most Worth Ranking:** Compares student flight + split hotel nights (Solo / 2 Pax / 3 Pax) + bullet trains + on-the-ground expenses (excluding eSIM by default, matching your PDF).
- **Side-by-Side Comparison & History:** Compare up to 4 destinations side-by-side and track fare movement over time with SVG sparklines and charts.
- **PDF Memory Tab:** Full reference of your PDF budgets, 7 Trip.com Beijing hotels with free laundry, and smart routing hacks (e.g., fly `TFU` + rail to Chongqing instead of direct `CKG`).
