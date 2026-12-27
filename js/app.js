(function () {
  "use strict";

  const state = {
    faresData: null,
    historyData: null,
    memoryData: null,
    dateFrom: "2027-03-07",
    dateTo: "2027-03-27",
    tripDays: 11,
    roomSplit: 2,
    discountPct: 10,
    discountMode: "base", // "base" (72% share) | "total"
    applyToPromo: false,
    excludeEsim: true,
    strictWindow: false,
    region: "ALL",
    search: "",
    sortBy: "worth",
    selectedCompare: new Set(),
    expandedRoutes: new Set(),
    computed: [],
  };

  const els = {
    lastUpdatedText: document.getElementById("lastUpdatedText"),
    statusBanner: document.getElementById("statusBanner"),
    refreshBtn: document.getElementById("refreshBtn"),
    dateFrom: document.getElementById("dateFrom"),
    dateTo: document.getElementById("dateTo"),
    tripDays: document.getElementById("tripDays"),
    tripDaysLabel: document.getElementById("tripDaysLabel"),
    roomSplit: document.getElementById("roomSplit"),
    discountPct: document.getElementById("discountPct"),
    discountPctLabel: document.getElementById("discountPctLabel"),
    discountMode: document.getElementById("discountMode"),
    applyToPromo: document.getElementById("applyToPromo"),
    excludeEsim: document.getElementById("excludeEsim"),
    strictWindow: document.getElementById("strictWindow"),
    regionTabs: document.getElementById("regionTabs"),
    searchInput: document.getElementById("searchInput"),
    sortSelect: document.getElementById("sortSelect"),
    chartSubtitle: document.getElementById("chartSubtitle"),
    costBreakdownChart: document.getElementById("costBreakdownChart"),
    routesGrid: document.getElementById("routesGrid"),
    visibleCount: document.getElementById("visibleCount"),
    kpiTopWorth: document.getElementById("kpiTopWorth"),
    kpiTopWorthMeta: document.getElementById("kpiTopWorthMeta"),
    kpiCheapestFlight: document.getElementById("kpiCheapestFlight"),
    kpiCheapestFlightMeta: document.getElementById("kpiCheapestFlightMeta"),
    kpiCheapestTrip: document.getElementById("kpiCheapestTrip"),
    kpiCheapestTripMeta: document.getElementById("kpiCheapestTripMeta"),
    kpiBiggestDrop: document.getElementById("kpiBiggestDrop"),
    kpiBiggestDropMeta: document.getElementById("kpiBiggestDropMeta"),
    historyRegionFilter: document.getElementById("historyRegionFilter"),
    historyChartWrap: document.getElementById("historyChartWrap"),
    historyTable: document.getElementById("historyTable"),
    playbookGrid: document.getElementById("playbookGrid"),
    budgetsGrid: document.getElementById("budgetsGrid"),
    hotelsTable: document.getElementById("hotelsTable"),
    compareBar: document.getElementById("compareBar"),
    compareCount: document.getElementById("compareCount"),
    compareChips: document.getElementById("compareChips"),
    clearCompareBtn: document.getElementById("clearCompareBtn"),
    openCompareModalBtn: document.getElementById("openCompareModalBtn"),
    compareModal: document.getElementById("compareModal"),
    compareModalBody: document.getElementById("compareModalBody"),
    detailModal: document.getElementById("detailModal"),
    detailModalTitle: document.getElementById("detailModalTitle"),
    detailModalBody: document.getElementById("detailModalBody"),
    logModal: document.getElementById("logModal"),
    openLogModalBtn: document.getElementById("openLogModalBtn"),
    logRouteCode: document.getElementById("logRouteCode"),
    logFareForm: document.getElementById("logFareForm"),
  };

  function fmtSGD(num) {
    return "SGD " + Math.round(num).toLocaleString("en-SG");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showBanner(msg, type = "info") {
    els.statusBanner.textContent = msg;
    els.statusBanner.className = "status-banner " + type;
    clearTimeout(showBanner._t);
    showBanner._t = setTimeout(() => {
      els.statusBanner.classList.add("hidden");
    }, 6500);
  }

  async function loadAllData() {
    const bust = "?t=" + Date.now();
    const [fares, history, memory] = await Promise.all([
      fetch("data/fares.json" + bust).then((r) => r.json()),
      fetch("data/history.json" + bust).then((r) => r.json()),
      fetch("data/memory.json" + bust).then((r) => r.json()),
    ]);
    state.faresData = fares;
    state.historyData = history;
    state.memoryData = memory;

    const dt = new Date(fares.lastUpdated);
    const label = isNaN(dt)
      ? fares.lastUpdated
      : dt.toLocaleString("en-SG", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        });
    els.lastUpdatedText.textContent = `Updated ${label} (${fares.updaterMode === "live_feed" ? "Live" : "PDF Seed"})`;

    populateLogSelect();
    renderMemoryTab();
    recalculateAndRender();
    renderHistoryTab();
  }

  function computeRouteMetrics(route) {
    const days = state.tripDays;
    const nights = Math.max(days - 1, 9);
    const baseShare = state.memoryData?.studentPrivileges?.typicalBaseFareShare ?? 0.72;
    const eligible = !route.isPromoLikely || state.applyToPromo;

    const listedFare = route.publicFareSGD;
    const rawDiscount = eligible
      ? state.discountMode === "base"
        ? listedFare * baseShare * (state.discountPct / 100)
        : listedFare * (state.discountPct / 100)
      : 0;
    const studentFare = Math.round(listedFare - rawDiscount);
    const studentSaving = Math.round(rawDiscount);

    // Room splitting logic matching PDF (triple rooms ~15% higher than twin, divided by 3)
    let hotelPerNightPerPax = route.hotelPerRoomSGD;
    if (state.roomSplit === 2) {
      hotelPerNightPerPax = route.hotelPerRoomSGD / 2;
    } else if (state.roomSplit === 3) {
      hotelPerNightPerPax = (route.hotelPerRoomSGD * 1.15) / 3;
    }
    const hotelTotal = Math.round(hotelPerNightPerPax * nights);

    const railTotal = Math.round(route.trainSideTripsSGD);
    const foodTotal = Math.round(route.foodPerDaySGD * days);
    const transportFactor = state.roomSplit === 3 ? 0.82 : state.roomSplit === 2 ? 0.92 : 1;
    const transportTotal = Math.round(route.localTransportPerDaySGD * days * transportFactor);
    const attractionsTotal = Math.round(route.attractionsTotalSGD);
    const insuranceFees = Math.round(route.insuranceBaseSGD + Math.max(0, days - 10) * 1.5);
    const shoppingTotal = Math.round(route.shoppingDefaultSGD * (days / 11));
    const esimTotal = state.excludeEsim ? 0 : Math.round(route.esimCostSGD);
    const groundTotal = foodTotal + transportTotal + attractionsTotal + insuranceFees + shoppingTotal + esimTotal;

    const upfrontTotal = studentFare + hotelTotal + railTotal;
    const allInTotal = upfrontTotal + groundTotal;
    const dropVsDec20 = route.dec20FareSGD - listedFare; // positive means cheaper

    // Window match check
    const dep = route.sampleDepartDate;
    const ret = route.sampleReturnDate;
    const inWindow = dep >= state.dateFrom && ret <= state.dateTo;

    // Historical series for sparkline
    const series = (state.historyData?.snapshots || [])
      .map((s) => ({ date: s.date, price: s.fares?.[route.code] }))
      .filter((p) => typeof p.price === "number");

    return {
      ...route,
      listedFare,
      studentFare,
      studentSaving,
      discountApplied: eligible,
      nights,
      hotelTotal,
      railTotal,
      foodTotal,
      transportTotal,
      attractionsTotal,
      insuranceFees,
      shoppingTotal,
      esimTotal,
      groundTotal,
      upfrontTotal,
      allInTotal,
      costPerDay: Math.round(allInTotal / days),
      dropVsDec20,
      inWindow,
      series,
    };
  }

  function computeWorthScores(items) {
    if (!items.length) return items;
    const minAllIn = Math.min(...items.map((x) => x.allInTotal));
    const maxAllIn = Math.max(...items.map((x) => x.allInTotal));
    const minFlight = Math.min(...items.map((x) => x.studentFare));
    const maxFlight = Math.max(...items.map((x) => x.studentFare));

    return items.map((item) => {
      const allInNorm = maxAllIn === minAllIn ? 1 : 1 - (item.allInTotal - minAllIn) / (maxAllIn - minAllIn);
      const flightNorm = maxFlight === minFlight ? 1 : 1 - (item.studentFare - minFlight) / (maxFlight - minFlight);
      const durNorm = Math.max(0, Math.min(1, 1 - (item.durationHours - 2) / 5));
      const dropBonus = Math.max(-5, Math.min(8, item.dropVsDec20 / 15));
      const experienceNorm = Math.min(1, (item.valueBonus || 10) / 18);

      // Weighted score out of 100
      const raw = allInNorm * 40 + flightNorm * 24 + experienceNorm * 22 + durNorm * 8 + dropBonus + 6;
      const worthScore = Math.max(40, Math.min(99, Math.round(raw)));
      return { ...item, worthScore };
    });
  }

  function getBookingDates(route) {
    const start = new Date(state.dateFrom + "T00:00:00");
    const end = new Date(state.dateTo + "T00:00:00");
    let dep = new Date((route.sampleDepartDate || state.dateFrom) + "T00:00:00");
    if (isNaN(dep) || dep < start || dep > end) {
      dep = new Date(start);
    }
    let ret = new Date(dep);
    ret.setDate(ret.getDate() + (state.tripDays - 1));
    if (ret > end && end > start) {
      ret = new Date(end);
      dep = new Date(ret);
      dep.setDate(dep.getDate() - (state.tripDays - 1));
    }
    const iso = (d) => d.toISOString().slice(0, 10);
    return { dep: iso(dep), ret: iso(ret) };
  }

  function encodeTfsLeg(dateStr, fromCode, toCode, airlineCode) {
    const enc = (s) => Array.from(new TextEncoder().encode(s));
    const dateBytes = enc(dateStr);
    const fromBytes = enc(fromCode.toUpperCase());
    const toBytes = enc(toCode.toUpperCase());
    const body = [
      0x12, dateBytes.length, ...dateBytes,
      0x28, 0x00, // max_stops = 0 (non-stop)
    ];
    if (airlineCode && /^[A-Z0-9]{2}$/i.test(airlineCode)) {
      const alBytes = enc(airlineCode.toUpperCase());
      body.push(0x32, alBytes.length, ...alBytes);
    }
    body.push(
      0x6a, fromBytes.length + 2, 0x12, fromBytes.length, ...fromBytes,
      0x72, toBytes.length + 2, 0x12, toBytes.length, ...toBytes
    );
    return [0x1a, body.length, ...body];
  }

  function buildDirectFlightsUrl(fromCode, toCode, depDate, retDate, airlineCode) {
    const bytes = [
      ...encodeTfsLeg(depDate, fromCode, toCode, airlineCode),
      ...encodeTfsLeg(retDate, toCode, fromCode, airlineCode),
      0x42, 0x01, 0x01, // 1 adult
      0x48, 0x01,       // Economy
      0x98, 0x01, 0x01, // Round-trip
    ];
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const tfs = encodeURIComponent(btoa(binary));
    return `https://www.google.com/travel/flights/search?tfs=${tfs}&hl=en&curr=SGD`;
  }

  function googleFlightsUrl(route, airlineCode = "SQ", customDep = "", customRet = "") {
    const pair = customDep && customRet ? { dep: customDep, ret: customRet } : getBookingDates(route);
    return buildDirectFlightsUrl("SIN", route.code, pair.dep, pair.ret, airlineCode);
  }

  function siaUrl() {
    return "https://www.singaporeair.com/en_UK/sg/plan-travel/promotions/student-privileges/";
  }

  function buildSparkline(series, color) {
    if (!series || series.length < 2) return "";
    const w = 110;
    const h = 28;
    const vals = series.map((p) => p.price);
    const min = Math.min(...vals) - 10;
    const max = Math.max(...vals) + 10;
    const pts = series
      .map((p, idx) => {
        const x = (idx / (series.length - 1)) * (w - 8) + 4;
        const y = h - 4 - ((p.price - min) / (max - min || 1)) * (h - 8);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
    const last = pts.split(" ").pop().split(",");
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-label="Price trend">
      <polyline fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
      <circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${color}" />
    </svg>`;
  }

  function recalculateAndRender() {
    if (!state.faresData) return;

    const allComputed = computeWorthScores(state.faresData.routes.map(computeRouteMetrics));
    state.computed = allComputed;

    // Update KPI cards from ALL routes (so user sees global winner even when filtering)
    const byWorth = [...allComputed].sort((a, b) => b.worthScore - a.worthScore);
    const byFlight = [...allComputed].sort((a, b) => a.studentFare - b.studentFare);
    const byAllIn = [...allComputed].sort((a, b) => a.allInTotal - b.allInTotal);
    const byDrop = [...allComputed].sort((a, b) => b.dropVsDec20 - a.dropVsDec20);

    if (byWorth[0]) {
      els.kpiTopWorth.textContent = `${byWorth[0].city} (${byWorth[0].code})`;
      els.kpiTopWorthMeta.textContent = `Score ${byWorth[0].worthScore}/100 · ${fmtSGD(byWorth[0].studentFare)} flight · ${fmtSGD(byWorth[0].allInTotal)} all-in`;
    }
    if (byFlight[0]) {
      els.kpiCheapestFlight.textContent = `${fmtSGD(byFlight[0].studentFare)}`;
      els.kpiCheapestFlightMeta.textContent = `${byFlight[0].city} (${byFlight[0].code}) · listed ${fmtSGD(byFlight[0].listedFare)}`;
    }
    if (byAllIn[0]) {
      els.kpiCheapestTrip.textContent = `${fmtSGD(byAllIn[0].allInTotal)}`;
      els.kpiCheapestTripMeta.textContent = `${byAllIn[0].city} (${byAllIn[0].code}) · ${fmtSGD(byAllIn[0].costPerDay)}/day`;
    }
    if (byDrop[0]) {
      const sign = byDrop[0].dropVsDec20 >= 0 ? "↓" : "↑";
      els.kpiBiggestDrop.textContent = `${sign} ${fmtSGD(Math.abs(byDrop[0].dropVsDec20))}`;
      els.kpiBiggestDropMeta.textContent = `${byDrop[0].city} (${byDrop[0].code}) vs Dec 20`;
    }

    // Apply filters
    let filtered = allComputed.filter((r) => {
      if (state.region !== "ALL" && r.region !== state.region) return false;
      if (state.strictWindow && !r.inWindow) return false;
      if (state.search) {
        const hay = `${r.city} ${r.code} ${r.country} ${r.flightNumbers.join(" ")} ${r.sideTrips.join(" ")} ${r.neighborhoods}`.toLowerCase();
        if (!hay.includes(state.search)) return false;
      }
      return true;
    });

    // Apply sort
    const sorters = {
      worth: (a, b) => b.worthScore - a.worthScore,
      studentFare: (a, b) => a.studentFare - b.studentFare,
      allIn: (a, b) => a.allInTotal - b.allInTotal,
      upfront: (a, b) => a.upfrontTotal - b.upfrontTotal,
      drop: (a, b) => b.dropVsDec20 - a.dropVsDec20,
      duration: (a, b) => a.durationHours - b.durationHours,
    };
    filtered.sort(sorters[state.sortBy] || sorters.worth);

    els.visibleCount.textContent = String(filtered.length);
    els.chartSubtitle.textContent = `${state.tripDays} days · ${
      state.roomSplit === 1 ? "Solo room" : `Split ${state.roomSplit} ways`
    } · ${state.excludeEsim ? "Excl. eSIM" : "Incl. eSIM"} · ${state.discountPct}% student${
      state.discountMode === "base" ? " (base)" : " (total)"
    }`;

    renderBreakdownChart(filtered);
    renderRouteCards(filtered);
    renderCompareBar();
  }

  function renderBreakdownChart(items) {
    if (!items.length) {
      els.costBreakdownChart.innerHTML = `<p class="hint-text">No routes match your current filter.</p>`;
      return;
    }
    const maxVal = Math.max(...items.map((x) => x.allInTotal), 1);
    els.costBreakdownChart.innerHTML = items
      .map((r) => {
        const pF = (r.studentFare / maxVal) * 100;
        const pH = (r.hotelTotal / maxVal) * 100;
        const pR = (r.railTotal / maxVal) * 100;
        const pG = (r.groundTotal / maxVal) * 100;
        return `<div class="bar-row">
          <div class="bar-label" title="${escapeHtml(r.city)}">${escapeHtml(r.city)} <small>${r.code}</small></div>
          <div class="bar-track" title="Flight ${fmtSGD(r.studentFare)} | Hotel ${fmtSGD(r.hotelTotal)} | Rail ${fmtSGD(r.railTotal)} | Ground ${fmtSGD(r.groundTotal)}">
            <div class="bar-seg sw-flight" style="width:${pF.toFixed(1)}%"></div>
            <div class="bar-seg sw-hotel" style="width:${pH.toFixed(1)}%"></div>
            <div class="bar-seg sw-rail" style="width:${pR.toFixed(1)}%"></div>
            <div class="bar-seg sw-ground" style="width:${pG.toFixed(1)}%"></div>
          </div>
          <div class="bar-total">${fmtSGD(r.allInTotal)}</div>
        </div>`;
      })
      .join("");
  }

  function sourceTagHtml(route) {
    if (route.source === "live_feed" || route.source === "manual_live") {
      return `<span class="tag tag-live">${escapeHtml(route.sourceLabel)}</span>`;
    }
    if (route.source === "estimated") {
      return `<span class="tag tag-est">${escapeHtml(route.sourceLabel)}</span>`;
    }
    return `<span class="tag tag-pdf">${escapeHtml(route.sourceLabel)}</span>`;
  }

  function buildAirlineCompareHtml(r) {
    const rawAirlines = Array.isArray(r.airlines) && r.airlines.length ? r.airlines : [
      {
        airline: "Singapore Airlines",
        code: "SQ",
        isSQ: true,
        isLCC: false,
        priceSGD: r.listedFare,
        departTime: "",
        arrivalTime: "",
        durationLabel: r.durationLabel,
        departDate: r.sampleDepartDate,
        returnDate: r.sampleReturnDate,
      },
    ];

    const normalized = rawAirlines
      .map((a) => {
        const displayPrice = a.isSQ ? r.studentFare : a.priceSGD;
        const diffVsSQStudent = displayPrice - r.studentFare;
        const diffVsSQListed = a.priceSGD - r.listedFare;
        return {
          ...a,
          displayPrice,
          diffVsSQStudent,
          diffVsSQListed,
        };
      })
      .sort((a, b) => a.displayPrice - b.displayPrice);

    const others = normalized.filter((a) => !a.isSQ);
    const cheapestOther = others[0] || null;
    const isExpanded = state.expandedRoutes.has(r.code);

    let stripHtml = "";
    if (cheapestOther) {
      const diff = cheapestOther.diffVsSQStudent;
      const diffClass = diff < 0 ? "diff-cheaper" : diff > 0 ? "diff-pricier" : "diff-even";
      const diffText =
        diff < 0
          ? `${fmtSGD(Math.abs(diff))} cheaper than SQ`
          : diff > 0
          ? `+${fmtSGD(diff)} vs SQ Student`
          : "Same as SQ Student";
      stripHtml = `<div class="alt-strip" data-toggle-expand="${r.code}" role="button" tabindex="0" aria-expanded="${isExpanded}">
        <div class="alt-strip-left">
          <span class="alt-strip-label">Cheapest Alt Airline (${others.length} other${others.length === 1 ? "" : "s"})</span>
          <span class="alt-strip-name">${escapeHtml(cheapestOther.airline)} · ${fmtSGD(cheapestOther.priceSGD)}${cheapestOther.isLCC ? ' <span class="mini-tag mini-lcc">LCC</span>' : ""}</span>
        </div>
        <div class="alt-strip-right">
          <span class="${diffClass}">${diffText}</span>
          <span class="expand-chevron">▼</span>
        </div>
      </div>`;
    } else {
      stripHtml = `<div class="alt-strip" data-toggle-expand="${r.code}" role="button" tabindex="0" aria-expanded="${isExpanded}">
        <div class="alt-strip-left">
          <span class="alt-strip-label">Airline Comparison</span>
          <span class="alt-strip-name">Only SQ non-stop found (${fmtSGD(r.studentFare)} Student)</span>
        </div>
        <div class="alt-strip-right">
          <span class="expand-chevron">▼</span>
        </div>
      </div>`;
    }

    if (!isExpanded) return stripHtml;

    const cheapestPrice = normalized[0]?.displayPrice ?? r.studentFare;
    const rowsHtml = normalized
      .map((a) => {
        const diff = a.diffVsSQStudent;
        const diffStr = a.isSQ
          ? "SQ Student Base"
          : diff < 0
          ? `↓ ${fmtSGD(Math.abs(diff))}`
          : diff > 0
          ? `↑ ${fmtSGD(diff)}`
          : "Even";
        const diffCls = a.isSQ ? "diff-even" : diff < 0 ? "diff-cheaper" : diff > 0 ? "diff-pricier" : "diff-even";
        const isCheapest = a.displayPrice === cheapestPrice;
        const timeStr = a.departTime && a.arrivalTime ? `${a.departTime}–${a.arrivalTime}` : "";
        const metaParts = [a.durationLabel, timeStr, a.departDate ? `${a.departDate} → ${a.returnDate}` : ""].filter(Boolean);

        const alCode = a.isSQ ? "SQ" : (a.code || "").replace(/[^A-Z0-9]/gi, "").slice(0, 2).toUpperCase();
        const alUrl = googleFlightsUrl(r, alCode, a.departDate, a.returnDate);

        return `<div class="airline-row ${a.isSQ ? "is-sq" : ""}">
          <div>
            <div class="airline-name">
              ${escapeHtml(a.airline)}
              ${a.isSQ ? '<span class="mini-tag mini-sq">SQ Student</span>' : ""}
              ${a.isLCC ? '<span class="mini-tag mini-lcc">LCC · Bag extra</span>' : ""}
              ${isCheapest && !a.isSQ ? '<span class="mini-tag mini-best">Lowest</span>' : ""}
              ${isCheapest && a.isSQ ? '<span class="mini-tag mini-best">Lowest w/ Disc.</span>' : ""}
            </div>
            <div class="airline-sub">${escapeHtml(metaParts.join(" · "))}${a.isSQ ? ` · Listed ${fmtSGD(a.priceSGD)} · 40 kg` : ""} · <a href="${alUrl}" target="_blank" rel="noopener">Open Flights ↗</a></div>
          </div>
          <div class="airline-price">${fmtSGD(a.displayPrice)}</div>
          <div class="airline-diff ${diffCls}">${diffStr}</div>
        </div>`;
      })
      .join("");

    return `${stripHtml}
      <div class="airline-panel">
        <div class="airline-panel-header">
          <span>Airline (Non-Stop RT)</span>
          <span>Price &middot; vs SQ Student</span>
        </div>
        ${rowsHtml}
      </div>`;
  }

  function renderRouteCards(items) {
    if (!items.length) {
      els.routesGrid.innerHTML = `<div class="card"><p class="hint-text">No routes match your filters. Try turning off "Only flights inside date window" or clearing the search box.</p></div>`;
      return;
    }

    els.routesGrid.innerHTML = items
      .map((r, idx) => {
        const isTop = idx === 0;
        const isExpanded = state.expandedRoutes.has(r.code);
        const dropHtml =
          r.dropVsDec20 > 0
            ? `<span class="tag tag-drop">↓ ${fmtSGD(r.dropVsDec20)} vs Dec 20</span>`
            : r.dropVsDec20 < 0
            ? `<span class="tag tag-up">↑ ${fmtSGD(Math.abs(r.dropVsDec20))} vs Dec 20</span>`
            : `<span class="tag">Flat vs Dec 20</span>`;
        const promoTag = r.isPromoLikely
          ? `<span class="tag tag-promo">${
              state.applyToPromo ? "Promo (disc. forced)" : "Promo bucket (no 10%)"
            }</span>`
          : "";
        const trendColor = r.dropVsDec20 >= 0 ? "#34d399" : "#fb7185";
        const checked = state.selectedCompare.has(r.code) ? "checked" : "";

        return `<article class="route-card ${isTop ? "rank-top" : ""} ${isExpanded ? "expanded" : ""}">
          <div class="route-top">
            <div class="route-identity">
              <div class="rank-num">#${idx + 1}</div>
              <div>
                <div class="route-title">${escapeHtml(r.city)}<span class="route-code">${r.code}</span></div>
                <div class="route-sub">${r.flightNumbers.join(" / ")} · ${r.durationLabel} non-stop</div>
              </div>
            </div>
            <div class="worth-badge">
              <span class="worth-score">${r.worthScore}</span>
              <div class="worth-label">Worth / 100</div>
            </div>
          </div>

          <div class="badges-row">
            <span class="tag ${r.region === "China" ? "tag-china" : "tag-vietnam"}">${r.region}</span>
            ${sourceTagHtml(r)}
            ${dropHtml}
            ${promoTag}
          </div>

          <div class="price-grid">
            <div class="price-cell">
              <div class="p-label">Student RT</div>
              <div class="p-value gold">${fmtSGD(r.studentFare)}</div>
              <div class="p-sub">${r.discountApplied ? `Save ${fmtSGD(r.studentSaving)} off ${fmtSGD(r.listedFare)}` : `Listed ${fmtSGD(r.listedFare)}`}</div>
            </div>
            <div class="price-cell">
              <div class="p-label">Upfront</div>
              <div class="p-value">${fmtSGD(r.upfrontTotal)}</div>
              <div class="p-sub">Flight+Hotel+Rail</div>
            </div>
            <div class="price-cell">
              <div class="p-label">All-In (${state.tripDays}d)</div>
              <div class="p-value">${fmtSGD(r.allInTotal)}</div>
              <div class="p-sub">${fmtSGD(r.costPerDay)} / day</div>
            </div>
          </div>

          ${buildAirlineCompareHtml(r)}

          <div class="spark-row">
            <span>Trend (${r.series.length} snapshots):</span>
            ${buildSparkline(r.series, trendColor)}
          </div>

          <div class="verdict-text">${escapeHtml(r.verdict)}</div>

          <div class="route-meta">
            <div><strong>Weather (Mar):</strong> ${escapeHtml(r.weatherMarch)}</div>
            <div><strong>Side trips:</strong> ${escapeHtml(r.sideTrips.slice(0, 2).join(" · "))}</div>
          </div>

          <div class="route-actions">
            <div class="action-links">
              <a class="btn btn-secondary btn-sm" href="${googleFlightsUrl(r)}" target="_blank" rel="noopener">Google Flights ↗</a>
              <a class="btn btn-secondary btn-sm" href="${siaUrl()}" target="_blank" rel="noopener">SIA Student ↗</a>
              <button type="button" class="btn btn-secondary btn-sm" data-detail="${r.code}">Breakdown</button>
            </div>
            <label class="compare-check">
              <input type="checkbox" data-compare="${r.code}" ${checked} />
              <span>Compare</span>
            </label>
          </div>
        </article>`;
      })
      .join("");
  }

  function renderCompareBar() {
    const codes = Array.from(state.selectedCompare);
    if (!codes.length) {
      els.compareBar.classList.add("hidden");
      return;
    }
    els.compareBar.classList.remove("hidden");
    els.compareCount.textContent = `${codes.length} selected (max 4)`;
    els.compareChips.innerHTML = codes.map((c) => `<span class="chip">${c}</span>`).join("");
  }

  function openCompareModal() {
    const codes = Array.from(state.selectedCompare);
    const items = codes.map((c) => state.computed.find((r) => r.code === c)).filter(Boolean);
    if (items.length < 2) {
      showBanner("Select at least 2 destinations to compare side-by-side.", "info");
      return;
    }
    const rows = [
      ["Worth Score", (r) => `<strong>${r.worthScore} / 100</strong>`],
      ["Public Listed RT", (r) => fmtSGD(r.listedFare)],
      ["Est. Student RT", (r) => `<strong>${fmtSGD(r.studentFare)}</strong>${r.discountApplied ? ` (-${fmtSGD(r.studentSaving)})` : " (promo)"}`],
      ["vs Dec 20 Check", (r) => (r.dropVsDec20 >= 0 ? `↓ ${fmtSGD(r.dropVsDec20)}` : `↑ ${fmtSGD(Math.abs(r.dropVsDec20))}`)],
      [`Hotels (${state.tripDays - 1}n, ÷${state.roomSplit})`, (r) => `${fmtSGD(r.hotelTotal)} <small>(${r.hotelRangeLabel}/rm)</small>`],
      ["Rail / Side Trips", (r) => fmtSGD(r.railTotal)],
      ["Food + Attractions + Local", (r) => fmtSGD(r.groundTotal)],
      ["Upfront (Flight+Hotel+Rail)", (r) => `<strong>${fmtSGD(r.upfrontTotal)}</strong>`],
      [`All-In Total (${state.tripDays} days)`, (r) => `<strong>${fmtSGD(r.allInTotal)}</strong> (${fmtSGD(r.costPerDay)}/day)`],
      ["Flight Duration", (r) => `${r.durationLabel} (${r.flightNumbers[0]})`],
      ["March Weather", (r) => escapeHtml(r.weatherMarch)],
      ["Key Side Trips", (r) => escapeHtml(r.sideTrips.join(", "))],
      ["Best Area", (r) => escapeHtml(r.neighborhoods)],
    ];

    els.compareModalBody.innerHTML = `<table class="data-table">
      <thead>
        <tr>
          <th>Metric</th>
          ${items.map((r) => `<th>${escapeHtml(r.city)} (${r.code})</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            ([label, fn]) =>
              `<tr><td><strong>${label}</strong></td>${items.map((r) => `<td>${fn(r)}</td>`).join("")}</tr>`
          )
          .join("")}
      </tbody>
    </table>`;
    els.compareModal.classList.remove("hidden");
  }

  function openDetailModal(code) {
    const r = state.computed.find((x) => x.code === code);
    if (!r) return;
    els.detailModalTitle.textContent = `${r.city} (${r.code}) — ${state.tripDays}-Day Breakdown`;
    els.detailModalBody.innerHTML = `
      <p class="card-desc">${escapeHtml(r.airportName)} · ${escapeHtml(r.sampleTimes)}</p>
      <div class="detail-grid">
        <div class="detail-box"><div class="k">Student Flight RT</div><div class="v">${fmtSGD(r.studentFare)}</div></div>
        <div class="detail-box"><div class="k">Hotels (${r.nights}n, ${state.roomSplit === 1 ? "Solo" : `÷${state.roomSplit}`})</div><div class="v">${fmtSGD(r.hotelTotal)}</div></div>
        <div class="detail-box"><div class="k">Rail / Side Trips</div><div class="v">${fmtSGD(r.railTotal)}</div></div>
        <div class="detail-box"><div class="k">Food &amp; Drinks</div><div class="v">${fmtSGD(r.foodTotal)}</div></div>
        <div class="detail-box"><div class="k">Attractions</div><div class="v">${fmtSGD(r.attractionsTotal)}</div></div>
        <div class="detail-box"><div class="k">Metro / Didi / Grab</div><div class="v">${fmtSGD(r.transportTotal)}</div></div>
        <div class="detail-box"><div class="k">Insurance &amp; Fees</div><div class="v">${fmtSGD(r.insuranceFees)}</div></div>
        <div class="detail-box"><div class="k">Shopping Buffer</div><div class="v">${fmtSGD(r.shoppingTotal)}</div></div>
      </div>
      <div class="memory-note">
        <strong>All-In Total:</strong> ${fmtSGD(r.allInTotal)} (${fmtSGD(r.costPerDay)}/day) ·
        <strong>Upfront Booking:</strong> ${fmtSGD(r.upfrontTotal)} ·
        <strong>eSIM:</strong> ${state.excludeEsim ? "Excluded (per PDF)" : fmtSGD(r.esimTotal)}
      </div>
      <p class="card-desc"><strong>KrisFlyer Student Perks:</strong> 40 kg checked baggage + 1 complimentary first date change (fare difference applies).</p>
      <p class="card-desc" style="margin-top:6px;"><strong>Note:</strong> ${escapeHtml(r.bestWindowNote)}</p>
      <div class="form-actions" style="margin-top:14px;">
        <a class="btn btn-secondary" href="${googleFlightsUrl(r)}" target="_blank" rel="noopener">Check Google Flights ↗</a>
        <a class="btn btn-primary" href="${siaUrl()}" target="_blank" rel="noopener">Book on SIA Student Portal ↗</a>
      </div>
    `;
    els.detailModal.classList.remove("hidden");
  }

  function renderHistoryTab() {
    const snapshots = state.historyData?.snapshots || [];
    const filterRegion = els.historyRegionFilter.value || "ALL";
    const routes = (state.faresData?.routes || []).filter(
      (r) => filterRegion === "ALL" || r.region === filterRegion
    );

    if (snapshots.length >= 2) {
      const palette = ["#f0b323", "#38bdf8", "#34d399", "#a78bfa", "#fb7185", "#fbbf24", "#60a5fa", "#4ade80", "#f472b6", "#2dd4bf", "#c084fc"];
      const w = 780;
      const h = 250;
      const padL = 52;
      const padR = 24;
      const padT = 20;
      const padB = 34;

      const allPrices = [];
      routes.forEach((r) => snapshots.forEach((s) => {
        if (typeof s.fares?.[r.code] === "number") allPrices.push(s.fares[r.code]);
      }));
      const minP = Math.floor((Math.min(...allPrices) - 30) / 50) * 50;
      const maxP = Math.ceil((Math.max(...allPrices) + 30) / 50) * 50;

      const xPos = (idx) => padL + (idx / Math.max(snapshots.length - 1, 1)) * (w - padL - padR);
      const yPos = (val) => h - padB - ((val - minP) / (maxP - minP || 1)) * (h - padT - padB);

      const gridLines = [];
      for (let v = minP; v <= maxP; v += 100) {
        const y = yPos(v);
        gridLines.push(`<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(148,178,224,0.14)" stroke-dasharray="4 4" />
          <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#9ab0ce">${v}</text>`);
      }

      const xLabels = snapshots
        .map((s, i) => `<text x="${xPos(i)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#9ab0ce">${s.date}</text>`)
        .join("");

      const lines = routes
        .slice(0, 6)
        .map((r, ri) => {
          const color = palette[ri % palette.length];
          const pts = snapshots
            .map((s, i) => (typeof s.fares?.[r.code] === "number" ? `${xPos(i).toFixed(1)},${yPos(s.fares[r.code]).toFixed(1)}` : null))
            .filter(Boolean)
            .join(" ");
          return `<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" points="${pts}" />`;
        })
        .join("");

      const legend = routes
        .slice(0, 6)
        .map((r, ri) => `<span style="display:inline-flex;align-items:center;gap:5px;margin-right:12px;font-size:0.76rem;color:#cbd5e1;">
          <i style="width:10px;height:3px;background:${palette[ri % palette.length]};display:inline-block;"></i>${r.code} (${r.city})
        </span>`)
        .join("");

      els.historyChartWrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-height:260px;">
        ${gridLines.join("")}
        ${xLabels}
        ${lines}
      </svg>
      <div style="margin-top:8px;">${legend}</div>`;
    }

    els.historyTable.innerHTML = `<thead>
      <tr>
        <th>Route</th>
        <th>Region</th>
        ${snapshots.map((s) => `<th class="num">${escapeHtml(s.label || s.date)}</th>`).join("")}
        <th class="num">Net Change</th>
      </tr>
    </thead>
    <tbody>
      ${routes
        .map((r) => {
          const first = snapshots[0]?.fares?.[r.code];
          const last = snapshots[snapshots.length - 1]?.fares?.[r.code];
          const diff = typeof first === "number" && typeof last === "number" ? last - first : 0;
          const diffHtml =
            diff < 0
              ? `<span style="color:var(--accent-green);font-weight:700;">↓ ${fmtSGD(Math.abs(diff))}</span>`
              : diff > 0
              ? `<span style="color:var(--accent-red);font-weight:700;">↑ ${fmtSGD(diff)}</span>`
              : `<span style="color:var(--text-dim);">—</span>`;
          return `<tr>
            <td><strong>${escapeHtml(r.city)}</strong> (${r.code})</td>
            <td>${r.region}</td>
            ${snapshots.map((s) => `<td class="num">${typeof s.fares?.[r.code] === "number" ? fmtSGD(s.fares[r.code]) : "—"}</td>`).join("")}
            <td class="num">${diffHtml}</td>
          </tr>`;
        })
        .join("")}
    </tbody>`;
  }

  function renderMemoryTab() {
    const m = state.memoryData;
    if (!m) return;

    els.playbookGrid.innerHTML = (m.routingPlaybook || [])
      .map(
        (item) => `<article class="playbook-card">
          <h3>${escapeHtml(item.title)}</h3>
          <span class="playbook-impact">${escapeHtml(item.impact)}</span>
          <p class="card-desc">${escapeHtml(item.detail)}</p>
        </article>`
      )
      .join("");

    els.budgetsGrid.innerHTML = (m.referenceBudgets || [])
      .map(
        (b) => `<article class="budget-card">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
            <h3>${escapeHtml(b.title)}</h3>
            <span class="tag tag-pdf">${escapeHtml(b.badge)}</span>
          </div>
          <p class="card-desc" style="margin-top:6px;"><strong>Flight:</strong> ${escapeHtml(b.flight)}</p>
          <p class="card-desc"><strong>Trains:</strong> ${escapeHtml(b.trains)}</p>
          <div class="budget-kv">
            <div class="budget-col">
              <h4>Split 2 Ways (Twin)</h4>
              <div>Hotels: ${escapeHtml(b.split2.hotels)}</div>
              <div>Upfront: <strong>${escapeHtml(b.split2.upfront)}</strong></div>
              <div>All-In: <strong>${escapeHtml(b.split2.allIn)}</strong></div>
            </div>
            <div class="budget-col">
              <h4>Split 3 Ways (Triple)</h4>
              <div>Hotels: ${escapeHtml(b.split3.hotels)}</div>
              <div>Upfront: <strong>${escapeHtml(b.split3.upfront)}</strong></div>
              <div>All-In: <strong>${escapeHtml(b.split3.allIn)}</strong></div>
            </div>
          </div>
          <p class="card-desc" style="margin-top:8px;">${escapeHtml(b.note)}</p>
        </article>`
      )
      .join("");

    els.hotelsTable.innerHTML = `<thead>
      <tr>
        <th>Hotel (Trip.com Verified)</th>
        <th>Area &amp; Metro</th>
        <th>Rooms (2–3 Pax)</th>
        <th>Est. Rate / Room</th>
        <th>Laundry &amp; Perks</th>
      </tr>
    </thead>
    <tbody>
      ${(m.beijingHotels || [])
        .map(
          (h) => `<tr>
            <td><strong>${escapeHtml(h.name)}</strong></td>
            <td>${escapeHtml(h.area)}<br><small style="color:var(--text-dim);">${escapeHtml(h.metro)}</small></td>
            <td>${escapeHtml(h.rooms)}</td>
            <td style="white-space:nowrap;"><strong>${escapeHtml(h.ratePerRoom)}</strong></td>
            <td>${escapeHtml(h.perks)}</td>
          </tr>`
        )
        .join("")}
    </tbody>`;
  }

  function populateLogSelect() {
    if (!state.faresData) return;
    els.logRouteCode.innerHTML = state.faresData.routes
      .map((r) => `<option value="${r.code}">${escapeHtml(r.city)} (${r.code}) — current ${fmtSGD(r.publicFareSGD)}</option>`)
      .join("");
  }

  function wireEvents() {
    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      });
    });

    els.dateFrom.addEventListener("change", () => {
      state.dateFrom = els.dateFrom.value;
      recalculateAndRender();
    });
    els.dateTo.addEventListener("change", () => {
      state.dateTo = els.dateTo.value;
      recalculateAndRender();
    });
    els.tripDays.addEventListener("input", () => {
      state.tripDays = Number(els.tripDays.value);
      els.tripDaysLabel.textContent = `${state.tripDays} days (${state.tripDays - 1} nights)`;
      recalculateAndRender();
    });
    els.discountPct.addEventListener("input", () => {
      state.discountPct = Number(els.discountPct.value);
      els.discountPctLabel.textContent = `${state.discountPct}%`;
      recalculateAndRender();
    });
    els.discountMode.addEventListener("change", () => {
      state.discountMode = els.discountMode.value;
      recalculateAndRender();
    });
    els.applyToPromo.addEventListener("change", () => {
      state.applyToPromo = els.applyToPromo.checked;
      recalculateAndRender();
    });
    els.excludeEsim.addEventListener("change", () => {
      state.excludeEsim = els.excludeEsim.checked;
      recalculateAndRender();
    });
    els.strictWindow.addEventListener("change", () => {
      state.strictWindow = els.strictWindow.checked;
      recalculateAndRender();
    });
    els.searchInput.addEventListener("input", () => {
      state.search = els.searchInput.value.trim().toLowerCase();
      recalculateAndRender();
    });
    els.sortSelect.addEventListener("change", () => {
      state.sortBy = els.sortSelect.value;
      recalculateAndRender();
    });
    els.historyRegionFilter.addEventListener("change", renderHistoryTab);

    els.roomSplit.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-split]");
      if (!btn) return;
      state.roomSplit = Number(btn.dataset.split);
      els.roomSplit.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      recalculateAndRender();
    });

    els.regionTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-region]");
      if (!btn) return;
      state.region = btn.dataset.region;
      els.regionTabs.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      recalculateAndRender();
    });

    // Delegated card actions
    els.routesGrid.addEventListener("click", (e) => {
      const expand = e.target.closest("[data-toggle-expand]");
      if (expand) {
        const code = expand.dataset.toggleExpand;
        if (state.expandedRoutes.has(code)) {
          state.expandedRoutes.delete(code);
        } else {
          state.expandedRoutes.add(code);
        }
        recalculateAndRender();
        return;
      }
      const det = e.target.closest("[data-detail]");
      if (det) openDetailModal(det.dataset.detail);
    });
    els.routesGrid.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const expand = e.target.closest("[data-toggle-expand]");
      if (!expand) return;
      e.preventDefault();
      const code = expand.dataset.toggleExpand;
      if (state.expandedRoutes.has(code)) {
        state.expandedRoutes.delete(code);
      } else {
        state.expandedRoutes.add(code);
      }
      recalculateAndRender();
    });
    els.routesGrid.addEventListener("change", (e) => {
      const cb = e.target.closest("input[data-compare]");
      if (!cb) return;
      const code = cb.dataset.compare;
      if (cb.checked) {
        if (state.selectedCompare.size >= 4) {
          cb.checked = false;
          showBanner("You can compare up to 4 destinations side-by-side.", "info");
          return;
        }
        state.selectedCompare.add(code);
      } else {
        state.selectedCompare.delete(code);
      }
      renderCompareBar();
    });

    els.clearCompareBtn.addEventListener("click", () => {
      state.selectedCompare.clear();
      recalculateAndRender();
    });
    els.openCompareModalBtn.addEventListener("click", openCompareModal);

    // Modals close
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById(btn.dataset.close).classList.add("hidden");
      });
    });
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.classList.add("hidden");
      });
    });

    // Refresh button
    els.refreshBtn.addEventListener("click", async () => {
      els.refreshBtn.disabled = true;
      els.refreshBtn.textContent = "Updating...";
      try {
        const res = await fetch("/api/refresh", { method: "POST" });
        const json = await res.json();
        await loadAllData();
        showBanner(
          json.ok
            ? "Fare updater completed. " + (state.faresData?.notes || "")
            : "Updater error: " + (json.stderr || json.stdout),
          json.ok ? "success" : "error"
        );
      } catch (_err) {
        showBanner(
          "Static preview mode: run `py scripts\\serve.py` for one-click live refresh, or use Daily Automation.",
          "info"
        );
      } finally {
        els.refreshBtn.disabled = false;
        els.refreshBtn.innerHTML = `<span class="btn-icon">&#x21bb;</span> Update Fares`;
      }
    });

    // Manual Quote Logger
    els.openLogModalBtn.addEventListener("click", () => {
      els.logModal.classList.remove("hidden");
    });
    els.logFareForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = els.logRouteCode.value;
      const price = Number(document.getElementById("logPrice").value);
      const note = document.getElementById("logNote").value.trim();

      try {
        const res = await fetch("/api/log-fare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, price, note }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || data.stderr || "Save failed");
        els.logModal.classList.add("hidden");
        els.logFareForm.reset();
        await loadAllData();
        showBanner(`Saved live quote: ${code} = SGD ${price}`, "success");
      } catch (_err) {
        // Fallback: update in memory for current session
        const route = state.faresData?.routes?.find((r) => r.code === code);
        if (route) {
          route.publicFareSGD = price;
          route.source = "manual_live";
          route.sourceLabel = "Session Override";
          if (note) route.bestWindowNote = note;
          recalculateAndRender();
        }
        els.logModal.classList.add("hidden");
        showBanner(`Updated ${code} = SGD ${price} for this session. Run \`py scripts\\serve.py\` to persist to disk.`, "info");
      }
    });
  }

  wireEvents();
  loadAllData().catch((err) => {
    console.error(err);
    showBanner("Could not load JSON data. Serve via `py scripts\\serve.py` or a local HTTP server.", "error");
  });
})();
