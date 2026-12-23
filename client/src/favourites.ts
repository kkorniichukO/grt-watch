// Uses the same host as the page, so it also works from your phone
export const API = `http://${window.location.hostname}:3001/api`;

// Leave empty to use today's date and time.
// For testing at odd hours, use: "?time=08:00"
export const DEPARTURES_QUERY = "";

export type Stop = {
  id: string;
  code: string;
  name: string;
  lat: number;
  lon: number;
};

export type DeparturesResponse = {
  noService: boolean;
  coverage: { first: string; last: string };
  departures: { route: string; headsign: string; time: string; inMinutes: number; live: boolean }[];
};

export async function getDepartures(stopId: string): Promise<DeparturesResponse> {
  const res = await fetch(
    `${API}/stops/${encodeURIComponent(stopId)}/departures${DEPARTURES_QUERY}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const KEY = "grt-watch:favourites";

function read(): Stop[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

let favourites = read();
const listeners = new Set<() => void>();

export const getFavourites = () => favourites;
export const isFavourite = (id: string) => favourites.some((s) => s.id === id);

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function toggleFavourite(stop: Stop) {
  favourites = isFavourite(stop.id)
    ? favourites.filter((s) => s.id !== stop.id)
    : [...favourites, stop];
  try {
    localStorage.setItem(KEY, JSON.stringify(favourites));
  } catch {
    // storage is unavailable: favourites last until the page closes
  }
  listeners.forEach((l) => l());
}