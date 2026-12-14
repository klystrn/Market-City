import bakedLayout from "@/data/layouts/tokyo.json";
import bakedFabric from "@/data/fabric/tokyo.json";
import { createPlots } from "../city";
import {
  landmarks,
  sectors,
  cityRoads,
  mainland,
  islands,
  waterOutline,
  channels,
} from "../geography";
import { civicSites } from "../civic";
import type { CityDefinition, CityLandmark } from "./types";
// Generated models and market readings for Tokyo's landmarks, keyed by the
// sector a landmark identifies or by its civic site id.
const extras: Record<string, Partial<CityLandmark>> = {
  communications: {
    role: "index",
    height: 28,
    model: { file: "tokyo-tower" },
  },
  financials: { role: "session", height: 9, model: { file: "tse" } },
  consumer: { height: 22, model: { file: "scramble" } },
  staples: { height: 7, model: { file: "toyosu" } },
  park: { kind: "park", role: "breadth", width: 50, depth: 40 },
  station: { height: 9, model: { file: "tokyo-station" } },
};
// Tokyo — Nasdaq-100.
//
// The original layout, unchanged: inland sprawl, eastern river wards, a
// southeastern bay carrying three sector islands, an elevated rail loop and
// Mount Fuji behind the skyline. Sector towns hold subsector streets.
//
// Tokyo keeps its bespoke terrain, seasons and civic buildings rather than the
// shared city renderer, so its geography module stays the source of truth.
const tokyoLandmarks: CityLandmark[] = [
  ...landmarks.map((l) => ({
    id: l.sector,
    name: l.name,
    x: l.x,
    z: l.z,
    radius: l.radius,
    kind: "tower" as const,
    sector: l.sector,
    ...extras[l.sector],
  })),
  ...civicSites.map((c) => ({
    id: c.id,
    name: c.name,
    x: c.x,
    z: c.z,
    radius: c.radius,
    kind: "museum" as const,
    ...extras[c.id],
  })),
];
export const tokyo: CityDefinition = {
  id: "tokyo",
  name: "Tokyo",
  region: "Japan",
  universe: "nasdaq100",
  tagline: "Sector towns and subsector streets",
  tierNoun: "Town",
  layoutNote:
    "Each sector is a town and each subsector a street, with Mount Fuji behind the skyline.",
  tiers: sectors.map((s, i) => ({ id: s.id, name: s.short, rank: i + 1 })),
  districts: sectors,
  landmarks: tokyoLandmarks,
  land: [mainland, ...islands],
  water: [waterOutline, ...channels],
  roads: () => cityRoads(),
  createPlots,
  // A town's band is the edge of its ground.
  tierOutline: (tierId) => {
    const town = sectors.find((s) => s.id === tierId);
    if (!town) return [];
    const w = town.width / 2 + 1.5,
      d = town.depth / 2 + 1.5;
    return [
      [town.x - w, town.z - d],
      [town.x + w, town.z - d],
      [town.x + w, town.z + d],
      [town.x - w, town.z + d],
      [town.x - w, town.z - d],
    ];
  },
  bakedLayout,
  bakedFabric,
  // Measured 67 lots, 15 landmarks, 192 road segments, 33 labels.
  budget: {
    lots: 120,
    landmarks: 24,
    roadSegments: 260,
    labels: 60,
    fabric: 520,
  },
  surround: "sea",
  // Marunouchi by Tokyo Station, the Shibuya cluster, and the office blocks
  // round the exchange at Kabutocho; the rest of the city stays low.
  skyline: [
    { x: -87, z: -113, radius: 22, lift: 1.1 },
    { x: 16, z: -5, radius: 16, lift: 1 },
    { x: -28, z: -9, radius: 14, lift: 0.8 },
  ],
  geo: { latitude: 35.68, longitude: 139.77, timeZone: "Asia/Tokyo" },
  camera: {
    offset: [270, 285, 330],
    target: [-12, 0, -12],
    overviewDivisor: [330, 245],
    overviewMax: 4.2,
  },
  bespokeTerrain: true,
};
