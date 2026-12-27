#!/usr/bin/env python3
"""
Daily Multi-Airline Non-Stop Fare Updater (Singapore Airlines + Competitors).

Supports three modes (tried in order):
  1. SerpApi Google Flights API (if SERPAPI_KEY env var is set)
  2. `fast-flights` 3.x Python package (zero-key Google Flights — installed)
  3. Safe preserve mode — keeps last verified PDF/recorded fares without fabricating numbers

Also supports logging a manual quote from singaporeair.com / KrisFlyer Student Privileges:
  py scripts/update_fares.py --set PEK 420 --note "Checked KrisFlyer Student portal"
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
FARES_PATH = DATA_DIR / "fares.json"
HISTORY_PATH = DATA_DIR / "history.json"
SGT = dt.timezone(dt.timedelta(hours=8))

LCC_KEYWORDS = (
    "scoot",
    "vietjet",
    "airasia",
    "spring",
    "juneyao",
    "cebu",
    "jetstar",
    "bamboo",
    "lucky air",
    "west air",
)


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")


def is_lcc_name(name: str) -> bool:
    low = name.lower()
    return any(k in low for k in LCC_KEYWORDS)


def fmt_time(simple_dt: Any) -> str:
    if simple_dt is None:
        return ""
    t = getattr(simple_dt, "time", None)
    if isinstance(t, (list, tuple)) and len(t) >= 2:
        return f"{int(t[0]):02d}:{int(t[1]):02d}"
    return ""


def fmt_duration(minutes: Any) -> str:
    if not isinstance(minutes, (int, float)) or minutes <= 0:
        return ""
    m = int(round(minutes))
    return f"{m // 60}h {m % 60:02d}m"


def fetch_via_serpapi(
    origin: str,
    dest: str,
    depart_date: str,
    return_date: str,
    api_key: str,
) -> tuple[list[dict[str, Any]], str]:
    """Query SerpApi Google Flights for all non-stop airlines in SGD."""
    params = {
        "engine": "google_flights",
        "departure_id": origin,
        "arrival_id": dest,
        "outbound_date": depart_date,
        "return_date": return_date,
        "currency": "SGD",
        "hl": "en",
        "gl": "sg",
        "stops": "1",
        "api_key": api_key,
    }
    url = "https://serpapi.com/search.json?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "SIA-Student-Tracker/2.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    by_airline: dict[str, dict[str, Any]] = {}
    for bucket in ("best_flights", "other_flights"):
        for item in payload.get(bucket, []) or []:
            price = item.get("price")
            legs = item.get("flights", []) or []
            if not isinstance(price, (int, float)) or price <= 0 or not legs:
                continue
            airline = str(legs[0].get("airline") or "Unknown").strip()
            code = str(legs[0].get("flight_number") or "").split()[0][:2].upper()
            p_int = int(round(price))
            prev = by_airline.get(airline)
            if prev is None or p_int < prev["priceSGD"]:
                by_airline[airline] = {
                    "airline": airline,
                    "code": code,
                    "isSQ": "singapore airlines" in airline.lower() or code == "SQ",
                    "isLCC": is_lcc_name(airline),
                    "priceSGD": p_int,
                    "departTime": str(legs[0].get("departure_airport", {}).get("time", "")),
                    "arrivalTime": str(legs[-1].get("arrival_airport", {}).get("time", "")),
                    "durationLabel": fmt_duration(item.get("total_duration")),
                    "stops": max(0, len(legs) - 1),
                    "departDate": depart_date,
                    "returnDate": return_date,
                }

    rows = sorted(by_airline.values(), key=lambda x: x["priceSGD"])
    if rows:
        return rows, "serpapi_live"
    return [], "serpapi_no_results"


def _safe_parse_google_flights_html(
    html: str,
    depart_date: str,
    return_date: str,
) -> list[dict[str, Any]]:
    """Safely parse Google Flights ds:1 payload, skipping only unpriced rows."""
    from selectolax.lexbor import LexborHTMLParser  # type: ignore

    parser = LexborHTMLParser(html)
    script = parser.css_first(r"script.ds\:1")
    if not script:
        return []
    js = script.text()
    if "data:" not in js:
        return []
    raw_data = js.split("data:", 1)[1].rsplit(",", 1)[0]
    if raw_data.endswith("errorHasStatus: true"):
        return []
    payload = json.loads(raw_data)

    by_airline: dict[str, dict[str, Any]] = {}
    for bucket in (payload[3][0] if payload and len(payload) > 3 and payload[3] else []) or []:
        try:
            flight = bucket[0]
            price_block = bucket[1]
            if not price_block or not price_block[0] or len(price_block[0]) < 2:
                continue
            price = price_block[0][1]
            if not isinstance(price, (int, float)) or price <= 0:
                continue
            typ = str(flight[0] or "").upper()[:3]
            airlines = [str(a).strip() for a in (flight[1] or []) if str(a).strip()]
            airline = airlines[0] if airlines else "Unknown Airline"
            legs = flight[2] or []
            dep_t = ""
            arr_t = ""
            dur = ""
            plane = ""
            if legs:
                first_leg = legs[0]
                last_leg = legs[-1]
                dt_raw = first_leg[8] if len(first_leg) > 8 else None
                at_raw = last_leg[10] if len(last_leg) > 10 else None
                if isinstance(dt_raw, list) and len(dt_raw) >= 2:
                    dep_t = f"{int(dt_raw[0] or 0):02d}:{int(dt_raw[1] or 0):02d}"
                if isinstance(at_raw, list) and len(at_raw) >= 2:
                    arr_t = f"{int(at_raw[0] or 0):02d}:{int(at_raw[1] or 0):02d}"
                if len(first_leg) > 11:
                    dur = fmt_duration(first_leg[11])
                if len(first_leg) > 17:
                    plane = str(first_leg[17] or "")
            p_int = int(round(price))
            prev = by_airline.get(airline)
            if prev is None or p_int < prev["priceSGD"]:
                by_airline[airline] = {
                    "airline": airline,
                    "code": typ,
                    "isSQ": "singapore airlines" in airline.lower() or typ == "SQ",
                    "isLCC": is_lcc_name(airline),
                    "priceSGD": p_int,
                    "departTime": dep_t,
                    "arrivalTime": arr_t,
                    "durationLabel": dur,
                    "plane": plane,
                    "stops": max(0, len(legs) - 1),
                    "departDate": depart_date,
                    "returnDate": return_date,
                }
        except (IndexError, TypeError, ValueError):
            continue

    return sorted(by_airline.values(), key=lambda x: x["priceSGD"])


def fetch_via_fast_flights(
    origin: str,
    dest: str,
    depart_date: str,
    return_date: str,
) -> tuple[list[dict[str, Any]], str]:
    """Zero-key Google Flights fetch via fast-flights 3.x returning ALL non-stop airlines."""
    try:
        from fast_flights import FlightQuery, Passengers, create_query, fetch_flights_html  # type: ignore
    except ImportError:
        return [], "fast_flights_not_installed"

    try:
        # 1. Query ALL non-stop airlines
        query_all = create_query(
            flights=[
                FlightQuery(date=depart_date, from_airport=origin, to_airport=dest, max_stops=0),
                FlightQuery(date=return_date, from_airport=dest, to_airport=origin, max_stops=0),
            ],
            seat="economy",
            trip="round-trip",
            passengers=Passengers(adults=1),
            currency="SGD",
            max_stops=0,
        )
        rows = _safe_parse_google_flights_html(fetch_flights_html(query_all), depart_date, return_date)

        # 2. If Singapore Airlines wasn't surfaced in the general list, run a targeted SQ query
        if not any(r.get("isSQ") for r in rows):
            query_sq = create_query(
                flights=[
                    FlightQuery(date=depart_date, from_airport=origin, to_airport=dest, max_stops=0, airlines=["SQ"]),
                    FlightQuery(date=return_date, from_airport=dest, to_airport=origin, max_stops=0, airlines=["SQ"]),
                ],
                seat="economy",
                trip="round-trip",
                passengers=Passengers(adults=1),
                currency="SGD",
                max_stops=0,
            )
            sq_rows = _safe_parse_google_flights_html(fetch_flights_html(query_sq), depart_date, return_date)
            rows = merge_airline_rows(rows, [r for r in sq_rows if r.get("isSQ")])

        if rows:
            return rows, "fast_flights_live"
        return [], "fast_flights_no_match"
    except Exception as exc:  # pragma: no cover
        return [], f"fast_flights_error:{exc.__class__.__name__}"


def merge_airline_rows(existing: list[dict[str, Any]], incoming: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_name: dict[str, dict[str, Any]] = {}
    for row in existing:
        by_name[row["airline"]] = row
    for row in incoming:
        prev = by_name.get(row["airline"])
        if prev is None or row["priceSGD"] < prev["priceSGD"]:
            by_name[row["airline"]] = row
    return sorted(by_name.values(), key=lambda x: x["priceSGD"])


def append_history_snapshot(
    history: dict[str, Any],
    fares_data: dict[str, Any],
    today_str: str,
    label: str,
    source: str,
) -> None:
    fare_map = {r["code"]: r["publicFareSGD"] for r in fares_data["routes"]}
    snapshots = history.setdefault("snapshots", [])
    existing = next((s for s in snapshots if s.get("date") == today_str), None)
    entry = {
        "date": today_str,
        "label": label,
        "source": source,
        "fares": fare_map,
    }
    if existing:
        existing.update(entry)
    else:
        snapshots.append(entry)


def main() -> int:
    parser = argparse.ArgumentParser(description="Update SQ & competitor non-stop flight fares daily.")
    parser.add_argument("--depart", help="Override outbound date (YYYY-MM-DD)")
    parser.add_argument("--return-date", dest="return_date", help="Override return date (YYYY-MM-DD)")
    parser.add_argument("--set", nargs=2, metavar=("CODE", "PRICE"), help="Manually log an SQ fare")
    parser.add_argument("--note", default="", help="Optional note for manual fare update")
    parser.add_argument("--provider", choices=("auto", "serpapi", "fast_flights", "none"), default="auto")
    args = parser.parse_args()

    now = dt.datetime.now(SGT)
    today_str = now.strftime("%Y-%m-%d")

    fares_data = load_json(FARES_PATH)
    history = load_json(HISTORY_PATH)
    origin = fares_data.get("origin", "SIN")

    if args.set:
        code, raw_price = args.set[0].upper(), int(round(float(args.set[1])))
        route = next((r for r in fares_data["routes"] if r["code"] == code), None)
        if not route:
            print(f"ERROR: Unknown route code '{code}'.", file=sys.stderr)
            return 1
        old_price = route["publicFareSGD"]
        route["publicFareSGD"] = raw_price
        route["publicFareHighSGD"] = max(raw_price, route.get("publicFareHighSGD", raw_price))
        route["source"] = "manual_live"
        route["sourceLabel"] = f"Manual Live Check ({today_str})"
        if args.note:
            route["bestWindowNote"] = args.note
        # Update SQ entry in airlines array if present
        for a in route.get("airlines", []):
            if a.get("isSQ"):
                a["priceSGD"] = raw_price
        fares_data["lastUpdated"] = now.isoformat(timespec="seconds")
        fares_data["updaterMode"] = "manual_live"
        append_history_snapshot(history, fares_data, today_str, f"Manual Check ({today_str})", "manual_live")
        save_json(FARES_PATH, fares_data)
        save_json(HISTORY_PATH, history)
        print(f"Updated {code}: SGD {old_price} -> SGD {raw_price}")
        return 0

    serpapi_key = os.environ.get("SERPAPI_KEY", "").strip()
    updated_count = 0
    default_pairs = [
        ("2027-03-10", "2027-03-24"),
        ("2027-03-14", "2027-03-23"),
        ("2027-03-15", "2027-03-25"),
    ]

    for route in fares_data["routes"]:
        code = route["code"]
        if args.depart and args.return_date:
            pairs = [(args.depart, args.return_date)]
        else:
            own = (
                route.get("sampleDepartDate", "2027-03-14"),
                route.get("sampleReturnDate", "2027-03-24"),
            )
            pairs = [own] + [p for p in default_pairs if p != own]

        merged: list[dict[str, Any]] = []
        last_status = "skipped"

        for dep, ret in pairs:
            rows: list[dict[str, Any]] = []
            status = "skipped"
            if args.provider in ("auto", "serpapi") and serpapi_key:
                rows, status = fetch_via_serpapi(origin, code, dep, ret, serpapi_key)
            elif args.provider in ("auto", "fast_flights"):
                rows, status = fetch_via_fast_flights(origin, code, dep, ret)

            if rows:
                merged = merge_airline_rows(merged, rows)
                last_status = status
            elif last_status == "skipped":
                last_status = status

        if merged:
            # Always keep cheapest SQ entry as the route's main SQ anchor
            sq_rows = [a for a in merged if a.get("isSQ")]
            if sq_rows:
                best_sq = min(sq_rows, key=lambda x: x["priceSGD"])
                dep, ret = best_sq["departDate"], best_sq["returnDate"]
                days = (dt.date.fromisoformat(ret) - dt.date.fromisoformat(dep)).days + 1
                route["publicFareSGD"] = best_sq["priceSGD"]
                route["publicFareHighSGD"] = best_sq["priceSGD"]
                route["sampleDepartDate"] = dep
                route["sampleReturnDate"] = ret
                route["sampleDays"] = days
                route["bestWindowNote"] = f"Cheapest live SQ non-stop: {dep} to {ret} ({days} days)"
            route["airlines"] = merged
            route["source"] = "live_feed"
            route["sourceLabel"] = f"Live Multi-Airline ({today_str})"
            updated_count += 1
            alt_summary = ", ".join(f"{a['airline']} {a['priceSGD']}" for a in merged[:3])
            print(f"[LIVE] {code}: SQ={route['publicFareSGD']} | {len(merged)} airlines ({alt_summary})")
        else:
            print(f"[KEEP] {code}: SGD {route['publicFareSGD']} ({last_status})")

    fares_data["lastUpdated"] = now.isoformat(timespec="seconds")
    if updated_count > 0:
        fares_data["updaterMode"] = "live_feed"
        fares_data["notes"] = f"Updated {updated_count}/{len(fares_data['routes'])} routes with multi-airline live fares on {today_str}."
        append_history_snapshot(history, fares_data, today_str, f"Daily Auto ({today_str})", "live_feed")
    else:
        fares_data["updaterMode"] = "pdf_memory_seed"
        fares_data["notes"] = f"Checked {today_str}: preserved last verified fares."

    save_json(FARES_PATH, fares_data)
    save_json(HISTORY_PATH, history)
    print(f"Done. Live updated: {updated_count}/{len(fares_data['routes'])}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
