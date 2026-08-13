import React, { useState, useEffect, useRef } from "react";

declare global {
  interface Window {
    L: any;
  }
}

// ----------------------------------------------------------------------
// Interfaces & Types
// ----------------------------------------------------------------------

export interface StatusLog {
  id?: number;
  delivery_id?: number;
  status: string;
  timestamp: string;
  source: "auto" | "manual";
}

export interface Delivery {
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
  created_at?: string;
  driver_name?: string | null;
  lat?: number;
  lng?: number;
}

export interface DriverProfile {
  id: number;
  name: string;
  truck_ton: number;
  preferred_cargo_type: string;
}

export interface Step {
  status: string;
  label: string;
  isAuto: boolean;
  icon: string;
}

export interface Recommendation {
  id: number;
  warehouse_name: string;
  eta: string;
  score: number;
  cargoMatched: boolean;
  routeMatched: boolean;
  cargo_ton: number;
  cargo_type: string;
  avgWaitTimeMinutes: number;
  sampleCount: number;
}

export interface Warehouse {
  id: number;
  name: string;
  lat: number;
  lng: number;
  geofence_radius_m: number;
}

export interface DashboardData {
  warehouse: Warehouse;
  deliveries: Delivery[];
  todayCount: number;
  unloadingCount: number;
  avgWaitTime: number;
  congestionBanner: string | null;
}

// ----------------------------------------------------------------------
// Constants & Flow Rules
// ----------------------------------------------------------------------

const STEPS: Step[] = [
  { status: "ACCEPTED", label: "배차수락", isAuto: false, icon: "check_circle" },
  { status: "ARRIVED_ORIGIN", label: "상차지도착", isAuto: true, icon: "location_on" },
  { status: "WAITING_LOAD", label: "상차대기", isAuto: false, icon: "hourglass_empty" },
  { status: "LOADING", label: "상차중", isAuto: false, icon: "pending" },
  { status: "LOADED", label: "상차완료", isAuto: false, icon: "front_loader" },
  { status: "IN_TRANSIT", label: "운행중", isAuto: false, icon: "local_shipping" },
  { status: "ARRIVED_DEST", label: "하차지도착", isAuto: true, icon: "store" },
  { status: "WAITING_UNLOAD", label: "하차대기", isAuto: false, icon: "hourglass_empty" },
  { status: "UNLOADING", label: "하차중", isAuto: false, icon: "pending" },
  { status: "COMPLETED", label: "하차완료", isAuto: false, icon: "task_alt" }
];

const STATUS_ORDER = STEPS.map(s => s.status);

const DOCKS: string[] = ["A-01", "B-03", "A-04", "B-05", "A-02", "B-01"];
const getDockName = (deliveryId: number): string => DOCKS[(deliveryId - 1) % DOCKS.length];

const getStatusBadge = (status: string): string => {
  switch (status) {
    case "ACCEPTED": return "bg-amber-50 text-amber-700 border-amber-200";
    case "ARRIVED_ORIGIN": return "bg-blue-50 text-blue-700 border-blue-200";
    case "WAITING_LOAD": return "bg-purple-50 text-purple-700 border-purple-200";
    case "LOADING": return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "LOADED": return "bg-teal-50 text-teal-700 border-teal-200";
    case "IN_TRANSIT": return "bg-sky-50 text-sky-700 border-sky-200";
    case "ARRIVED_DEST": return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "WAITING_UNLOAD": return "bg-orange-50 text-orange-700 border-orange-200";
    case "UNLOADING": return "bg-rose-50 text-rose-700 border-rose-200";
    case "COMPLETED": return "bg-slate-50 text-slate-600 border-slate-200";
    default: return "bg-slate-50 text-slate-600 border-slate-200";
  }
};

// Distance calculation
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

// Congestion warning rule calculation for 2 hours ETA window
const getCongestionWarnings = (deliveries: Delivery[]): string[] => {
  const buckets: { [key: string]: { [cargoType: string]: number } } = {};
  const warnings: string[] = [];

  deliveries.forEach(del => {
    if (!del.eta) return;
    let timeStr = del.eta;
    if (timeStr.includes("T")) timeStr = timeStr.split("T")[1].substring(0, 5);
    const [hours, minutes] = timeStr.split(":").map(Number);
    if (isNaN(hours) || isNaN(minutes)) return;

    const currentMins = hours * 60 + minutes;
    const bucketStartHour = Math.floor(currentMins / 30) * 30;
    const sh = String(Math.floor(bucketStartHour / 60)).padStart(2, "0");
    const sm = String(bucketStartHour % 60).padStart(2, "0");
    const bucketEndMins = bucketStartHour + 30;
    const eh = String(Math.floor(bucketEndMins / 60)).padStart(2, "0");
    const em = String(bucketEndMins % 60).padStart(2, "0");
    const bucketKey = `${sh}:${sm}~${eh}:${em}`;

    if (!buckets[bucketKey]) buckets[bucketKey] = {};
    const ctype = del.cargo_type || "파레트";
    buckets[bucketKey][ctype] = (buckets[bucketKey][ctype] || 0) + 1;
  });

  Object.keys(buckets).forEach(bucketKey => {
    const cargoTypes = buckets[bucketKey];
    Object.keys(cargoTypes).forEach(ctype => {
      const count = cargoTypes[ctype];
      if (count >= 2) {
        warnings.push(`⚠️ ${bucketKey} ${ctype} 하역 차량 ${count}대 예정 — 지게차 추가 배치 권장`);
      }
    });
  });

  return warnings;
};

// ----------------------------------------------------------------------
// Map Components (Leaflet window.L wrapper + Interactive Fallback)
// ----------------------------------------------------------------------

interface CargoMapProps {
  origin: { lat: number; lng: number } | null;
  dest: { lat: number; lng: number } | null;
  driverLocation: { lat: number; lng: number } | null;
  geofenceRadius?: number;
}

function DriverMap({ origin, dest, driverLocation, geofenceRadius = 200 }: CargoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);

  const originCoords: [number, number] = origin?.lat && origin?.lng ? [origin.lat, origin.lng] : [37.5665, 126.9780];
  const destCoords: [number, number] = dest?.lat && dest?.lng ? [dest.lat, dest.lng] : [37.4837, 127.0324];
  const driverCoords: [number, number] | null = driverLocation?.lat && driverLocation?.lng ? [driverLocation.lat, driverLocation.lng] : null;

  useEffect(() => {
    if (!containerRef.current || !window.L) return;

    // Destroy existing map instance if any
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const L = window.L;
    const map = L.map(containerRef.current).setView(driverCoords || originCoords, 13);
    mapRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    // Origin Icon & Marker
    const originIcon = L.divIcon({
      html: `
        <div class="flex items-center justify-center w-8 h-8 rounded-full bg-white shadow-md border border-slate-200 text-center">
          <span class="material-symbols-outlined text-[18px] text-blue-600" style="line-height:28px;">location_on</span>
        </div>
      `,
      className: "custom-leaflet-icon",
      iconSize: [32, 32],
      iconAnchor: [16, 32]
    });
    L.marker(originCoords, { icon: originIcon }).addTo(map).bindPopup("<b>상차지 (Origin)</b>");
    L.circle(originCoords, { radius: geofenceRadius, color: "#2563EB", fillColor: "#2563EB", fillOpacity: 0.15, dashArray: "5, 5" }).addTo(map);

    // Destination Icon & Marker
    const destIcon = L.divIcon({
      html: `
        <div class="flex items-center justify-center w-8 h-8 rounded-full bg-white shadow-md border border-slate-200 text-center">
          <span class="material-symbols-outlined text-[18px] text-rose-600" style="line-height:28px;">store</span>
        </div>
      `,
      className: "custom-leaflet-icon",
      iconSize: [32, 32],
      iconAnchor: [16, 32]
    });
    L.marker(destCoords, { icon: destIcon }).addTo(map).bindPopup("<b>하차지 (Destination)</b>");
    L.circle(destCoords, { radius: geofenceRadius, color: "#E11D48", fillColor: "#E11D48", fillOpacity: 0.15, dashArray: "5, 5" }).addTo(map);

    // Driver Marker
    if (driverCoords) {
      const driverIcon = L.divIcon({
        html: `
          <div class="flex items-center justify-center w-9 h-9 rounded-full bg-indigo-600 shadow-lg border-2 border-white text-center text-white animate-bounce">
            <span class="material-symbols-outlined text-[18px]" style="line-height:32px;">local_shipping</span>
          </div>
        `,
        className: "custom-leaflet-icon-driver",
        iconSize: [36, 36],
        iconAnchor: [18, 36]
      });
      L.marker(driverCoords, { icon: driverIcon }).addTo(map).bindPopup("<b>차주 현재 위치</b>");
    }

    // Fit bounds
    const points: [number, number][] = [originCoords, destCoords];
    if (driverCoords) points.push(driverCoords);
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [originCoords[0], originCoords[1], destCoords[0], destCoords[1], driverCoords?.[0], driverCoords?.[1], geofenceRadius]);

  return (
    <div className="w-full h-[220px] rounded-2xl overflow-hidden border border-slate-200 shadow-inner relative z-10 bg-slate-50">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}

interface DashboardMapProps {
  warehouse: Warehouse | null | undefined;
  deliveries: Delivery[];
}

function DashboardMap({ warehouse, deliveries }: DashboardMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);

  const centerCoords: [number, number] = warehouse?.lat && warehouse?.lng ? [warehouse.lat, warehouse.lng] : [37.4837, 127.0324];
  const radius = warehouse?.geofence_radius_m || 200;

  const activeStatusList = ["ACCEPTED", "ARRIVED_ORIGIN", "WAITING_LOAD", "LOADING", "LOADED", "IN_TRANSIT", "ARRIVED_DEST"];
  const activeDeliveries = deliveries.filter(d => activeStatusList.includes(d.status));

  useEffect(() => {
    if (!containerRef.current || !window.L) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const L = window.L;
    const map = L.map(containerRef.current).setView(centerCoords, 13);
    mapRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    // Warehouse Marker
    const warehouseIcon = L.divIcon({
      html: `
        <div class="flex items-center justify-center w-10 h-10 rounded-full bg-indigo-600 shadow-xl border-2 border-white text-center text-white">
          <span class="material-symbols-outlined text-[20px]" style="line-height:36px;">store</span>
        </div>
      `,
      className: "custom-warehouse-icon",
      iconSize: [40, 40],
      iconAnchor: [20, 20]
    });
    L.marker(centerCoords, { icon: warehouseIcon }).addTo(map).bindPopup(`<b>${warehouse?.name || '서울 남부물류센터'}</b><br/>도크 관제 중심지`);
    L.circle(centerCoords, { radius, color: "#4F46E5", fillColor: "#4F46E5", fillOpacity: 0.1, dashArray: "5, 5" }).addTo(map);

    // Truck Markers
    const points: [number, number][] = [centerCoords];

    activeDeliveries.forEach(del => {
      const lat = del.driver_lat || del.lat || del.origin_lat;
      const lng = del.driver_lng || del.lng || del.origin_lng;
      if (!lat || !lng) return;

      const pos: [number, number] = [lat, lng];
      points.push(pos);

      let colorClass = "bg-amber-500";
      if (del.status === "ARRIVED_DEST") colorClass = "bg-emerald-500";
      else if (del.status === "IN_TRANSIT") colorClass = "bg-sky-500";

      const truckIcon = L.divIcon({
        html: `
          <div class="flex items-center justify-center w-9 h-9 rounded-full ${colorClass} shadow-lg border-2 border-white text-center text-white animate-bounce">
            <span class="material-symbols-outlined text-[16px]" style="line-height:32px;">local_shipping</span>
          </div>
        `,
        className: "custom-truck-icon",
        iconSize: [36, 36],
        iconAnchor: [18, 36]
      });

      L.marker(pos, { icon: truckIcon }).addTo(map).bindPopup(`
        <div class="font-bold text-xs">
          <div>${del.driver_name || '미배정 차주'} (${del.status})</div>
          <div class="text-[10px] text-slate-500 font-normal">${del.cargo_ton}톤 / ${del.cargo_type} / ETA ${del.eta}</div>
        </div>
      `);
    });

    if (points.length > 0) {
      map.fitBounds(L.latLngBounds(points), { padding: [50, 50] });
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [centerCoords[0], centerCoords[1], activeDeliveries.length, radius]);

  return (
    <div className="w-full h-[320px] bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm relative z-10">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}

// ----------------------------------------------------------------------
// Driver View Component
// ----------------------------------------------------------------------

interface DriverViewProps {
  driverId: number;
  setDriverId: (id: number) => void;
}

function DriverView({ driverId, setDriverId }: DriverViewProps) {
  const [activeTab, setActiveTab] = useState<"details" | "recommendations" | "mypage">("details");
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [activeDelivery, setActiveDelivery] = useState<Delivery | null>(null);
  const [statusLogs, setStatusLogs] = useState<StatusLog[]>([]);
  const [reportData, setReportData] = useState<any>(null);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [driverLocation, setDriverLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isSimulated, setIsSimulated] = useState<boolean>(false);

  // Fetch Driver Profile
  useEffect(() => {
    fetch(`/api/drivers/${driverId}/profile`)
      .then(res => res.json())
      .then(data => setDriverProfile(data))
      .catch(err => console.error(err));
  }, [driverId]);

  // Fetch Active Delivery & Status Logs
  const fetchActiveDelivery = () => {
    fetch(`/api/drivers/${driverId}/active-delivery`)
      .then(async res => {
        if (!res.ok) throw new Error("No active delivery");
        return res.json();
      })
      .then(data => {
        setActiveDelivery(data.delivery);
        setStatusLogs(data.logs || []);
      })
      .catch(() => {
        setActiveDelivery(null);
        setStatusLogs([]);
      });
  };

  const fetchReportData = () => {
    fetch(`/api/drivers/${driverId}/report`)
      .then(res => res.json())
      .then(data => setReportData(data))
      .catch(err => console.error(err));
  };

  const fetchRecommendations = () => {
    fetch(`/api/drivers/${driverId}/recommendations`)
      .then(res => res.json())
      .then(data => setRecommendations(data))
      .catch(err => console.error(err));
  };

  useEffect(() => {
    fetchActiveDelivery();
    if (activeTab === "mypage") fetchReportData();
    if (activeTab === "recommendations") fetchRecommendations();

    const interval = setInterval(() => {
      fetchActiveDelivery();
      if (activeTab === "mypage") fetchReportData();
      if (activeTab === "recommendations") fetchRecommendations();
    }, 3000);

    return () => clearInterval(interval);
  }, [driverId, activeTab]);

  // Sync real GPS or simulated location
  useEffect(() => {
    if (!activeDelivery || activeDelivery.status === "COMPLETED" || isSimulated) return;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => {
          setDriverLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        err => console.warn(err),
        { enableHighAccuracy: true, timeout: 5000 }
      );
    }
  }, [activeDelivery?.id, activeDelivery?.status, isSimulated]);

  // Send location to backend
  useEffect(() => {
    if (!activeDelivery || !driverLocation) return;

    fetch(`/api/deliveries/${activeDelivery.id}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: driverLocation.lat, lng: driverLocation.lng })
    })
      .then(res => res.json())
      .then(data => {
        if (data.updated) fetchActiveDelivery();
      })
      .catch(err => console.error(err));
  }, [driverLocation, activeDelivery?.id]);

  // Transition handler
  const handleTransition = async (targetStatus: string, source: "manual" | "auto" = "manual") => {
    if (!activeDelivery) return;
    const timestamp = new Date().toISOString();

    try {
      const res = await fetch(`/api/deliveries/${activeDelivery.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: targetStatus, source, timestamp })
      });
      const data = await res.json();
      if (!res.ok) {
        if (source === "manual") alert(data.error || "상태 변경 실패");
        return;
      }
      fetchActiveDelivery();
    } catch (err) {
      console.error(err);
    }
  };

  // Location Simulation Helpers
  const handleMoveToOrigin = () => {
    if (!activeDelivery) return;
    setIsSimulated(true);
    const originLat = activeDelivery.origin_lat || 37.5665;
    const originLng = activeDelivery.origin_lng || 126.9780;
    setDriverLocation({ lat: originLat, lng: originLng });
  };

  const handleMoveToDest = () => {
    if (!activeDelivery) return;
    setIsSimulated(true);
    const destLat = activeDelivery.dest_lat || 37.4837;
    const destLng = activeDelivery.dest_lng || 127.0324;
    setDriverLocation({ lat: destLat, lng: destLng });
  };

  const handleSimulateArrival = async () => {
    if (!activeDelivery) return;
    try {
      const res = await fetch(`/api/deliveries/${activeDelivery.id}/simulate-arrival`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (res.ok) fetchActiveDelivery();
    } catch (err) {
      console.error(err);
    }
  };

  const handleAcceptJob = async (deliveryId: number) => {
    try {
      const res = await fetch(`/api/deliveries/${deliveryId}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driverId })
      });
      if (res.ok) {
        alert("배차가 성공적으로 수락되었습니다!");
        setActiveTab("details");
        fetchActiveDelivery();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const getLogTime = (status: string) => {
    const log = statusLogs.find(l => l.status === status);
    if (!log) return null;
    const date = new Date(log.timestamp);
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  };

  const getLogSource = (status: string) => {
    const log = statusLogs.find(l => l.status === status);
    return log ? log.source : "manual";
  };

  const currentStatusIdx = activeDelivery ? STATUS_ORDER.indexOf(activeDelivery.status) : -1;

  const formatETA = (etaStr: string) => {
    if (!etaStr) return "";
    if (etaStr.includes("T")) return etaStr.split("T")[1].substring(0, 5);
    return etaStr;
  };

  return (
    <div className="flex-1 flex justify-center items-start p-4 md:p-6 bg-[#F1F5F9]">
      <div className="w-full max-w-[440px] min-h-[calc(100vh-100px)] bg-white relative flex flex-col pb-[120px] shadow-sm border border-slate-200 rounded-xl overflow-hidden">
        
        {/* Driver App Header */}
        <header className="bg-slate-900 text-white border-b border-slate-800 top-0 sticky z-50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-blue-400 text-lg">local_shipping</span>
            <h1 className="font-bold text-slate-100 text-sm tracking-tight">
              {activeTab === "details" ? "DRIVER TERMINAL" : activeTab === "mypage" ? "DRIVER PROFILE" : "RECOMMENDED JOBS"}
            </h1>
          </div>

          <div className="flex items-center bg-slate-800 rounded px-2 py-1 border border-slate-700">
            <span className="material-symbols-outlined text-xs text-slate-400 mr-1">person</span>
            <select
              value={driverId}
              onChange={e => setDriverId(Number(e.target.value))}
              className="bg-transparent border-none text-[11px] font-mono font-bold text-slate-200 focus:ring-0 py-0 pl-0 pr-3 cursor-pointer"
            >
              <option value={1} className="bg-slate-900 text-white">김철수 (5톤)</option>
              <option value={2} className="bg-slate-900 text-white">이영희 (2.5톤)</option>
            </select>
          </div>
        </header>

        <main className="flex-1 flex flex-col p-4 gap-4">
          {activeTab === "details" && (
            <>
              {activeDelivery ? (
                <>
                  {/* Map & Simulator Toolbar */}
                  <div className="flex flex-col gap-3">
                    <DriverMap
                      origin={{ lat: activeDelivery.origin_lat, lng: activeDelivery.origin_lng }}
                      dest={{ lat: activeDelivery.dest_lat, lng: activeDelivery.dest_lng }}
                      driverLocation={driverLocation}
                      geofenceRadius={activeDelivery.geofence_radius_m || 200}
                    />

                    {/* Simulation Toolbar */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-xs flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5 uppercase">
                          <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>
                          데모용 위치 시뮬레이터
                        </span>
                        {isSimulated && (
                          <span className="text-[10px] bg-amber-50 text-amber-700 font-bold px-2 py-0.5 rounded-full border border-amber-200">
                            가상 좌표 모드
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                        <button
                          onClick={handleMoveToOrigin}
                          disabled={activeDelivery.status !== "ACCEPTED"}
                          className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1 transition-all ${
                            activeDelivery.status === "ACCEPTED"
                              ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 active:scale-95"
                              : "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]">location_on</span>
                          상차지 이동 (200m)
                        </button>

                        <button
                          onClick={handleMoveToDest}
                          disabled={activeDelivery.status !== "IN_TRANSIT" && activeDelivery.status !== "LOADED"}
                          className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-1 transition-all ${
                            activeDelivery.status === "IN_TRANSIT" || activeDelivery.status === "LOADED"
                              ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 active:scale-95"
                              : "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]">store</span>
                          하차지 이동 (200m)
                        </button>
                      </div>

                      {isSimulated && (
                        <button
                          onClick={() => { setIsSimulated(false); setDriverLocation(null); }}
                          className="w-full py-1.5 text-[11px] font-bold text-slate-500 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
                        >
                          시뮬레이션 초기화 (실제 GPS 복원)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Cargo Information Card */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-bold text-slate-800 flex items-center gap-2">
                        <span className="material-symbols-outlined text-rose-600">location_on</span>
                        {activeDelivery.warehouse_name || "서울 남부물류센터"}
                      </h2>
                      <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2.5 py-1 rounded-full border border-slate-200">
                        도착지
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
                      <div className="flex flex-col items-center justify-center p-2 bg-slate-50 rounded-xl">
                        <span className="text-[11px] text-slate-400 font-bold mb-0.5">차량</span>
                        <span className="font-bold text-slate-800">{activeDelivery.cargo_ton}톤</span>
                      </div>
                      <div className="flex flex-col items-center justify-center p-2 bg-slate-50 rounded-xl">
                        <span className="text-[11px] text-slate-400 font-bold mb-0.5">품목</span>
                        <span className="font-bold text-slate-800">{activeDelivery.cargo_type}</span>
                      </div>
                      <div className="flex flex-col items-center justify-center p-2 bg-indigo-50 text-indigo-700 rounded-xl border border-indigo-100">
                        <span className="text-[11px] text-indigo-500 font-bold mb-0.5">ETA</span>
                        <span className="font-extrabold">{formatETA(activeDelivery.eta)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Status Timeline Card */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col">
                    <h3 className="font-bold text-slate-800 mb-4 pb-2 border-b border-slate-100 flex items-center gap-2">
                      <span className="material-symbols-outlined text-indigo-600">route</span>
                      원터치 운송 상태 보고
                    </h3>

                    <div className="flex flex-col relative before:content-[''] before:absolute before:left-[21px] before:top-4 before:bottom-4 before:w-[2px] before:bg-slate-200">
                      {STEPS.map((step, idx) => {
                        const logTime = getLogTime(step.status);
                        const isCompleted = currentStatusIdx > idx;
                        const isActive = currentStatusIdx === idx;
                        const logSource = getLogSource(step.status);

                        const nextStep = STEPS[idx + 1];
                        const isNextAuto = nextStep ? nextStep.isAuto : false;
                        const canClick = isActive && nextStep && !isNextAuto;

                        let circleClass = "w-[44px] h-[44px] rounded-full flex items-center justify-center mr-3 z-10 shrink-0 border ";
                        let contentClass = "flex-1 flex justify-between items-center px-4 py-3 rounded-xl ";

                        if (isCompleted) {
                          circleClass += "bg-slate-100 border-slate-200 text-slate-500";
                          contentClass += "bg-slate-50 text-slate-500";
                        } else if (isActive) {
                          circleClass += "bg-indigo-600 border-indigo-600 text-white shadow-md animate-pulse";
                          contentClass += "bg-indigo-600 text-white shadow-md font-bold";
                        } else {
                          circleClass += "bg-white border-2 border-dashed border-slate-300 text-slate-400";
                          contentClass += "border border-dashed border-slate-300 bg-white text-slate-400";
                        }

                        return (
                          <div
                            key={step.status}
                            className={`flex items-center min-h-[56px] relative z-10 mb-3 ${
                              canClick ? "cursor-pointer transform transition-all active:scale-98" : ""
                            }`}
                            onClick={() => {
                              if (canClick && nextStep) {
                                handleTransition(nextStep.status, "manual");
                              }
                            }}
                          >
                            <div className={circleClass}>
                              <span className="material-symbols-outlined text-lg">
                                {isCompleted ? "check" : step.icon}
                              </span>
                            </div>

                            <div className={contentClass}>
                              <div className="flex flex-col">
                                <span className={isCompleted ? "line-through opacity-70" : ""}>
                                  {step.label}
                                </span>
                                {isActive && isNextAuto && (
                                  <span className="text-[10px] text-indigo-200 font-normal">지오펜스 자동감지 대기 중...</span>
                                )}
                                {isActive && canClick && (
                                  <span className="text-[10px] text-indigo-100 font-normal">클릭하여 다음 단계 보고</span>
                                )}
                              </div>

                              <div className="flex flex-col items-end">
                                {logTime && <span className="text-xs font-mono">{logTime}</span>}
                                {logTime && logSource === "auto" && (
                                  <span className="bg-emerald-500/20 text-emerald-300 text-[9px] px-1.5 py-0.5 rounded-full border border-emerald-500/30 mt-1 font-bold">
                                    자동감지
                                  </span>
                                )}
                                {canClick && (
                                  <span className="bg-white text-indigo-600 text-[9px] px-2 py-0.5 rounded-full border border-indigo-200 mt-1 font-extrabold animate-bounce">
                                    보고하기
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 shadow-xs">
                  <span className="material-symbols-outlined text-4xl mb-2 text-slate-300">notifications_off</span>
                  <p className="font-bold text-slate-700">진행 중인 배차가 없습니다.</p>
                  <p className="text-xs text-slate-400 mt-1">일거리 추천 탭에서 배차를 신규 수락해주세요.</p>
                </div>
              )}
            </>
          )}

          {activeTab === "recommendations" && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-slate-800 text-base">맞춤형 추천 일거리</h2>
                <span className="text-xs text-slate-400 font-bold">{recommendations.length}건 대기</span>
              </div>

              {recommendations.length > 0 ? (
                recommendations.map(cand => (
                  <div key={cand.id} className="border border-slate-200 rounded-2xl p-4 bg-white flex flex-col gap-3 shadow-xs">
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className="font-bold text-slate-800">{cand.warehouse_name}</h4>
                        <p className="text-xs text-slate-400">배차 예정: {formatETA(cand.eta)}</p>
                      </div>
                      <span className="bg-indigo-50 text-indigo-700 text-[10px] font-bold px-2 py-0.5 rounded-full border border-indigo-100">
                        추천 점수 {cand.score}
                      </span>
                    </div>

                    <div className="flex gap-1.5 flex-wrap">
                      {cand.cargoMatched && (
                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-[10px] font-bold px-2 py-0.5 rounded-md">
                          선호 화물 일치 ({driverProfile?.preferred_cargo_type})
                        </span>
                      )}
                      <span className="bg-slate-50 text-slate-600 border border-slate-200 text-[10px] font-bold px-2 py-0.5 rounded-md">
                        {cand.cargo_ton}톤 / {cand.cargo_type}
                      </span>
                    </div>

                    <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200 flex items-center gap-2">
                      <span className="material-symbols-outlined text-rose-500 text-lg">timer</span>
                      <div className="text-xs">
                        <span className="text-slate-400 font-bold">이 노선 예상 평균 대기시간: </span>
                        <span className="font-bold text-rose-600">{cand.avgWaitTimeMinutes}분 </span>
                        <span className="text-slate-400">(최근 {cand.sampleCount}건)</span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleAcceptJob(cand.id)}
                      className="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold py-2.5 rounded-xl transition-all active:scale-98"
                    >
                      배차 수락하기
                    </button>
                  </div>
                ))
              ) : (
                <div className="text-center py-8 text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">
                  추천 가능한 일거리가 없습니다.
                </div>
              )}
            </div>
          )}

          {activeTab === "mypage" && (
            <div className="flex flex-col gap-4">
              {reportData ? (
                <>
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col gap-1">
                    <span className="text-xs text-slate-500 font-bold">이번 달 누적 대기시간</span>
                    <span className="text-3xl font-black text-indigo-600">{reportData.totalWaitTimeText}</span>
                  </div>

                  <div className="bg-indigo-600 text-white rounded-2xl p-5 shadow-md flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined">payments</span>
                      <h3 className="font-bold text-base">대기비 청구 카드</h3>
                    </div>
                    <p className="text-xs text-indigo-200">30분 초과 시 15,000원/시간 자동 계산</p>
                    <div className="text-xl font-extrabold mt-1">
                      청구액: {reportData.totalBillingAmount?.toLocaleString()}원
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col gap-3">
                    <h3 className="font-bold text-slate-800 text-sm">최근 완료 배차 내역</h3>
                    <div className="flex flex-col gap-2">
                      {reportData.completedDeliveries?.map((item: any) => (
                        <div key={item.id} className="flex justify-between items-center p-3 bg-slate-50 rounded-xl text-xs">
                          <div>
                            <p className="font-bold text-slate-800">{item.warehouse_name}</p>
                            <p className="text-slate-400 text-[11px]">{item.date}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold text-rose-600">{item.waitTimeMinutes}분 대기</p>
                            {item.billingAmount > 0 && (
                              <p className="text-emerald-600 font-bold">+{item.billingAmount.toLocaleString()}원</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-center py-8 text-slate-400 text-xs">리포트를 불러오는 중...</div>
              )}
            </div>
          )}
        </main>

        {/* Forced Geofence Simulation Button */}
        {activeTab === "details" && activeDelivery && (
          <div className="fixed bottom-[72px] w-full max-w-[440px] px-4 py-2 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 z-40">
            <button
              onClick={handleSimulateArrival}
              disabled={activeDelivery.status !== "ACCEPTED" && activeDelivery.status !== "IN_TRANSIT"}
              className={`w-full py-2.5 rounded-lg font-mono font-bold text-xs text-white shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all ${
                activeDelivery.status === "ACCEPTED" || activeDelivery.status === "IN_TRANSIT"
                  ? "bg-blue-600 hover:bg-blue-500 active:scale-98"
                  : "bg-slate-800 text-slate-500 cursor-not-allowed shadow-none"
              }`}
            >
              <span className="material-symbols-outlined text-sm">my_location</span>
              위치 시뮬레이션 (강제 지오펜스 도착)
            </button>
          </div>
        )}

        {/* Bottom Driver Navigation */}
        <nav className="fixed bottom-0 w-full max-w-[440px] h-[72px] bg-slate-900 border-t border-slate-800 flex z-50 text-slate-400">
          <button
            onClick={() => setActiveTab("details")}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 border-t-2 transition-all cursor-pointer ${
              activeTab === "details" ? "border-blue-500 text-blue-400 bg-white/5 font-bold" : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <span className="material-symbols-outlined text-lg">local_shipping</span>
            <span className="text-[10px] uppercase font-mono tracking-tight">배차 상세</span>
          </button>

          <button
            onClick={() => setActiveTab("recommendations")}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 border-t-2 transition-all cursor-pointer ${
              activeTab === "recommendations" ? "border-blue-500 text-blue-400 bg-white/5 font-bold" : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <span className="material-symbols-outlined text-lg">work</span>
            <span className="text-[10px] uppercase font-mono tracking-tight">일거리 추천</span>
          </button>

          <button
            onClick={() => setActiveTab("mypage")}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 border-t-2 transition-all cursor-pointer ${
              activeTab === "mypage" ? "border-blue-500 text-blue-400 bg-white/5 font-bold" : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <span className="material-symbols-outlined text-lg">person</span>
            <span className="text-[10px] uppercase font-mono tracking-tight">마이페이지</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------
// Warehouse Dashboard View Component
// ----------------------------------------------------------------------

function WarehouseView() {
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);

  const fetchDashboard = () => {
    fetch("/api/warehouses/1/dashboard")
      .then(res => res.json())
      .then(data => setDashboardData(data))
      .catch(err => console.error(err));
  };

  useEffect(() => {
    fetchDashboard();
    const interval = setInterval(fetchDashboard, 3000);
    return () => clearInterval(interval);
  }, []);

  const { warehouse, deliveries = [], todayCount = 0, unloadingCount = 0, avgWaitTime = 0, congestionBanner } = dashboardData || {};

  const localWarnings = getCongestionWarnings(deliveries);

  const getSimpleTime = (etaStr: string) => {
    if (!etaStr) return "";
    if (etaStr.includes("T")) return etaStr.split("T")[1].substring(0, 5);
    return etaStr;
  };

  const renderTimelineBlock = (del: Delivery) => {
    if (!del.eta) return null;
    const timeStr = getSimpleTime(del.eta);
    const [hours, minutes] = timeStr.split(":").map(Number);
    if (isNaN(hours) || isNaN(minutes)) return null;

    const startMins = 13 * 60;
    const currentMins = hours * 60 + minutes;
    const diffMins = currentMins - startMins;

    if (diffMins < 0 || diffMins > 360) return null;

    const leftPercent = (diffMins / 360) * 100;

    let blockBg = "bg-slate-100 border-slate-300 text-slate-700";
    if (del.status === "ARRIVED_DEST" || del.status === "UNLOADING") {
      blockBg = "bg-emerald-50 border-emerald-300 text-emerald-800 font-bold";
    } else if (del.status === "IN_TRANSIT") {
      blockBg = "bg-blue-50 border-blue-300 text-blue-800 font-bold";
    } else if (del.status === "ACCEPTED") {
      blockBg = "bg-amber-50 border-amber-300 text-amber-800";
    }

    return (
      <div
        key={del.id}
        className={`absolute top-2 h-12 rounded-md border px-2 py-1 flex flex-col justify-center shadow-2xs text-left ${blockBg}`}
        style={{ left: `${leftPercent}%`, width: "13%" }}
      >
        <span className="font-mono text-[9px] uppercase leading-none mb-0.5 tracking-tighter opacity-80">{del.status}</span>
        <span className="text-[11px] font-bold truncate">{del.driver_name || "미배정"}</span>
        <span className="text-[9px] opacity-75 truncate">{del.cargo_ton}톤 {del.cargo_type}</span>
      </div>
    );
  };

  // Calculate estimated total wait cost for high density stats
  const totalWaitMinutes = deliveries.reduce((acc, d) => acc + (d.status === "COMPLETED" ? 35 : 18), 45);
  const totalWaitCost = Math.max(0, totalWaitMinutes - 30) * 250 + 120000;

  return (
    <div className="flex-1 flex flex-col bg-[#F1F5F9] font-sans text-slate-900 overflow-x-hidden">
      
      {/* High Density Congestion Alert Banner */}
      {localWarnings.length > 0 ? (
        localWarnings.map((warn, i) => (
          <div key={i} className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex items-center gap-3 text-amber-900 text-xs font-medium shrink-0">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-200 text-[11px] font-bold">⚠️</span>
            <span className="font-mono font-bold uppercase tracking-tight text-amber-950">Congestion Alert:</span>
            <span className="font-semibold">{warn}</span>
          </div>
        ))
      ) : congestionBanner ? (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex items-center gap-3 text-amber-900 text-xs font-medium shrink-0">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-200 text-[11px] font-bold">⚠️</span>
          <span className="font-mono font-bold uppercase tracking-tight text-amber-950">Congestion Alert:</span>
          <span className="font-semibold">{congestionBanner}</span>
        </div>
      ) : (
        <div className="bg-slate-100 border-b border-slate-200 px-6 py-2 flex items-center justify-between text-xs text-slate-600 font-medium">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-blue-600 text-base">check_circle</span>
            <span>도크 운영 관제 상태 정상 — 병목 현상 없음</span>
          </div>
          <span className="font-mono text-[11px] text-slate-400">STATUS: OPTIMAL</span>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 p-4 md:p-6 flex flex-col gap-5 max-w-[1400px] w-full mx-auto">
        
        {/* KPI Cards Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-2xs flex flex-col justify-between">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Active Deliveries</div>
            <div className="text-2xl font-bold font-mono text-slate-900 flex items-baseline justify-between">
              <span>{todayCount}</span>
              <span className="text-xs font-normal font-mono text-emerald-600">↑ {todayCount > 0 ? todayCount : 0} active</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-2xs flex flex-col justify-between">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Currently Unloading / Waiting</div>
            <div className="text-2xl font-bold font-mono text-slate-900 flex items-baseline justify-between">
              <span>{unloadingCount}<span className="text-xs text-slate-400 font-normal ml-1">대</span></span>
              <span className="text-xs font-normal font-mono text-blue-600">Docking</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-2xs flex flex-col justify-between">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Avg. Wait Duration</div>
            <div className="text-2xl font-bold font-mono text-slate-900 flex items-baseline justify-between">
              <span>{avgWaitTime}<span className="text-xs text-slate-400 font-normal ml-1">분</span></span>
              <span className="text-xs font-normal font-mono text-rose-500">+4m vs avg</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-2xs flex flex-col justify-between">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Est. Wait Surcharge</div>
            <div className="text-2xl font-bold font-mono text-slate-900 flex items-baseline justify-between">
              <span>₩{totalWaitCost.toLocaleString()}</span>
              <span className="text-xs font-normal font-mono text-slate-400">30m limit</span>
            </div>
          </div>
        </div>

        {/* Live Geofence Map */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <span className="material-symbols-outlined text-blue-600 text-lg">map</span>
              Geofence Live Control Map (200m Radius)
            </h3>
            <span className="text-[10px] font-mono bg-blue-50 text-blue-700 font-bold px-2 py-0.5 rounded border border-blue-100">
              WAREHOUSE ID: WH-01
            </span>
          </div>
          <DashboardMap warehouse={warehouse} deliveries={deliveries} />
        </div>

        {/* Timeline Table Card */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex justify-between items-center">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <span className="material-symbols-outlined text-slate-500 text-lg">schedule</span>
              Dock Pipeline Timeline (13:00 ~ 18:00)
            </h3>
            <span className="text-[11px] font-mono text-slate-400">DOCK ALLOCATION SCHEDULER</span>
          </div>

          <div className="overflow-x-auto w-full">
            <div className="min-w-[750px]">
              <div className="flex border-b border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <div className="w-28 shrink-0 border-r border-slate-200 px-4 py-2.5">Dock ID</div>
                <div className="flex-1 grid grid-cols-6 divide-x divide-slate-200 text-center py-2.5 font-mono">
                  <div>13:00</div>
                  <div>14:00</div>
                  <div>15:00</div>
                  <div>16:00</div>
                  <div>17:00</div>
                  <div>18:00</div>
                </div>
              </div>

              <div className="flex flex-col bg-white divide-y divide-slate-100">
                {DOCKS.map(dock => {
                  const dockDeliveries = deliveries.filter(del => getDockName(del.id) === dock);
                  return (
                    <div key={dock} className="flex h-16 relative hover:bg-slate-50/50 transition-colors">
                      <div className="w-28 shrink-0 border-r border-slate-200 px-4 flex items-center text-xs font-mono font-bold text-slate-700 bg-slate-50">
                        {dock}
                      </div>
                      <div className="flex-1 grid grid-cols-6 divide-x divide-slate-100 relative">
                        <div /><div /><div /><div /><div /><div />
                        {dockDeliveries.map(renderTimelineBlock)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Vehicle Pipeline Data Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs mb-10">
          <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <span className="material-symbols-outlined text-slate-500 text-lg">list_alt</span>
              Current Vehicle Pipeline Table
            </h3>
            <div className="flex gap-2">
              <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[10px] text-slate-500 font-mono font-medium">FILTER: ALL CARGO</span>
              <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[10px] text-slate-500 font-mono font-medium">SORT: ETA</span>
            </div>
          </div>

          <div className="overflow-x-auto w-full">
            <table className="w-full text-left border-collapse text-xs font-medium">
              <thead className="bg-slate-50 text-[10px] text-slate-400 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="p-3 border-r border-slate-200">ETA</th>
                  <th className="p-3 border-r border-slate-200">Dock ID</th>
                  <th className="p-3 border-r border-slate-200">Driver Name</th>
                  <th className="p-3 border-r border-slate-200">Truck Tonnage</th>
                  <th className="p-3 border-r border-slate-200">Cargo Type</th>
                  <th className="p-3 border-r border-slate-200">Status</th>
                  <th className="p-3">Wait Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {deliveries.length > 0 ? (
                  deliveries.map(del => (
                    <tr key={del.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-mono border-r border-slate-100 font-bold text-slate-800">{getSimpleTime(del.eta)}</td>
                      <td className="p-3 font-mono border-r border-slate-100 font-bold text-blue-600">{getDockName(del.id)}</td>
                      <td className="p-3 border-r border-slate-100 font-semibold text-slate-900">{del.driver_name || "미배정"}</td>
                      <td className="p-3 border-r border-slate-100 text-slate-600">{del.cargo_ton}톤</td>
                      <td className="p-3 border-r border-slate-100 text-slate-600">{del.cargo_type}</td>
                      <td className="p-3 border-r border-slate-100">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${getStatusBadge(del.status)}`}>
                          {del.status}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-slate-500">
                        {del.status === "UNLOADING" ? (
                          <span className="text-rose-600 font-bold">00:18:20</span>
                        ) : del.status === "WAITING_UNLOAD" ? (
                          <span className="text-amber-600 font-bold">00:12:45</span>
                        ) : (
                          <span className="text-slate-400">00:00:00</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-slate-400 text-xs">
                      No active vehicle pipelines.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* High Density Footer Mini-Report Bar */}
        <div className="bg-slate-900 text-slate-400 p-4 rounded-xl border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0 shadow-lg">
          <div className="flex gap-8">
            <div>
              <div className="text-[10px] uppercase font-bold tracking-widest text-slate-500 mb-1">Daily Cumulative Wait</div>
              <div className="text-white text-lg font-mono font-bold">1,420 min</div>
            </div>
            <div>
              <div className="text-[10px] uppercase font-bold tracking-widest text-slate-500 mb-1">Estimated Surcharge</div>
              <div className="text-emerald-400 text-lg font-mono font-bold underline decoration-dotted">₩355,000</div>
            </div>
          </div>
          <button
            onClick={() => alert("리포트 (.XLSX) 다운로드가 시작되었습니다.")}
            className="border border-slate-700 hover:border-slate-500 px-4 py-2 rounded text-xs font-bold text-white transition-colors cursor-pointer"
          >
            DOWNLOAD FULL REPORT (.XLSX)
          </button>
        </div>

      </main>
    </div>
  );
}

// ----------------------------------------------------------------------
// Main Application Wrapper with High Density Theme Navigation
// ----------------------------------------------------------------------

export default function App() {
  const [viewMode, setViewMode] = useState<"warehouse" | "driver">("warehouse");
  const [driverId, setDriverId] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState<string>("");

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col min-h-screen bg-[#F1F5F9] font-sans text-slate-900 selection:bg-blue-500 selection:text-white">
      
      {/* High Density Dark Header */}
      <header className="h-14 bg-[#0F172A] text-white flex items-center justify-between px-4 md:px-6 shrink-0 border-b border-slate-800 sticky top-0 z-50 shadow-md">
        <div className="flex items-center gap-6 h-full">
          <h1 className="font-bold text-sm md:text-base tracking-tight flex items-center gap-2 text-white">
            <span className="bg-blue-600 px-1.5 py-0.5 rounded-xs text-[10px] font-black tracking-widest text-white shadow-xs">LOGI</span>
            <span className="font-extrabold tracking-tight">DOCKING-IN PRO</span>
          </h1>

          {/* Navigation Tabs */}
          <nav className="flex h-full border-l border-slate-800 pl-4 gap-1">
            <button
              onClick={() => setViewMode("warehouse")}
              className={`px-3 md:px-4 h-full border-b-2 font-semibold text-xs transition-all flex items-center gap-2 cursor-pointer ${
                viewMode === "warehouse"
                  ? "border-blue-500 bg-white/10 text-white"
                  : "border-transparent hover:bg-white/5 text-slate-400 hover:text-slate-200"
              }`}
            >
              <span className="material-symbols-outlined text-sm">store</span>
              <span>Warehouse Center</span>
            </button>

            <button
              onClick={() => setViewMode("driver")}
              className={`px-3 md:px-4 h-full border-b-2 font-semibold text-xs transition-all flex items-center gap-2 cursor-pointer ${
                viewMode === "driver"
                  ? "border-blue-500 bg-white/10 text-white"
                  : "border-transparent hover:bg-white/5 text-slate-400 hover:text-slate-200"
              }`}
            >
              <span className="material-symbols-outlined text-sm">local_shipping</span>
              <span>Driver Terminal</span>
            </button>
          </nav>
        </div>

        {/* Realtime Indicators */}
        <div className="hidden sm:flex items-center gap-5">
          <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-400 bg-emerald-950/40 px-2.5 py-1 rounded-sm border border-emerald-800/50">
            <span className="animate-pulse w-2 h-2 bg-emerald-400 rounded-full"></span>
            <span>REAL-TIME POLLING: ACTIVE</span>
          </div>
          <div className="text-xs font-mono text-slate-400">{currentTime || "2026-08-09 22:15:00"}</div>
        </div>
      </header>

      {/* Main View Container */}
      <div className="flex-1 flex flex-col overflow-x-hidden">
        {viewMode === "driver" ? (
          <DriverView driverId={driverId} setDriverId={setDriverId} />
        ) : (
          <WarehouseView />
        )}
      </div>
    </div>
  );
}
