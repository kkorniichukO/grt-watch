import { useEffect, useState, useSyncExternalStore } from "react";
import {
  getDepartures,
  getFavourites,
  subscribe,
  toggleFavourite,
  type Stop,
} from "./favourites";

function NextBuses({ stopId }: { stopId: string }) {
  const [text, setText] = useState("Loading...");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await getDepartures(stopId);
        if (cancelled) return;
        const next = data.departures
          .slice(0, 2)
          .map((d: any) => `${d.route} in ${d.inMinutes} min${d.live ? " ●" : ""}`)
          .join(", ");
        setText(next || (data.noService ? "No schedule for today" : "No more buses today"));
      } catch {
        if (!cancelled) setText("Couldn't load departures");
      }
    }
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [stopId]);

  return <div style={{ fontSize: 12, color: "#555" }}>{text}</div>;
}

export default function FavouritesPanel({ onSelect }: { onSelect: (stop: Stop) => void }) {
  const favourites = useSyncExternalStore(subscribe, getFavourites);

  return (
    <div style={{ marginTop: 10, maxHeight: "45vh", overflowY: "auto" }}>
      <strong>Favourite stops</strong>
      {favourites.length === 0 && (
        <div style={{ fontSize: 12, color: "#555" }}>
          Click a stop, then press Save to add it here.
        </div>
      )}
      {favourites.map((s) => (
        <div key={s.id} style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <div style={{ flex: 1, cursor: "pointer" }} onClick={() => onSelect(s)}>
            <div>{s.name}</div>
            <NextBuses stopId={s.id} />
          </div>
          <button aria-label={`Remove ${s.name}`} onClick={() => toggleFavourite(s)}>
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}