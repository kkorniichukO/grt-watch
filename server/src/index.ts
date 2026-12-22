import express from "express";
import cors from "cors";
import * as GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { loadStops, nearbyStops, type Stop } from "./stops";
import { loadSchedule, departuresAt, toSeconds, type Schedule } from "./schedule.js";
import { loadRoutePaths, simulateBuses, type RoutePath } from "./shapes.js";
import { fetchBuffer } from "./grtFetch.js";
import { truncateSync } from "fs";

const VEHICLES_URL =
  "https://webapps.regionofwaterloo.ca/api/grt-routes/api/vehiclepositions/1";
const USE_MOCK = false; // set to false to use the real GRT feed
const POLL_MS = USE_MOCK ? 3_000 : 15_000;
const PORT = 3001;

type Vehicle = {
  id: string;
  routeId: string | null;
  tripId: string | null;
  lat: number;
  lon: number;
  bearing: number | null;
  timestamp?: number | null;
};

let vehicles: Vehicle[] = [];
let lastUpdated: number | null = null;
const MAX_AGE_S = 300;
let feedTimestamp: number | null = null;

async function refreshVehicles() {
    if (USE_MOCK) {
      vehicles = paths.length > 0 ? simulateBuses(paths, Date.now()) : mockVehicles();
      lastUpdated = Date.now();
      return;
    }
    try {
      const buffer = await fetchBuffer(VEHICLES_URL);
      const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(buffer);
  
      feedTimestamp = feed.header.timestamp ? Number(feed.header.timestamp) : null;
      const nowS = Date.now() / 1000;
  
      const all: Vehicle[] = feed.entity.flatMap((e) => {
        const v = e.vehicle;
        if (!v?.position) return [];
        return [
          {
            id: v.vehicle?.id ?? e.id,
            routeId: v.trip?.routeId ?? null,
            tripId: v.trip?.tripId ?? null,
            lat: v.position.latitude,
            lon: v.position.longitude,
            bearing: v.position.bearing ?? null,
            timestamp: Number(v.timestamp ?? feedTimestamp ?? 0),
          },
        ];
      });
  
      vehicles = all.filter((v) => v.timestamp && nowS - v.timestamp <= MAX_AGE_S);
      lastUpdated = Date.now();
      console.log(`Updated: ${vehicles.length} fresh of ${all.length} vehicles in feed`);
    } catch (err) {
      console.error("Failed to refresh vehicles:", err);
    }
  }

function mockVehicles(): Vehicle[] {
    const t = Date.now() / 1000;
    const loops = [
      { routeId: "7", lat: 43.4723, lon: -80.5449, radius: 0.012, speed: 0.02 },
      { routeId: "8", lat: 43.4643, lon: -80.5204, radius: 0.015, speed: 0.015 },
      { routeId: "301", lat: 43.4516, lon: -80.4925, radius: 0.02, speed: 0.01 },
    ];

    return loops.flatMap((r) =>
      [0, 1, 2].map((i) => {
        const angle = t * r.speed + (i * 2 * Math.PI) / 3;
        return {
          id: `${r.routeId}-${i}`,
          routeId: r.routeId,
          tripId: null,
          lat: r.lat + Math.sin(angle) * r.radius,
          lon: r.lon + Math.cos(angle) * r.radius * 1.4,
          bearing: Math.round(((angle * 180) / Math.PI + 90) % 360),
        };
      })
    );
}
        


let stops: Stop[] = [];
try {
    stops = loadStops();
    console.log(`Loaded ${stops.length} stops`);
} catch (err) {
    console.error("Could not load stops.txt. Did you download the GTFS data?", err);
}

let schedule: Schedule | null = null;

try{
    schedule = loadSchedule();
    console.log(
        `Loaded schedule: ${schedule.routes.size} trips, service dates ${schedule.firstDate}-${schedule.lastDate}`
    );
} catch (err){
    console.warn("Could not load schedule files.", err);
}

function torontoNow() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    }).formatToParts(new Date());

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";

    return {
        date: `${get("year")}${get("month")}${get("day")}`,
        time: Number(get("hour")) * 3600 + Number(get("minute")) * 60 + Number(get("second")),
    }
}

let paths: RoutePath[] = [];
try {
    paths = loadRoutePaths();
    console.log(`Loaded ${paths.length} route paths`);
} catch (err) {
    console.warn("Could not load route shapes.", err);
}

const app = express();
app.use(cors());


app.get("/api/vehicles", (req, res) => {
    const route = req.query.route as string | undefined;
    const data = route ? vehicles.filter((v) => v.routeId === route) : vehicles;
    res.json({ 
        lastUpdated,
        feedTimestamp,
        mock: USE_MOCK, 
        count: data.length, 
        vehicles: data,
    });
});

app.get("/api/routes/:id/shapes", (req, res) => {
    const id = String(req.params.id);
    const shapes = paths
        .filter((p) => p.routeId === id)
        .map((p) => p.points.map((pt) => [pt.lon, pt.lat]));
    res.json({ shapes });
  });

app.get("/api/stops/nearby", (req, res) =>{
    const lat = parseFloat(req.query.lat as string);
    const lon = parseFloat(req.query.lon as string);
    const radius = Math.min(parseFloat((req.query.radius as string) ?? "500") || 500, 2000);

    if(!Number.isFinite(lat) || !Number.isFinite(lon)) {
        res.status(400).json({ error: "Lat and lon are required numbers"});
        return;
    }

    res.json({ stops: nearbyStops(stops, lat, lon, radius) });
});

app.get("/api/stops/:id/departures", (req, res) => {
    if(!schedule) {
        res.status(503).json({ error: "Schedule data not loaded" });
        return;
    }

    const now = torontoNow();
    const dateParam = String(req.query.date ?? "");
    const timeParam = String(req.query.time ?? "");
    const date =  /^\d{8}$/.test(dateParam) ? dateParam : now.date;
    const nowSec = /^\d{1,2}:\d{2}$/.test(timeParam) ? toSeconds(timeParam) : now.time;

    const noService = !(schedule.services.get(date)?.size);
    res.json({
        stopId: String(req.params.id),
        date,
        noService,
        coverage: {first: schedule.firstDate, last: schedule.lastDate},
        departures: departuresAt(schedule, String(req.params.id), date, nowSec),
    });
});

app.get("/api/stops/bbox", (req, res) => {
    const west = parseFloat(String(req.query.west));
    const south = parseFloat(String(req.query.south));
    const east = parseFloat(String(req.query.east));
    const north = parseFloat(String(req.query.north));

    if (![west, south, east, north].every(Number.isFinite)) {
        res.status(400).json({ error: "west, south, east and north are required numbers" });
        return;
    }

    const LIMIT = 400;
    const inView = stops.filter(
        (s) => s.lon >= west && s.lon <= east && s.lat >= south && s.lat <= north
    );
    res.json({ truncated: inView.length > LIMIT, stops: inView.slice(0, LIMIT) });
});

app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
  refreshVehicles();
  setInterval(refreshVehicles, POLL_MS);
});