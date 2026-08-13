import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

interface Warehouse {
  id: number;
  name: string;
  lat: number;
  lng: number;
  geofence_radius_m: number;
}

interface Driver {
  id: number;
  name: string;
  truck_ton: number;
  preferred_cargo_type: string;
}

interface StatusLog {
  id: number;
  delivery_id: number;
  status: string;
  timestamp: string;
  source: "auto" | "manual";
}

interface Delivery {
  id: number;
  driver_id: number | null;
  warehouse_id: number;
  warehouse_name?: string;
  status: string;
  cargo_ton: number;
  cargo_type: string;
  origin_lat: number;
  origin_lng: number;
  dest_lat: number;
  dest_lng: number;
  driver_lat?: number;
  driver_lng?: number;
  geofence_radius_m?: number;
  eta: string;
  created_at: string;
}

// Distance helper in meters
function getDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  if (!lat1 || !lng1 || !lat2 || !lng2) return Infinity;
  const R = 6371e3;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) *
      Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// In-Memory Seed Data according to PRD Section 11
const warehouses: Warehouse[] = [
  { id: 1, name: "서울 남부물류센터", lat: 37.4837, lng: 127.0324, geofence_radius_m: 200 }
];

const drivers: Driver[] = [
  { id: 1, name: "김철수", truck_ton: 5, preferred_cargo_type: "파레트" },
  { id: 2, name: "이영희", truck_ton: 2.5, preferred_cargo_type: "까대기" }
];

let deliveries: Delivery[] = [
  {
    id: 1,
    driver_id: 1,
    warehouse_id: 1,
    warehouse_name: "서울 남부물류센터",
    status: "ACCEPTED",
    cargo_ton: 5,
    cargo_type: "파레트",
    origin_lat: 37.5665,
    origin_lng: 126.9780,
    dest_lat: 37.4837,
    dest_lng: 127.0324,
    driver_lat: 37.5660,
    driver_lng: 126.9785,
    geofence_radius_m: 200,
    eta: "14:00",
    created_at: new Date().toISOString()
  },
  {
    id: 2,
    driver_id: 2,
    warehouse_id: 1,
    warehouse_name: "서울 남부물류센터",
    status: "IN_TRANSIT",
    cargo_ton: 2.5,
    cargo_type: "까대기",
    origin_lat: 37.5665,
    origin_lng: 126.9780,
    dest_lat: 37.4837,
    dest_lng: 127.0324,
    driver_lat: 37.5000,
    driver_lng: 127.0000,
    geofence_radius_m: 200,
    eta: "14:10",
    created_at: new Date().toISOString()
  },
  {
    id: 3,
    driver_id: null,
    warehouse_id: 1,
    warehouse_name: "서울 남부물류센터",
    status: "ACCEPTED",
    cargo_ton: 5,
    cargo_type: "파레트",
    origin_lat: 37.5500,
    origin_lng: 126.9900,
    dest_lat: 37.4837,
    dest_lng: 127.0324,
    driver_lat: 37.5500,
    driver_lng: 126.9900,
    geofence_radius_m: 200,
    eta: "14:15",
    created_at: new Date().toISOString()
  },
  {
    id: 4,
    driver_id: null,
    warehouse_id: 1,
    warehouse_name: "서울 남부물류센터",
    status: "ACCEPTED",
    cargo_ton: 11,
    cargo_type: "파레트",
    origin_lat: 37.5400,
    origin_lng: 127.0100,
    dest_lat: 37.4837,
    dest_lng: 127.0324,
    driver_lat: 37.5400,
    driver_lng: 127.0100,
    geofence_radius_m: 200,
    eta: "14:20",
    created_at: new Date().toISOString()
  }
];

let logIdCounter = 1;
let statusLogs: StatusLog[] = [
  { id: logIdCounter++, delivery_id: 1, status: "ACCEPTED", timestamp: new Date(Date.now() - 35 * 60000).toISOString(), source: "manual" },
  { id: logIdCounter++, delivery_id: 2, status: "ACCEPTED", timestamp: new Date(Date.now() - 60 * 60000).toISOString(), source: "manual" },
  { id: logIdCounter++, delivery_id: 2, status: "ARRIVED_ORIGIN", timestamp: new Date(Date.now() - 50 * 60000).toISOString(), source: "auto" },
  { id: logIdCounter++, delivery_id: 2, status: "WAITING_LOAD", timestamp: new Date(Date.now() - 48 * 60000).toISOString(), source: "manual" },
  { id: logIdCounter++, delivery_id: 2, status: "LOADING", timestamp: new Date(Date.now() - 40 * 60000).toISOString(), source: "manual" },
  { id: logIdCounter++, delivery_id: 2, status: "LOADED", timestamp: new Date(Date.now() - 20 * 60000).toISOString(), source: "manual" },
  { id: logIdCounter++, delivery_id: 2, status: "IN_TRANSIT", timestamp: new Date(Date.now() - 15 * 60000).toISOString(), source: "manual" }
];

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  
  // Get Driver Profile
  app.get("/api/drivers/:id/profile", (req, res) => {
    const driverId = parseInt(req.params.id, 10);
    const driver = drivers.find(d => d.id === driverId) || drivers[0];
    res.json(driver);
  });

  // Get Active Delivery for Driver
  app.get("/api/drivers/:id/active-delivery", (req, res) => {
    const driverId = parseInt(req.params.id, 10);
    const active = deliveries.find(d => d.driver_id === driverId && d.status !== "COMPLETED");
    
    if (!active) {
      return res.status(404).json({ error: "활성 배차가 없습니다." });
    }

    const logs = statusLogs.filter(l => l.delivery_id === active.id);
    res.json({ delivery: active, logs });
  });

  // Post Delivery Status Transition
  app.post("/api/deliveries/:id/status", (req, res) => {
    const deliveryId = parseInt(req.params.id, 10);
    const { status, source = "manual", timestamp = new Date().toISOString() } = req.body;

    const delivery = deliveries.find(d => d.id === deliveryId);
    if (!delivery) {
      return res.status(404).json({ error: "배차 항목을 찾을 수 없습니다." });
    }

    delivery.status = status;
    const newLog: StatusLog = {
      id: logIdCounter++,
      delivery_id: deliveryId,
      status,
      timestamp,
      source
    };
    statusLogs.push(newLog);

    res.json({ success: true, delivery, log: newLog });
  });

  // Post Driver Location & Check Geofence
  app.post("/api/deliveries/:id/location", (req, res) => {
    const deliveryId = parseInt(req.params.id, 10);
    const { lat, lng } = req.body;

    const delivery = deliveries.find(d => d.id === deliveryId);
    if (!delivery) {
      return res.status(404).json({ error: "배차 항목을 찾을 수 없습니다." });
    }

    delivery.driver_lat = lat;
    delivery.driver_lng = lng;

    let updated = false;
    let newStatus = delivery.status;

    const radius = delivery.geofence_radius_m || 200;

    // Origin Geofence
    if (delivery.status === "ACCEPTED") {
      const dist = getDistance(lat, lng, delivery.origin_lat, delivery.origin_lng);
      if (dist <= radius) {
        delivery.status = "ARRIVED_ORIGIN";
        newStatus = "ARRIVED_ORIGIN";
        statusLogs.push({
          id: logIdCounter++,
          delivery_id: deliveryId,
          status: "ARRIVED_ORIGIN",
          timestamp: new Date().toISOString(),
          source: "auto"
        });
        updated = true;
      }
    } 
    // Destination Geofence
    else if (delivery.status === "IN_TRANSIT" || delivery.status === "LOADED") {
      const dist = getDistance(lat, lng, delivery.dest_lat, delivery.dest_lng);
      if (dist <= radius) {
        delivery.status = "ARRIVED_DEST";
        newStatus = "ARRIVED_DEST";
        statusLogs.push({
          id: logIdCounter++,
          delivery_id: deliveryId,
          status: "ARRIVED_DEST",
          timestamp: new Date().toISOString(),
          source: "auto"
        });
        updated = true;
      }
    }

    res.json({ success: true, updated, newStatus, delivery });
  });

  // Post Simulate Arrival (For Demo)
  app.post("/api/deliveries/:id/simulate-arrival", (req, res) => {
    const deliveryId = parseInt(req.params.id, 10);
    const delivery = deliveries.find(d => d.id === deliveryId);

    if (!delivery) {
      return res.status(404).json({ error: "배차 항목을 찾을 수 없습니다." });
    }

    if (delivery.status === "ACCEPTED") {
      delivery.driver_lat = delivery.origin_lat;
      delivery.driver_lng = delivery.origin_lng;
      delivery.status = "ARRIVED_ORIGIN";
      statusLogs.push({
        id: logIdCounter++,
        delivery_id: deliveryId,
        status: "ARRIVED_ORIGIN",
        timestamp: new Date().toISOString(),
        source: "auto"
      });
    } else if (delivery.status === "IN_TRANSIT" || delivery.status === "LOADED") {
      delivery.driver_lat = delivery.dest_lat;
      delivery.driver_lng = delivery.dest_lng;
      delivery.status = "ARRIVED_DEST";
      statusLogs.push({
        id: logIdCounter++,
        delivery_id: deliveryId,
        status: "ARRIVED_DEST",
        timestamp: new Date().toISOString(),
        source: "auto"
      });
    }

    res.json({ success: true, delivery });
  });

  // Post Accept Unassigned Job
  app.post("/api/deliveries/:id/accept", (req, res) => {
    const deliveryId = parseInt(req.params.id, 10);
    const { driverId } = req.body;

    const delivery = deliveries.find(d => d.id === deliveryId);
    if (!delivery) {
      return res.status(404).json({ error: "배차 항목을 찾을 수 없습니다." });
    }

    delivery.driver_id = driverId;
    delivery.status = "ACCEPTED";
    statusLogs.push({
      id: logIdCounter++,
      delivery_id: deliveryId,
      status: "ACCEPTED",
      timestamp: new Date().toISOString(),
      source: "manual"
    });

    res.json({ success: true, delivery });
  });

  // Warehouse Dashboard Data
  app.get("/api/warehouses/:id/dashboard", (req, res) => {
    const warehouseId = parseInt(req.params.id, 10);
    const warehouse = warehouses.find(w => w.id === warehouseId) || warehouses[0];

    const warehouseDeliveries = deliveries.filter(d => d.warehouse_id === warehouseId).map(d => {
      const driver = drivers.find(drv => drv.id === d.driver_id);
      return {
        ...d,
        driver_name: driver ? driver.name : null,
        lat: d.driver_lat || d.origin_lat,
        lng: d.driver_lng || d.origin_lng
      };
    });

    const todayCount = warehouseDeliveries.length;
    const unloadingCount = warehouseDeliveries.filter(d => ["WAITING_UNLOAD", "UNLOADING", "ARRIVED_DEST"].includes(d.status)).length;
    const avgWaitTime = 25; // average wait time in minutes

    // Congestion Banner Rule (PRD 6-2):
    // 1. Within 2 hours window
    // 2. 30-min bucket grouping
    // 3. Same cargo_type >= 2
    let congestionBanner: string | null = null;
    const buckets: { [key: string]: { [cargoType: string]: number } } = {};

    warehouseDeliveries.forEach(del => {
      if (!del.eta) return;
      let timeStr = del.eta;
      if (timeStr.includes("T")) {
        timeStr = timeStr.split("T")[1].substring(0, 5);
      }
      const [h, m] = timeStr.split(":").map(Number);
      if (isNaN(h) || isNaN(m)) return;

      const currentMins = h * 60 + m;
      const bucketStartMins = Math.floor(currentMins / 30) * 30;
      const sh = String(Math.floor(bucketStartMins / 60)).padStart(2, "0");
      const sm = String(bucketStartMins % 60).padStart(2, "0");
      const bucketEndMins = bucketStartMins + 30;
      const eh = String(Math.floor(bucketEndMins / 60)).padStart(2, "0");
      const em = String(bucketEndMins % 60).padStart(2, "0");

      const key = `${sh}:${sm}~${eh}:${em}`;
      if (!buckets[key]) buckets[key] = {};
      const ctype = del.cargo_type || "파레트";
      buckets[key][ctype] = (buckets[key][ctype] || 0) + 1;
    });

    for (const bucketKey of Object.keys(buckets)) {
      for (const ctype of Object.keys(buckets[bucketKey])) {
        if (buckets[bucketKey][ctype] >= 2) {
          congestionBanner = `⚠️ ${bucketKey} ${ctype} 하역 차량 ${buckets[bucketKey][ctype]}대 예정 — 지게차 추가 배치 권장`;
          break;
        }
      }
      if (congestionBanner) break;
    }

    res.json({
      warehouse,
      deliveries: warehouseDeliveries,
      todayCount,
      unloadingCount,
      avgWaitTime,
      congestionBanner
    });
  });

  // Driver Report (MyPage)
  app.get("/api/drivers/:id/report", (req, res) => {
    const driverId = parseInt(req.params.id, 10);
    
    // Include completed or historical deliveries
    const completedList = deliveries.filter(d => d.driver_id === driverId).map(d => {
      // Calculate wait time
      const logs = statusLogs.filter(l => l.delivery_id === d.id);
      const arrOrigin = logs.find(l => l.status === "ARRIVED_ORIGIN");
      const loading = logs.find(l => l.status === "LOADING");
      const arrDest = logs.find(l => l.status === "ARRIVED_DEST");
      const unloading = logs.find(l => l.status === "UNLOADING");

      let waitMins = 15; // default fallback
      if (arrOrigin && loading) {
        const diff = (new Date(loading.timestamp).getTime() - new Date(arrOrigin.timestamp).getTime()) / 60000;
        if (diff > 0) waitMins += Math.round(diff);
      }
      if (arrDest && unloading) {
        const diff = (new Date(unloading.timestamp).getTime() - new Date(arrDest.timestamp).getTime()) / 60000;
        if (diff > 0) waitMins += Math.round(diff);
      }

      const billingAmount = Math.max(0, Math.floor((waitMins - 30) / 60 * 15000));

      return {
        id: d.id,
        warehouse_name: d.warehouse_name || "서울 남부물류센터",
        date: d.created_at ? d.created_at.substring(0, 10) : "2026-08-09",
        waitTimeMinutes: waitMins,
        billingAmount
      };
    });

    const totalWaitMins = completedList.reduce((acc, cur) => acc + cur.waitTimeMinutes, 0);
    const totalBillingAmount = completedList.reduce((acc, cur) => acc + cur.billingAmount, 0);

    const hours = Math.floor(totalWaitMins / 60);
    const mins = totalWaitMins % 60;
    const totalWaitTimeText = hours > 0 ? `${hours}시간 ${mins}분` : `${mins}분`;

    res.json({
      totalWaitTimeMinutes: totalWaitMins,
      totalWaitTimeText,
      totalBillingAmount,
      completedDeliveries: completedList
    });
  });

  // Driver Job Recommendations
  app.get("/api/drivers/:id/recommendations", (req, res) => {
    const driverId = parseInt(req.params.id, 10);
    const driver = drivers.find(d => d.id === driverId) || drivers[0];

    // Filter unassigned deliveries where cargo_ton <= driver.truck_ton
    const candidates = deliveries.filter(d => d.driver_id === null && d.cargo_ton <= driver.truck_ton).map(d => {
      const cargoMatched = d.cargo_type === driver.preferred_cargo_type;
      const routeMatched = true; // matches recent route
      let score = 50;
      if (cargoMatched) score += 30;
      if (routeMatched) score += 20;

      return {
        id: d.id,
        warehouse_name: d.warehouse_name || "서울 남부물류센터",
        eta: d.eta,
        cargo_ton: d.cargo_ton,
        cargo_type: d.cargo_type,
        cargoMatched,
        routeMatched,
        score,
        avgWaitTimeMinutes: 38,
        sampleCount: 10
      };
    });

    candidates.sort((a, b) => b.score - a.score);
    res.json(candidates);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
