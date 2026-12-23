import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import type { TripUpdate } from "./live.js";

const DIR = path.join(process.cwd(), "data", "gtfs");

function readCsv(name: string): Record<string, string>[] {
  const raw = fs.readFileSync(path.join(DIR, name), "utf8");
  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    relax_quotes: true,
  }) as Record<string, string>[];
}

type Trip = { routeId: string; serviceId: string; headsign: string };
type StopTime = { tripId: string; sec: number; seq: number };

export type Schedule = {
  routes: Map<string, string>;
  trips: Map<string, Trip>;
  services: Map<string, Set<string>>;
  byStop: Map<string, StopTime[]>;
  firstDate: string;
  lastDate: string;
};

export function toSeconds(t: string): number {
  const [h = "0", m = "0", s = "0"] = t.trim().split(":");
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function formatTime(sec: number): string {
  const h = Math.floor(sec / 3600) % 24;
  const m = Math.floor((sec % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function loadSchedule(): Schedule {
  const routes = new Map<string, string>();
  for (const r of readCsv("routes.txt")) {
    const id = r.route_id ?? "";
    routes.set(id, r.route_short_name || r.route_long_name || id);
  }

  const trips = new Map<string, Trip>();
  for (const t of readCsv("trips.txt")) {
    trips.set(t.trip_id ?? "", {
      routeId: t.route_id ?? "",
      serviceId: t.service_id ?? "",
      headsign: t.trip_headsign ?? "",
    });
  }

  const services = new Map<string, Set<string>>();
  let firstDate = "99999999";
  let lastDate = "00000000";
  for (const c of readCsv("calendar_dates.txt")) {
    const date = c.date ?? "";
    if (!date) continue;
    if (date < firstDate) firstDate = date;
    if (date > lastDate) lastDate = date;
    let set = services.get(date);
    if (!set) {
      set = new Set<string>();
      services.set(date, set);
    }
    if (c.exception_type === "1") set.add(c.service_id ?? "");
    if (c.exception_type === "2") set.delete(c.service_id ?? "");
  }

  const byStop = new Map<string, StopTime[]>();
  for (const st of readCsv("stop_times.txt")) {
    const stopId = st.stop_id ?? "";
    const time = st.departure_time || st.arrival_time || "";
    if (!stopId || !time) continue;
    let list = byStop.get(stopId);
    if (!list) {
      list = [];
      byStop.set(stopId, list);
    }
    list.push({ tripId: st.trip_id ?? "", sec: toSeconds(time), seq: Number(st.stop_sequence) });
  }
  for (const list of byStop.values()) list.sort((a, b) => a.sec - b.sec);

  return { routes, trips, services, byStop, firstDate, lastDate };
}

export function departuresAt(
  schedule: Schedule,
  stopId: string,
  date: string,
  nowSec: number,
  updates: Map<string, TripUpdate>,
  limit = 8
) {
  const active = schedule.services.get(date);
  const nowEpoch = Date.now() / 1000;
  const found: { route: string; headsign: string; sec: number; live: boolean }[] = [];

  for (const st of schedule.byStop.get(stopId) ?? []) {
    // look back an hour, because a late bus may not have arrived yet
    if (st.sec < nowSec - 3600) continue;
    const trip = schedule.trips.get(st.tripId);
    if (!trip || !active?.has(trip.serviceId)) continue;

    const update = updates.get(st.tripId);
    if (update?.canceled) continue;
    const at = update?.stops.find((s) =>
      s.stopId ? s.stopId === stopId : s.stopSequence === st.seq
    );
    if (at?.skipped) continue;

    let sec = st.sec;
    let live = false;
    if (at?.time) {
      sec = nowSec + (at.time - nowEpoch);
      live = true;
    } else if (at && at.delay !== null) {
      sec = st.sec + at.delay;
      live = true;
    }
    if (sec < nowSec) continue;

    found.push({
      route: schedule.routes.get(trip.routeId) ?? trip.routeId,
      headsign: trip.headsign,
      sec,
      live,
    });
  }

  return found
    .sort((a, b) => a.sec - b.sec)
    .slice(0, limit)
    .map((d) => ({
      route: d.route,
      headsign: d.headsign,
      time: formatTime(d.sec),
      inMinutes: Math.round((d.sec - nowSec) / 60),
      live: d.live,
    }));
}