(function () {
  "use strict";

  const state = {
    faresData: null,
    historyData: null,
    memoryData: null,
    tripDays: 10,
    roomSplit: 2,
    discountPct: 10,
    discountMode: "base", // "base" (72% share) | "total"
    applyToPromo: false,
    excludeEsim: true,
    region: "ALL",
    pickRegion: "ALL",
    search: "",
    sortBy: "worth", // Default: Most Value -> Least Value!
    selectedCompare: new Set(),
    expandedRoutes: new Set(),
    computed: [],
  };

  const els = {
    lastUpdatedText: document.getElementById("lastUpdatedText"),
    statusBanner: document.getElementById("statusBanner"),
    refreshBtn: document.getElementById("refreshBtn"),
    autoRefreshToggle: document.getElementById("autoRefreshToggle"),
    autoCountdown: document.getElementById("autoCountdown"),
    picksGrid: document.getElementById("picksGrid"),
    picksTabs: document.getElementById("picksTabs"),
    settingsSummary: document.getElementById("settingsSummary"),
    tripDays: document.getElementById("tripDays"),
    tripDaysLabel: document.getElementById("tripDaysLabel"),
    roomSplit: document.getElementById("roomSplit"),
    discountPct: document.getElementById("discountPct"),
    discountPctLabel: document.getElementById("discountPctLabel"),
    discountMode: document.getElementById("discountMode"),
    applyToPromo: document.getElementById("applyToPromo"),
    excludeEsim: document.getElementById("excludeEsim"),
    regionTabs: document.getElementById("regionTabs"),
    searchInput: document.getElementById("searchInput"),
    sortSelect: document.getElementById("sortSelect"),
    chartSubtitle: document.getElementById("chartSubtitle"),
    costBreakdownChart: document.getElementById("costBreakdownChart"),
    routesGrid: document.getElementById("routesGrid"),
    visibleCount: document.getElementById("visibleCount"),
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
    airlinesModal: document.getElementById("airlinesModal"),
    airlinesModalTitle: document.getElementById("airlinesModalTitle"),
    airlinesModalSub: document.getElementById("airlinesModalSub"),
    airlinesModalBody: document.getElementById("airlinesModalBody"),
    logModal: document.getElementById("logModal"),
    openLogModalBtn: document.getElementById("openLogModalBtn"),
    logRouteCode: document.getElementById("logRouteCode"),
    logFareForm: document.getElementById("logFareForm"),
  };

  function fmtSGD(num) {
    return "SGD " + Math.round(num).toLocaleString("en-SG");
  }

  function fmtShortDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" });
  }

  function fmtTimestamp(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return (
      d.toLocaleString("en-SG", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }) + " SGT"
    );
  }

  function parseMinutes(hhmm) {
    if (!hhmm || typeof hhmm !== "string") return 9999;
    const m = hhmm.match(/(\d{1,2}):(\d{2})/);
    if (!m) return 9999;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function fmt12h(hhmm) {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || "";
    const [hStr, mStr] = hhmm.split(":");
    let h = Number(hStr);
    const suffix = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${h}:${mStr} ${suffix}`;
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

    els.lastUpdatedText.textContent = `Checked: ${fmtTimestamp(fares.lastUpdated)}`;
    populateLogSelect();
    renderMemoryTab();
    recalculateAndRender();
    renderHistoryTab();
  }

  function computeRouteMetrics(route) {
    const flightDays = route.sampleDays || state.tripDays;
    const calcDays = state.tripDays;
    const nights = Math.max(calcDays - 1, 9);
    const baseShare = state.memoryData?.studentPrivileges?.typicalBaseFareShare ?? 0.72;
    const maxStops = Number(route.maxStops || 0);
    const anchorIsSQ = route.anchorIsSQ !== undefined ? Boolean(route.anchorIsSQ) : true;
    const eligible = anchorIsSQ && (!route.isPromoLikely || state.applyToPromo);

    const listedFare = route.publicFareSGD;
    const rawDiscount = eligible
      ? state.discountMode === "base"
        ? listedFare * baseShare * (state.discountPct / 100)
        : listedFare * (state.discountPct / 100)
      : 0;
    const studentFare = Math.round(listedFare - rawDiscount);
    const studentSaving = Math.round(rawDiscount);

    let hotelPerNightPerPax = route.hotelPerRoomSGD;
    if (state.roomSplit === 2) hotelPerNightPerPax = route.hotelPerRoomSGD / 2;
    else if (state.roomSplit === 3) hotelPerNightPerPax = (route.hotelPerRoomSGD * 1.15) / 3;
    const hotelTotal = Math.round(hotelPerNightPerPax * nights);

    const railTotal = Math.round(route.trainSideTripsSGD);
    const foodTotal = Math.round(route.foodPerDaySGD * calcDays);
    const transportFactor = state.roomSplit === 3 ? 0.82 : state.roomSplit === 2 ? 0.92 : 1;
    const transportTotal = Math.round(route.localTransportPerDaySGD * calcDays * transportFactor);
    const attractionsTotal = Math.round(route.attractionsTotalSGD);
    const insuranceFees = Math.round(route.insuranceBaseSGD + Math.max(0, calcDays - 10) * 1.5);
    const shoppingTotal = Math.round(route.shoppingDefaultSGD * (calcDays / 11));
    const esimTotal = state.excludeEsim ? 0 : Math.round(route.esimCostSGD);
    const groundTotal = foodTotal + transportTotal + attractionsTotal + insuranceFees + shoppingTotal + esimTotal;

    const upfrontTotal = studentFare + hotelTotal + railTotal;
    const allInTotal = upfrontTotal + groundTotal;
    const dropVsDec20 = route.dec20FareSGD - listedFare;

    const sqEntry = (route.airlines || []).find((a) => a.isSQ) || {};
    const flightNumDisplay = route.sqFlightNumber || sqEntry.flightNumber || (route.flightNumbers || [])[0] || "SQ";
    const depTime = route.sqDepartTime || sqEntry.departTime || "";
    const arrTime = route.sqArrivalTime || sqEntry.arrivalTime || "";
    const timingLabel =
      depTime && arrTime
        ? `${fmt12h(depTime)} → ${fmt12h(arrTime)}`
        : depTime
        ? `Departs ${fmt12h(depTime)}`
        : route.sampleTimes || "See Google Flights";
    const depMinutes = parseMinutes(depTime);
    const checkedTs = route.checkedAt || state.faresData?.lastUpdated || "";
    const windowLabel =
      route.scanWindowLabel || (route.region === "Vietnam" ? "Mar–Apr 2027" : "7–27 Mar 2027");

    return {
      ...route,
      listedFare,
      studentFare,
      studentSaving,
      discountApplied: eligible,
      flightDays,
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
      costPerDay: Math.round(allInTotal / calcDays),
      dropVsDec20,
      flightNumDisplay,
      depTime,
      arrTime,
      timingLabel,
      depMinutes,
      checkedTs,
      windowLabel,
      maxStops,
      anchorIsSQ,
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

      const raw = allInNorm * 40 + flightNorm * 24 + experienceNorm * 22 + durNorm * 8 + dropBonus + 6;
      const worthScore = Math.max(40, Math.min(99, Math.round(raw)));
      return { ...item, worthScore };
    });
  }

  function encodeTfsLeg(dateStr, fromCode, toCode, airlineCode, maxStops = 0) {
    const enc = (s) => Array.from(new TextEncoder().encode(s));
    const dateBytes = enc(dateStr);
    const fromBytes = enc(fromCode.toUpperCase());
    const toBytes = enc(toCode.toUpperCase());
    const body = [0x12, dateBytes.length, ...dateBytes, 0x28, maxStops];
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

  function buildDirectFlightsUrl(fromCode, toCode, depDate, retDate, airlineCode, maxStops = 0) {
    const bytes = [
      ...encodeTfsLeg(depDate, fromCode, toCode, airlineCode, maxStops),
      ...encodeTfsLeg(retDate, toCode, fromCode, airlineCode, maxStops),
      0x42, 0x01, 0x01,
      0x48, 0x01,
      0x98, 0x01, 0x01,
    ];
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const tfs = encodeURIComponent(btoa(binary));
    return `https://www.google.com/travel/flights/search?tfs=${tfs}&hl=en&curr=SGD`;
  }

  function googleFlightsUrl(route, airlineCode = "SQ", customDep = "", customRet = "") {
    const dep = customDep || route.sampleDepartDate || "2027-03-10";
    const ret = customRet || route.sampleReturnDate || "2027-03-24";
    return buildDirectFlightsUrl("SIN", route.code, dep, ret, airlineCode, Number(route.maxStops || 0));
  }

  function siaUrl() {
    return "https://www.singaporeair.com/en_UK/sg/plan-travel/promotions/student-privileges/";
  }

  function officialAirlineUrl(airlineName, code) {
    const low = String(airlineName || "").toLowerCase();
    const c = String(code || "").toUpperCase();
    if (low.includes("singapore") || c === "SQ") return "https://www.singaporeair.com/en_UK/sg/plan-travel/promotions/student-privileges/";
    if (low.includes("scoot") || c === "TR") return "https://www.flyscoot.com/en";
    if (low.includes("vietnam airlines") || c === "VN") return "https://www.vietnamairlines.com/sg/en/home";
    if (low.includes("vietjet") || c === "VJ") return "https://www.vietjetair.com/en";
    if (low.includes("air china") || c === "CA") return "https://www.airchina.sg/SG/GB/Home";
    if (low.includes("china southern") || c === "CZ") return "https://www.csair.com/sg/en/";
    if (low.includes("china eastern") || c === "MU") return "https://sg.ceair.com/en/";
    if (low.includes("shenzhen") || c === "ZH") return "https://global.shenzhenair.com/";
    if (low.includes("xiamen") || c === "MF") return "https://www.xiamenair.com/en-sg/";
    if (low.includes("spring") || c === "9C") return "https://en.ch.com/";
    if (low.includes("chongqing") || c === "OQ") return "https://www.chongqingairlines.cn/";
    if (low.includes("hainan") || c === "HU") return "https://www.hainanairlines.com/SG/GB/Home";
    if (low.includes("thai airways") || c === "TG") return "https://www.thaiairways.com/en_SG/index.page";
    if (low.includes("bangkok airways") || c === "PG") return "https://www.bangkokair.com/";
    if (low.includes("airasia") || c === "FD" || c === "AK") return "https://www.airasia.com/en/gb";
    if (low.includes("cathay") || c === "CX") return "https://www.cathaypacific.com/cx/en_SG.html";
    if (low.includes("juneyao") || c === "HO") return "https://global.juneyaoair.com/";
    return "";
  }

  function tripComUrl(route) {
    const dep = route.sampleDepartDate || "2027-03-10";
    const ret = route.sampleReturnDate || "2027-03-24";
    return `https://sg.trip.com/flights/singapore-to-${encodeURIComponent(
      route.city.toLowerCase().replace(/[^a-z0-9]+/g, "-")
    )}/tickets-sin-${route.code.toLowerCase()}?dcity=sin&acity=${route.code.toLowerCase()}&ddate=${dep}&rdate=${ret}&flighttype=rt&class=y&quantity=1&curr=SGD`;
  }

  function renderTopPicks(allComputed) {
    const byWorth = [...allComputed].sort((a, b) => b.worthScore - a.worthScore);
    let picks = [];

    if (state.pickRegion === "ALL") {
      // For China, prioritize Singapore Airlines (SQ) routes mainly!
      const bestChina =
        byWorth.find((r) => r.region === "China" && r.anchorIsSQ) ||
        byWorth.find((r) => r.region === "China");
      const bestVietnam = byWorth.find((r) => r.region === "Vietnam");
      const bestThailand =
        byWorth.find((r) => r.region === "Thailand" && r.preferred) ||
        byWorth.find((r) => r.region === "Thailand");
      picks = [
        { badge: "🇨🇳 Best China Pick (SQ · 7–27 Mar)", cls: "pick-overall", r: bestChina },
        { badge: "🇻🇳 Best Vietnam Pick (Mar–Apr)", cls: "", r: bestVietnam },
        { badge: "🇹🇭 Best Thailand Pick (Mar–Apr · Preferred)", cls: "", r: bestThailand },
      ].filter((p) => p.r);
    } else {
      const regionLabel =
        state.pickRegion === "China"
          ? "🇨🇳 China (SQ Main · 7–27 Mar)"
          : state.pickRegion === "Vietnam"
          ? "🇻🇳 Vietnam (Mar–Apr)"
          : "🇹🇭 Thailand (Mar–Apr)";
      const topList = byWorth
        .filter((r) => r.region === state.pickRegion)
        .sort((a, b) => {
          if (state.pickRegion === "China") {
            const sqDiff = (b.anchorIsSQ ? 1 : 0) - (a.anchorIsSQ ? 1 : 0);
            if (sqDiff !== 0) return sqDiff;
          }
          if (state.pickRegion === "Thailand") {
            const prefDiff = (b.preferred ? 1 : 0) - (a.preferred ? 1 : 0);
            if (prefDiff !== 0) return prefDiff;
          }
          return b.worthScore - a.worthScore;
        })
        .slice(0, 3);
      picks = topList.map((r, i) => ({
        badge: `${regionLabel} · #${i + 1}${r.preferred ? " ★ Preferred" : ""}${r.region === "China" && r.anchorIsSQ ? " · SQ" : ""}`,
        cls: i === 0 ? "pick-overall" : "",
        r,
      }));
    }

    els.picksGrid.innerHTML = picks
      .map(({ badge, cls, r }) => {
        return `<article class="pick-card ${cls}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="pick-badge">${badge}</span>
            <span class="mini-tag mini-best">Value ${r.worthScore}/100</span>
          </div>
          <div class="pick-title">${escapeHtml(r.city)} <span class="route-code">${r.code}</span></div>
          <div class="pick-flight-line">✈ ${escapeHtml(r.flightNumDisplay)} · <strong>${escapeHtml(r.timingLabel)}</strong> (${r.durationLabel})</div>
          <div class="pick-date-big">📅 ${fmtShortDate(r.sampleDepartDate)} → ${fmtShortDate(r.sampleReturnDate)} (${r.flightDays} days)</div>
          <div class="pick-prices">
            <div><div class="lbl">Adult Price</div><div class="val">${fmtSGD(r.listedFare)}</div></div>
            <div><div class="lbl">${r.anchorIsSQ ? "Student Price" : "Lowest Price"}</div><div class="val gold">${fmtSGD(r.studentFare)}</div></div>
            <div><div class="lbl">Est. Total Trip</div><div class="val">${fmtSGD(r.allInTotal)}</div></div>
          </div>
          <div class="pick-reason">${escapeHtml(r.verdict)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:auto;padding-top:4px;flex-wrap:wrap;">
            <span class="pick-ts-bold">🕒 Checked: ${fmtTimestamp(r.checkedTs)}</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <a class="btn btn-secondary btn-sm" href="${tripComUrl(r)}" target="_blank" rel="noopener">Trip.com ↗</a>
              <a class="btn btn-primary btn-sm" href="${googleFlightsUrl(r, "")}" target="_blank" rel="noopener">All Airlines ↗</a>
            </div>
          </div>
        </article>`;
      })
      .join("");
  }

  function recalculateAndRender() {
    if (!state.faresData) return;

    const allComputed = computeWorthScores(state.faresData.routes.map(computeRouteMetrics));
    state.computed = allComputed;

    els.settingsSummary.textContent = `${state.discountPct}% discount · Share ${state.roomSplit} pax · ${state.tripDays} days`;
    renderTopPicks(allComputed);

    let filtered = allComputed.filter((r) => {
      if (state.region !== "ALL" && r.region !== state.region) return false;
      if (state.search) {
        const hay = `${r.city} ${r.code} ${r.country} ${r.flightNumDisplay} ${r.sideTrips.join(" ")}`.toLowerCase();
        if (!hay.includes(state.search)) return false;
      }
      return true;
    });

    const sorters = {
      time: (a, b) => a.depMinutes - b.depMinutes || a.studentFare - b.studentFare,
      worth: (a, b) => b.worthScore - a.worthScore,
      studentFare: (a, b) => a.studentFare - b.studentFare,
      listedFare: (a, b) => a.listedFare - b.listedFare,
      allIn: (a, b) => a.allInTotal - b.allInTotal,
    };
    filtered.sort(sorters[state.sortBy] || sorters.time);

    els.visibleCount.textContent = String(filtered.length);
    els.chartSubtitle.textContent = `${state.tripDays} days · ${
      state.roomSplit === 1 ? "Solo" : `${state.roomSplit} people sharing`
    } · ${state.excludeEsim ? "No eSIM" : "With eSIM"}`;

    renderBreakdownChart(filtered);
    renderRouteCards(filtered);
    renderCompareBar();
  }

  function renderBreakdownChart(items) {
    if (!items.length) {
      els.costBreakdownChart.innerHTML = `<p class="hint-text">No flights match your search.</p>`;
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
          <div class="bar-track" title="Flight ${fmtSGD(r.studentFare)} | Hotel ${fmtSGD(r.hotelTotal)} | Trains ${fmtSGD(r.railTotal)} | Spending ${fmtSGD(r.groundTotal)}">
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

  function getNormalizedAirlines(r) {
    const rawAirlines =
      Array.isArray(r.airlines) && r.airlines.length
        ? r.airlines
        : [
            {
              airline: "Singapore Airlines",
              code: "SQ",
              flightNumber: r.flightNumDisplay,
              isSQ: true,
              isLCC: false,
              priceSGD: r.listedFare,
              departTime: r.depTime,
              arrivalTime: r.arrTime,
              durationLabel: r.durationLabel,
              departDate: r.sampleDepartDate,
              returnDate: r.sampleReturnDate,
              checkedAt: r.checkedTs,
            },
          ];

    return rawAirlines
      .map((a) => {
        const displayPrice = a.isSQ ? r.studentFare : a.priceSGD;
        const diffVsSQStudent = displayPrice - r.studentFare;
        const depMins = parseMinutes(a.departTime);
        return { ...a, displayPrice, diffVsSQStudent, depMins };
      })
      .sort((a, b) => a.depMins - b.depMins || a.displayPrice - b.displayPrice);
  }

  function buildAirlineCompareHtml(r) {
    const normalized = getNormalizedAirlines(r);
    const others = normalized.filter((a) => !a.isSQ);
    const cheapestOther = [...others].sort((a, b) => a.priceSGD - b.priceSGD)[0] || null;

    if (cheapestOther) {
      const diff = cheapestOther.diffVsSQStudent;
      const diffClass = diff < 0 ? "diff-cheaper" : diff > 0 ? "diff-pricier" : "diff-even";
      const diffText =
        diff < 0
          ? `${fmtSGD(Math.abs(diff))} cheaper`
          : diff > 0
          ? `${fmtSGD(diff)} pricier`
          : "Same price";
      return `<div class="alt-strip" data-open-airlines="${r.code}" role="button" tabindex="0">
        <div class="alt-strip-left">
          <span class="alt-strip-label">Compare ${others.length} other airline${others.length === 1 ? "" : "s"} (popup)</span>
          <span class="alt-strip-name">Cheapest: ${escapeHtml(cheapestOther.airline)} · ${fmtSGD(cheapestOther.priceSGD)}${cheapestOther.isLCC ? ' <span class="mini-tag mini-lcc">Bag extra</span>' : ""}</span>
        </div>
        <div class="alt-strip-right">
          <span class="${diffClass}">${diffText}</span>
          <span class="expand-chevron" style="transform:none;">↗</span>
        </div>
      </div>`;
    }

    return `<div class="alt-strip" data-open-airlines="${r.code}" role="button" tabindex="0">
      <div class="alt-strip-left">
        <span class="alt-strip-label">Airline details (popup)</span>
        <span class="alt-strip-name">View ${escapeHtml(r.anchorAirline || "Singapore Airlines")} timing &amp; links</span>
      </div>
      <div class="alt-strip-right">
        <span class="expand-chevron" style="transform:none;">↗</span>
      </div>
    </div>`;
  }

  function openAirlinesModal(code) {
    const r = state.computed.find((x) => x.code === code);
    if (!r) return;
    const normalized = getNormalizedAirlines(r);
    const cheapestPrice = Math.min(...normalized.map((a) => a.displayPrice));

    els.airlinesModalTitle.textContent = `${r.city} (${r.code}) — Compare Airlines`;
    els.airlinesModalSub.innerHTML = `${escapeHtml(r.region)} · ${escapeHtml(r.windowLabel)} · <strong style="color:var(--sq-gold);">Checked: ${fmtTimestamp(r.checkedTs)}</strong>`;

    const rowsHtml = normalized
      .map((a) => {
        const diff = a.diffVsSQStudent;
        const diffStr = a.isSQ
          ? "Your SQ pick"
          : diff < 0
          ? `${fmtSGD(Math.abs(diff))} cheaper`
          : diff > 0
          ? `+${fmtSGD(diff)}`
          : "Same";
        const diffCls = a.isSQ ? "diff-even" : diff < 0 ? "diff-cheaper" : diff > 0 ? "diff-pricier" : "diff-even";
        const isCheapest = a.displayPrice === cheapestPrice;
        const fn = a.flightNumber || a.code || "";
        const timeStr =
          a.departTime && a.arrivalTime
            ? `${fmt12h(a.departTime)} → ${fmt12h(a.arrivalTime)}`
            : a.departTime
            ? `Departs ${fmt12h(a.departTime)}`
            : "Check timing";
        const dateStr = a.departDate ? `${fmtShortDate(a.departDate)} → ${fmtShortDate(a.returnDate)}` : "";
        const alCode = a.isSQ ? "SQ" : (a.code || "").replace(/[^A-Z0-9]/gi, "").slice(0, 2).toUpperCase();
        const alUrl = googleFlightsUrl(r, alCode, a.departDate, a.returnDate);
        const offUrl = officialAirlineUrl(a.airline, alCode);
        const tUrl = tripComUrl(r);

        return `<div class="airline-modal-row ${a.isSQ ? "is-sq" : ""}">
          <div>
            <div class="airline-name" style="font-size:0.95rem;">
              ${escapeHtml(a.airline)}
              ${fn ? `<span class="mini-tag" style="background:rgba(255,255,255,0.08);color:#e2e8f0;">${escapeHtml(fn)}</span>` : ""}
              ${a.isLCC ? '<span class="mini-tag mini-lcc">Budget · Bag extra</span>' : ""}
              ${isCheapest ? '<span class="mini-tag mini-best">Cheapest</span>' : ""}
            </div>
            <div class="airline-sub" style="font-size:0.84rem;margin-top:4px;">
              <span class="time-chip-inline">${escapeHtml(timeStr)}</span> · ${escapeHtml(a.durationLabel)}
            </div>
            <div class="airline-sub" style="font-size:0.84rem;color:#f1f5f9;font-weight:600;margin-top:2px;">
              📅 ${escapeHtml(dateStr)}
            </div>
            <div class="airline-modal-links">
              ${offUrl ? `<a class="btn btn-secondary btn-sm" href="${offUrl}" target="_blank" rel="noopener">Official Site ↗</a>` : ""}
              <a class="btn btn-secondary btn-sm" href="${tUrl}" target="_blank" rel="noopener">Trip.com ↗</a>
              <a class="btn btn-primary btn-sm" href="${alUrl}" target="_blank" rel="noopener">Google Flights ↗</a>
            </div>
          </div>
          <div class="airline-price" style="font-size:1.1rem;">
            ${a.isSQ ? `<div>${fmtSGD(r.studentFare)}</div><div class="airline-sub">Adult: ${fmtSGD(a.priceSGD)}</div>` : fmtSGD(a.priceSGD)}
          </div>
          <div class="airline-diff ${diffCls}" style="font-size:0.82rem;">${diffStr}</div>
        </div>`;
      })
      .join("");

    els.airlinesModalBody.innerHTML = `<div class="airline-panel" style="border-top:none;padding-top:0;gap:10px;">
      <div class="airline-panel-header">
        <span>Sorted by Flight Time (Earliest → Latest)</span>
        <span>Price · vs SQ</span>
      </div>
      ${rowsHtml}
    </div>`;
    els.airlinesModal.classList.remove("hidden");
  }

  function renderRouteCards(items) {
    if (!items.length) {
      els.routesGrid.innerHTML = `<div class="card"><p class="hint-text">No flights match your search.</p></div>`;
      return;
    }

    els.routesGrid.innerHTML = items
      .map((r) => {
        const isExpanded = state.expandedRoutes.has(r.code);
        const checked = state.selectedCompare.has(r.code) ? "checked" : "";

        return `<article class="route-card ${isExpanded ? "expanded" : ""}">
          <div class="route-top">
            <div>
              <div class="route-title">${escapeHtml(r.city)}<span class="route-code">${r.code}</span>${r.preferred ? ' <span class="tag-preferred">★ Preferred</span>' : ""}${r.maxStops > 0 ? ' <span class="tag-stop">Up to 1 stop</span>' : ""}</div>
              <div class="route-sub">${r.region} · ${escapeHtml(r.windowLabel)} · ${escapeHtml(r.anchorAirline || "Singapore Airlines")}</div>
            </div>
            <div class="worth-badge">
              <span class="worth-score">${r.worthScore}</span>
              <div class="worth-label">Value / 100</div>
            </div>
          </div>

          <!-- Flight timing first, BIG dates & BOLD Checked timestamp -->
          <div class="clean-flight-panel">
            <div class="cf-timing-hero">
              <span class="cf-time-big">🕒 ${escapeHtml(r.timingLabel)}</span>
              <span class="cf-flight-pill">${escapeHtml(r.flightNumDisplay)} · ${escapeHtml(r.durationLabel)}</span>
            </div>
            <div class="cf-meta-line">
              <span class="cf-date-big">📅 ${fmtShortDate(r.sampleDepartDate)} → ${fmtShortDate(r.sampleReturnDate)} (${r.flightDays} days)</span>
              <span class="cf-checked-bold">Checked: ${fmtTimestamp(r.checkedTs)}</span>
            </div>
          </div>

          <!-- 2 Unmistakable Price Boxes: Adult vs Student -->
          <div class="dual-prices-clean">
            <div class="dp-box">
              <div class="dp-lbl">Adult Full Price</div>
              <div class="dp-val">${fmtSGD(r.listedFare)}</div>
              <div class="dp-sub">${r.anchorIsSQ ? "Round-trip listed (SQ)" : escapeHtml(r.anchorAirline || "Lowest listed")}</div>
            </div>
            <div class="dp-box student">
              <div class="dp-lbl">${r.anchorIsSQ ? "Student Price" : "Lowest Available"}</div>
              <div class="dp-val">${fmtSGD(r.studentFare)}</div>
              <div class="dp-sub">${r.anchorIsSQ ? (r.discountApplied ? `Save ${fmtSGD(r.studentSaving)} · 40 kg bag` : `Promo fare · 40 kg bag`) : "No SQ student fare on route"}</div>
            </div>
          </div>

          <div class="trip-summary-line">
            <span>Est. total trip (${state.tripDays}d, ${state.roomSplit === 1 ? "solo" : `${state.roomSplit} pax share`}):</span>
            <strong>~${fmtSGD(r.allInTotal)} / person</strong>
          </div>

          ${buildAirlineCompareHtml(r)}

          <div class="route-actions">
            <div class="action-links">
              <a class="btn btn-primary btn-sm" href="${googleFlightsUrl(r, "")}" target="_blank" rel="noopener">All Airlines ↗</a>
              <a class="btn btn-secondary btn-sm" href="${tripComUrl(r)}" target="_blank" rel="noopener">Trip.com ↗</a>
              <a class="btn btn-secondary btn-sm" href="${siaUrl()}" target="_blank" rel="noopener">SQ Official ↗</a>
              <button type="button" class="btn btn-secondary btn-sm" data-detail="${r.code}">Budget</button>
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
      showBanner("Select at least 2 flights to compare side-by-side.", "info");
      return;
    }
    const rows = [
      ["Flight & Timing", (r) => `<strong>${escapeHtml(r.flightNumDisplay)}</strong> · ${escapeHtml(r.timingLabel)} (${r.durationLabel})`],
      ["Travel Dates", (r) => `${fmtShortDate(r.sampleDepartDate)} → ${fmtShortDate(r.sampleReturnDate)} (${r.flightDays}d)`],
      ["Adult Full Price", (r) => `<strong>${fmtSGD(r.listedFare)}</strong>`],
      ["Student Price", (r) => `<strong style="color:var(--sq-gold);">${fmtSGD(r.studentFare)}</strong>${r.discountApplied ? ` (-${fmtSGD(r.studentSaving)})` : " (promo)"}`],
      ["Price Checked", (r) => fmtTimestamp(r.checkedTs)],
      [`Hotel (${state.tripDays - 1}n, ÷${state.roomSplit})`, (r) => `${fmtSGD(r.hotelTotal)}`],
      ["Trains / Side Trips", (r) => fmtSGD(r.railTotal)],
      [`Est. Total Trip (${state.tripDays}d)`, (r) => `<strong>${fmtSGD(r.allInTotal)}</strong> (${fmtSGD(r.costPerDay)}/day)`],
      ["March Weather", (r) => escapeHtml(r.weatherMarch)],
    ];

    els.compareModalBody.innerHTML = `<table class="data-table">
      <thead>
        <tr>
          <th>Detail</th>
          ${items.map((r) => `<th>${escapeHtml(r.city)} (${r.code})</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${rows.map(([label, fn]) => `<tr><td><strong>${label}</strong></td>${items.map((r) => `<td>${fn(r)}</td>`).join("")}</tr>`).join("")}
      </tbody>
    </table>`;
    els.compareModal.classList.remove("hidden");
  }

  function openDetailModal(code) {
    const r = state.computed.find((x) => x.code === code);
    if (!r) return;
    els.detailModalTitle.textContent = `${r.city} (${r.code}) — ${state.tripDays}-Day Trip Budget`;
    els.detailModalBody.innerHTML = `
      <p class="card-desc">✈ <strong>${escapeHtml(r.flightNumDisplay)}</strong> · ${escapeHtml(r.timingLabel)} (${r.durationLabel})</p>
      <p class="card-desc">📅 ${fmtShortDate(r.sampleDepartDate)} → ${fmtShortDate(r.sampleReturnDate)} · 🕒 Checked ${fmtTimestamp(r.checkedTs)}</p>
      <div class="detail-grid">
        <div class="detail-box"><div class="k">Adult Full Price</div><div class="v">${fmtSGD(r.listedFare)}</div></div>
        <div class="detail-box"><div class="k">Student Price (40 kg)</div><div class="v" style="color:var(--sq-gold);">${fmtSGD(r.studentFare)}</div></div>
        <div class="detail-box"><div class="k">Hotel (${r.nights}n, ÷${state.roomSplit})</div><div class="v">${fmtSGD(r.hotelTotal)}</div></div>
        <div class="detail-box"><div class="k">Trains / Side Trips</div><div class="v">${fmtSGD(r.railTotal)}</div></div>
        <div class="detail-box"><div class="k">Food &amp; Drinks</div><div class="v">${fmtSGD(r.foodTotal)}</div></div>
        <div class="detail-box"><div class="k">Attractions</div><div class="v">${fmtSGD(r.attractionsTotal)}</div></div>
        <div class="detail-box"><div class="k">Transport</div><div class="v">${fmtSGD(r.transportTotal)}</div></div>
        <div class="detail-box"><div class="k">Insurance &amp; Shopping</div><div class="v">${fmtSGD(r.insuranceFees + r.shoppingTotal)}</div></div>
      </div>
      <div class="memory-note">
        <strong>Est. Total Trip:</strong> ${fmtSGD(r.allInTotal)} (${fmtSGD(r.costPerDay)}/day) ·
        <strong>eSIM:</strong> ${state.excludeEsim ? "Not included" : fmtSGD(r.esimTotal)}
      </div>
      <div class="form-actions" style="margin-top:14px;">
        <a class="btn btn-primary" href="${googleFlightsUrl(r, "")}" target="_blank" rel="noopener">Google Flights ↗</a>
        <a class="btn btn-secondary" href="${tripComUrl(r)}" target="_blank" rel="noopener">Trip.com ↗</a>
        <a class="btn btn-secondary" href="${siaUrl()}" target="_blank" rel="noopener">SQ Official ↗</a>
      </div>
    `;
    els.detailModal.classList.remove("hidden");
  }

  function renderHistoryTab() {
    const snapshots = state.historyData?.snapshots || [];
    const filterRegion = els.historyRegionFilter.value || "ALL";
    const routes = (state.faresData?.routes || []).filter((r) => filterRegion === "ALL" || r.region === filterRegion);

    if (snapshots.length >= 2) {
      const palette = ["#f0b323", "#38bdf8", "#34d399", "#a78bfa", "#fb7185", "#fbbf24"];
      const w = 780, h = 250, padL = 52, padR = 24, padT = 20, padB = 34;
      const allPrices = [];
      routes.forEach((r) => snapshots.forEach((s) => { if (typeof s.fares?.[r.code] === "number") allPrices.push(s.fares[r.code]); }));
      const minP = Math.floor((Math.min(...allPrices) - 30) / 50) * 50;
      const maxP = Math.ceil((Math.max(...allPrices) + 30) / 50) * 50;
      const xPos = (idx) => padL + (idx / Math.max(snapshots.length - 1, 1)) * (w - padL - padR);
      const yPos = (val) => h - padB - ((val - minP) / (maxP - minP || 1)) * (h - padT - padB);

      const gridLines = [];
      for (let v = minP; v <= maxP; v += 100) {
        const y = yPos(v);
        gridLines.push(`<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(148,178,224,0.14)" stroke-dasharray="4 4" /><text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#9ab0ce">${v}</text>`);
      }
      const xLabels = snapshots.map((s, i) => `<text x="${xPos(i)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#9ab0ce">${s.date}</text>`).join("");
      const lines = routes.slice(0, 6).map((r, ri) => {
        const color = palette[ri % palette.length];
        const pts = snapshots.map((s, i) => (typeof s.fares?.[r.code] === "number" ? `${xPos(i).toFixed(1)},${yPos(s.fares[r.code]).toFixed(1)}` : null)).filter(Boolean).join(" ");
        return `<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" points="${pts}" />`;
      }).join("");
      const legend = routes.slice(0, 6).map((r, ri) => `<span style="display:inline-flex;align-items:center;gap:5px;margin-right:12px;font-size:0.76rem;color:#cbd5e1;"><i style="width:10px;height:3px;background:${palette[ri % palette.length]};display:inline-block;"></i>${r.code} (${r.city})</span>`).join("");
      els.historyChartWrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-height:260px;">${gridLines.join("")}${xLabels}${lines}</svg><div style="margin-top:8px;">${legend}</div>`;
    }

    els.historyTable.innerHTML = `<thead><tr><th>City</th><th>Region</th>${snapshots.map((s) => `<th class="num">${escapeHtml(s.label || s.date)}</th>`).join("")}<th class="num">Change</th></tr></thead>
    <tbody>${routes.map((r) => {
      const first = snapshots[0]?.fares?.[r.code];
      const last = snapshots[snapshots.length - 1]?.fares?.[r.code];
      const diff = typeof first === "number" && typeof last === "number" ? last - first : 0;
      const diffHtml = diff < 0 ? `<span style="color:var(--accent-green);font-weight:700;">↓ ${fmtSGD(Math.abs(diff))}</span>` : diff > 0 ? `<span style="color:var(--accent-red);font-weight:700;">↑ ${fmtSGD(diff)}</span>` : "—";
      return `<tr><td><strong>${escapeHtml(r.city)}</strong> (${r.code})</td><td>${r.region}</td>${snapshots.map((s) => `<td class="num">${typeof s.fares?.[r.code] === "number" ? fmtSGD(s.fares[r.code]) : "—"}</td>`).join("")}<td class="num">${diffHtml}</td></tr>`;
    }).join("")}</tbody>`;
  }

  function renderMemoryTab() {
    const m = state.memoryData;
    if (!m) return;
    els.playbookGrid.innerHTML = (m.routingPlaybook || []).map((item) => `<article class="playbook-card"><h3>${escapeHtml(item.title)}</h3><span class="playbook-impact">${escapeHtml(item.impact)}</span><p class="card-desc">${escapeHtml(item.detail)}</p></article>`).join("");
    els.budgetsGrid.innerHTML = (m.referenceBudgets || []).map((b) => `<article class="budget-card"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;"><h3>${escapeHtml(b.title)}</h3><span class="tag tag-pdf">${escapeHtml(b.badge)}</span></div><p class="card-desc" style="margin-top:6px;"><strong>Flight:</strong> ${escapeHtml(b.flight)}</p><p class="card-desc"><strong>Trains:</strong> ${escapeHtml(b.trains)}</p><div class="budget-kv"><div class="budget-col"><h4>2 People Sharing</h4><div>Hotel: ${escapeHtml(b.split2.hotels)}</div><div>Upfront: <strong>${escapeHtml(b.split2.upfront)}</strong></div><div>Total: <strong>${escapeHtml(b.split2.allIn)}</strong></div></div><div class="budget-col"><h4>3 People Sharing</h4><div>Hotel: ${escapeHtml(b.split3.hotels)}</div><div>Upfront: <strong>${escapeHtml(b.split3.upfront)}</strong></div><div>Total: <strong>${escapeHtml(b.split3.allIn)}</strong></div></div></div><p class="card-desc" style="margin-top:8px;">${escapeHtml(b.note)}</p></article>`).join("");
    els.hotelsTable.innerHTML = `<thead><tr><th>Hotel</th><th>Area &amp; Metro</th><th>Rooms (2–3 People)</th><th>Rate / Room</th><th>Laundry &amp; Perks</th></tr></thead><tbody>${(m.beijingHotels || []).map((h) => `<tr><td><strong>${escapeHtml(h.name)}</strong></td><td>${escapeHtml(h.area)}<br><small style="color:var(--text-dim);">${escapeHtml(h.metro)}</small></td><td>${escapeHtml(h.rooms)}</td><td style="white-space:nowrap;"><strong>${escapeHtml(h.ratePerRoom)}</strong></td><td>${escapeHtml(h.perks)}</td></tr>`).join("")}</tbody>`;
  }

  function populateLogSelect() {
    if (!state.faresData) return;
    els.logRouteCode.innerHTML = state.faresData.routes.map((r) => `<option value="${r.code}">${escapeHtml(r.city)} (${r.code}) — current ${fmtSGD(r.publicFareSGD)}</option>`).join("");
  }

  function wireEvents() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => { b.classList.remove("active"); b.setAttribute("aria-selected", "false"); });
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      });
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
    els.discountMode.addEventListener("change", () => { state.discountMode = els.discountMode.value; recalculateAndRender(); });
    els.applyToPromo.addEventListener("change", () => { state.applyToPromo = els.applyToPromo.checked; recalculateAndRender(); });
    els.excludeEsim.addEventListener("change", () => { state.excludeEsim = els.excludeEsim.checked; recalculateAndRender(); });
    els.searchInput.addEventListener("input", () => { state.search = els.searchInput.value.trim().toLowerCase(); recalculateAndRender(); });
    els.sortSelect.addEventListener("change", () => { state.sortBy = els.sortSelect.value; recalculateAndRender(); });
    els.historyRegionFilter.addEventListener("change", renderHistoryTab);

    els.roomSplit.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-split]");
      if (!btn) return;
      state.roomSplit = Number(btn.dataset.split);
      els.roomSplit.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      recalculateAndRender();
    });

    if (els.picksTabs) {
      els.picksTabs.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-pick-region]");
        if (!btn) return;
        state.pickRegion = btn.dataset.pickRegion;
        els.picksTabs.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderTopPicks(state.computed);
      });
    }

    els.regionTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-region]");
      if (!btn) return;
      state.region = btn.dataset.region;
      els.regionTabs.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      recalculateAndRender();
    });

    els.routesGrid.addEventListener("click", (e) => {
      const openAl = e.target.closest("[data-open-airlines]");
      if (openAl) {
        openAirlinesModal(openAl.dataset.openAirlines);
        return;
      }
      const det = e.target.closest("[data-detail]");
      if (det) openDetailModal(det.dataset.detail);
    });
    els.routesGrid.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const openAl = e.target.closest("[data-open-airlines]");
      if (!openAl) return;
      e.preventDefault();
      openAirlinesModal(openAl.dataset.openAirlines);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
      }
    });
    els.routesGrid.addEventListener("change", (e) => {
      const cb = e.target.closest("input[data-compare]");
      if (!cb) return;
      const code = cb.dataset.compare;
      if (cb.checked) {
        if (state.selectedCompare.size >= 4) { cb.checked = false; showBanner("Select up to 4 flights to compare.", "info"); return; }
        state.selectedCompare.add(code);
      } else state.selectedCompare.delete(code);
      renderCompareBar();
    });

    els.clearCompareBtn.addEventListener("click", () => { state.selectedCompare.clear(); recalculateAndRender(); });
    els.openCompareModalBtn.addEventListener("click", openCompareModal);

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => document.getElementById(btn.dataset.close).classList.add("hidden"));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => { if (e.target === bd) bd.classList.add("hidden"); });
    });

    els.refreshBtn.addEventListener("click", () => runRefresh(false));

    // 5-minute automatic refresh timer with live countdown
    const AUTO_INTERVAL_SEC = 5 * 60;
    let autoEnabled = true;
    let secondsLeft = AUTO_INTERVAL_SEC;

    function fmtCountdown(sec) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }

    async function runRefresh(isAuto) {
      if (els.refreshBtn.disabled) return;
      els.refreshBtn.disabled = true;
      els.refreshBtn.textContent = isAuto ? "Auto-scanning..." : "Refreshing...";
      let didLiveScan = false;
      try {
        const res = await fetch("/api/refresh", { method: "POST" });
        if (res.ok) {
          const json = await res.json();
          didLiveScan = Boolean(json.ok);
          await loadAllData();
          showBanner(
            json.ok
              ? (isAuto ? "Auto-scan complete! " : "Live prices updated! ") + (state.faresData?.notes || "")
              : "Refresh failed: " + (json.stderr || json.stdout),
            json.ok ? "success" : "error"
          );
        } else {
          await loadAllData();
          if (!isAuto) showBanner("Reloaded latest saved prices from GitHub.", "info");
        }
      } catch (_err) {
        // Static hosting (GitHub Pages): reload latest fares.json with cache busting
        await loadAllData();
        if (!isAuto) {
          showBanner("Reloaded latest published prices. Cloud auto-updates run via GitHub Actions.", "info");
        }
      } finally {
        secondsLeft = AUTO_INTERVAL_SEC;
        if (els.autoCountdown) els.autoCountdown.textContent = fmtCountdown(secondsLeft);
        els.refreshBtn.disabled = false;
        els.refreshBtn.innerHTML = `<span class="btn-icon">&#x21bb;</span> Refresh Prices`;
      }
      return didLiveScan;
    }

    if (els.autoRefreshToggle) {
      els.autoRefreshToggle.addEventListener("click", () => {
        autoEnabled = !autoEnabled;
        els.autoRefreshToggle.classList.toggle("active", autoEnabled);
        if (autoEnabled) {
          secondsLeft = AUTO_INTERVAL_SEC;
          els.autoCountdown.textContent = fmtCountdown(secondsLeft);
          showBanner("Auto-refresh enabled (every 5 minutes).", "success");
        } else {
          els.autoCountdown.textContent = "OFF";
          showBanner("Auto-refresh paused.", "info");
        }
      });
    }

    setInterval(() => {
      if (!autoEnabled || els.refreshBtn.disabled) return;
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        runRefresh(true);
      } else if (els.autoCountdown) {
        els.autoCountdown.textContent = fmtCountdown(secondsLeft);
      }
    }, 1000);

    els.openLogModalBtn.addEventListener("click", () => els.logModal.classList.remove("hidden"));
    els.logFareForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = els.logRouteCode.value;
      const price = Number(document.getElementById("logPrice").value);
      const note = document.getElementById("logNote").value.trim();
      try {
        const res = await fetch("/api/log-fare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, price, note }) });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || data.stderr || "Save failed");
        els.logModal.classList.add("hidden");
        els.logFareForm.reset();
        await loadAllData();
        showBanner(`Saved: ${code} = SGD ${price}`, "success");
      } catch (_err) {
        const route = state.faresData?.routes?.find((r) => r.code === code);
        if (route) { route.publicFareSGD = price; route.checkedAt = new Date().toISOString(); recalculateAndRender(); }
        els.logModal.classList.add("hidden");
        showBanner(`Updated ${code} = SGD ${price} for this session.`, "info");
      }
    });
  }

  wireEvents();
  loadAllData().catch((err) => { console.error(err); showBanner("Could not load flight data.", "error"); });
})();
