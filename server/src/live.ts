import * as GtfsRealtimeBidings from "gtfs-realtime-bindings";
import { fetchBuffer } from "./grtFetch.js";
import { Stop } from "./stops.js";
import e from "express";

const URL = "https://webapps.regionofwaterloo.ca/api/grt-routes/api/tripupdates/1";
const MAX_AGE_S = 300;

export type StopUpdate = {
    stopId: string;
    stopSequence: number;
    time: number | null;
    delay: number | null;
    skipped: boolean;
};

export type TripUpdate = { canceled: boolean; stops: StopUpdate[]};

let updates = new Map<string, TripUpdate>();
let feedTime = 0;

export function liveUpdates(): Map<string, TripUpdate> {
    return Date.now() / 1000 - feedTime <= MAX_AGE_S ? updates: new Map();
}

export async function refreshTripUpdates() {
    try {
        const feed = GtfsRealtimeBidings.transit_realtime.FeedMessage.decode(await fetchBuffer(URL));
        const next = new Map<string, TripUpdate>();

        for(const entity of feed.entity) {
            const u = entity.tripUpdate;
            const tripId = u?.trip?.tripId;

            if(!u || !tripId) continue;

            next.set(tripId, {
                canceled: u.trip.scheduleRelationship === 3,
                stops: (u.stopTimeUpdate ?? []).map((s) => {
                    const event = s.departure ?? s.arrival;
                    return {
                        stopId: s.stopId ?? "",
                        stopSequence: s.stopSequence ?? 0,
                        time: event?.time ? Number(event.time) : null,
                        delay: event && Object.hasOwn(event, "delay") ? Number(event.delay) : null,
                        skipped: s.scheduleRelationship === 1,
                    };
                }),
            });
        }

        updates = next;
        feedTime = Number(feed.header.timestamp?? 0);
    } catch (err) {
        console.error("Failed to refresh trip updates:", err);
    }
}