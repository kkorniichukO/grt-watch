import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { fetchBuffer } from "./grtFetch.js";

const URL = "https://webapps.regionofwaterloo.ca/api/grt-routes/api/staticfeeds/1";
const REQUIRED = ["stops.txt", "routes.txt", "trips.txt", "stop_times.txt", "calendar_dates.txt", "shapes.txt"];

// Downloads the schedule and replaces data/gtfs only if the download is complete
export async function updateGtfs() {
  const data = path.join(process.cwd(), "data");
  const next = path.join(data, "gtfs-new");
  const current = path.join(data, "gtfs");

  const zip = new AdmZip(Buffer.from(await fetchBuffer(URL, 60_000)));
  fs.rmSync(next, { recursive: true, force: true });
  zip.extractAllTo(next, true);

  const missing = REQUIRED.filter((f) => !fs.existsSync(path.join(next, f)));
  if (missing.length > 0) throw new Error(`Schedule is missing ${missing.join(", ")}`);

  fs.rmSync(current, { recursive: true, force: true });
  fs.renameSync(next, current);
}