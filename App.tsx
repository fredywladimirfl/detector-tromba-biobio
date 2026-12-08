import React, { useEffect, useRef, useState, useMemo } from "react";

// Tipos
type Comuna = { nombre: string; lat: number; lon: number; tipo: "costa" | "interior"; };
type CurrentWeather = {
  temperature_2m: number;
  relative_humidity_2m: number;
  wind_speed_10m: number;
  wind_gusts_10m: number;
  wind_direction_10m: number;
  pressure_msl: number;
  cape: number;
  cloud_cover: number;
  apparent_temperature: number;
};
type HourlyData = {
  time: string[];
  cape: number[];
  wind_speed_10m: number[];
  wind_speed_500hPa: number[];
  wind_direction_10m: number[];
  wind_direction_500hPa: number[];
  relative_humidity_2m: number[];
  pressure_msl: number[];
  temperature_2m: number[];
  precipitation: number[];
  cloud_cover: number[];
};
type MarineHourly = {
  time: string[];
  sea_surface_temperature: number[];
  wave_height: number[];
  wave_direction: number[];
};
type MarineCurrent = {
  sea_surface_temperature: number;
  wave_height: number;
  wave_direction: number;
};

type RiskResult = {
  indice: number;
  nivel: "verde" | "amarillo" | "naranja" | "rojo";
  etiqueta: string;
  desglose: { cape: number; cizalladura: number; helicidad: number; humedad: number; presion: number; mar: number; };
  detalles: { shear_kmh: number; helicity_proxy: number; pressure_drop: number; };
};

type SemanalRecord = {
  id: string;
  timestamp: string;
  riesgo: number;
  nivel: RiskResult["nivel"];
  cape: number;
  viento: number;
  temp_mar: number;
  humedad: number;
  presion: number;
  ubicacion: string;
  created_at: string;
};

const COMUNAS: Comuna[] = [
  { nombre: "Tomé", lat: -36.6167, lon: -72.95, tipo: "costa" },
  { nombre: "Concepción", lat: -36.827, lon: -73.05, tipo: "costa" },
  { nombre: "Talcahuano", lat: -36.7167, lon: -73.1167, tipo: "costa" },
  { nombre: "Penco", lat: -36.7333, lon: -72.9833, tipo: "costa" },
  { nombre: "Coronel", lat: -37.0167, lon: -73.1333, tipo: "costa" },
  { nombre: "Lota", lat: -37.0833, lon: -73.15, tipo: "costa" },
  { nombre: "Arauco", lat: -37.25, lon: -73.3167, tipo: "costa" },
  { nombre: "Lebu", lat: -37.6, lon: -73.65, tipo: "costa" },
  { nombre: "Los Ángeles", lat: -37.4667, lon: -72.35, tipo: "interior" },
  { nombre: "Cañete", lat: -37.8, lon: -73.4, tipo: "interior" },
];

function calcularIndiceRiesgo(current: CurrentWeather, hourly: HourlyData, comuna: Comuna, nowIndex: number): RiskResult {
  const cape = current.cape ?? 0;
  const wind10 = current.wind_speed_10m ?? 0;
  const wind500 = hourly.wind_speed_500hPa?.[nowIndex] ?? wind10 + 12;
  const dir10 = current.wind_direction_10m ?? 0;
  const dir500 = hourly.wind_direction_500hPa?.[nowIndex] ?? dir10;
  const hum = current.relative_humidity_2m ?? 70;
  const pressNow = current.pressure_msl ?? 1010;
  const press3hAgo = hourly.pressure_msl?.[Math.max(0, nowIndex - 3)] ?? pressNow;

  let capeScore = 0;
  if (cape < 100) capeScore = cape * 0.02;
  else if (cape < 500) capeScore = 2 + ((cape - 100) / 400) * 13;
  else if (cape < 1000) capeScore = 15 + ((cape - 500) / 500) * 10;
  else capeScore = 25 + Math.min(5, (cape - 1000) / 300);
  capeScore = Math.min(30, capeScore);

  const shear = Math.abs(wind500 - wind10);
  let shearScore = 0;
  if (shear < 8) shearScore = shear * 0.5;
  else if (shear < 18) shearScore = 4 + (shear - 8) * 1.1;
  else if (shear < 30) shearScore = 15 + (shear - 18) * 0.83;
  else shearScore = 25;
  shearScore = Math.min(25, shearScore);

  let dirDiff = Math.abs(dir500 - dir10);
  if (dirDiff > 180) dirDiff = 360 - dirDiff;
  const helicityProxy = dirDiff * ((wind10 + wind500) / 2) / 90;
  let helicityScore = Math.min(15, (dirDiff / 60) * 8 + helicityProxy * 0.15);

  let humScore = 0;
  if (hum > 75) humScore = ((hum - 75) / 25) * 10;
  humScore = Math.min(10, humScore);

  const pressureDrop = press3hAgo - pressNow;
  let pressScore = 0;
  if (pressureDrop > 0.5) pressScore = Math.min(10, pressureDrop * 2.5);
  pressScore = Math.min(10, pressScore);

  let marScore = 0;
  if (comuna.tipo === "costa") {
    if (hum > 80 && cape > 200 && wind10 > 8 && wind10 < 45) {
      marScore = 4 + (hum - 80) * 0.2 + Math.min(4, cape / 400);
    }
    if (current.cloud_cover > 70) marScore += 1;
  } else {
    if (hum > 85 && cape > 400) marScore = 3;
  }
  marScore = Math.min(10, marScore);

  const total = capeScore + shearScore + helicityScore + humScore + pressScore + marScore;
  const indice = Math.round(Math.min(100, Math.max(0, total)));

  let nivel: RiskResult["nivel"] = "verde";
  let etiqueta = "Sin riesgo";
  if (indice >= 76) { nivel = "rojo"; etiqueta = "ALTO RIESGO - Alerta activa"; }
  else if (indice >= 51) { nivel = "naranja"; etiqueta = "Riesgo de tromba marina posible"; }
  else if (indice >= 26) { nivel = "amarillo"; etiqueta = "Condiciones inestables"; }

  return {
    indice,
    nivel,
    etiqueta,
    desglose: {
      cape: Math.round(capeScore),
      cizalladura: Math.round(shearScore),
      helicidad: Math.round(helicityScore),
      humedad: Math.round(humScore),
      presion: Math.round(pressScore),
      mar: Math.round(marScore),
    },
    detalles: {
      shear_kmh: Math.round(shear),
      helicity_proxy: Math.round(helicityProxy * 10) / 10,
      pressure_drop: Math.round(pressureDrop * 10) / 10,
    }
  };
}

function getNivelColor(nivel: RiskResult["nivel"]) {
  if (nivel === "rojo") return "var(--red)";
  if (nivel === "naranja") return "var(--orange)";
  if (nivel === "amarillo") return "var(--yellow)";
  return "var(--green)";
}

function formatCountdown(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
}

function WeeklyCanvas({ data, isDemo }: { data: SemanalRecord[]; isDemo: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    const W = rect.width;
    const H = rect.height;
    const P = { t: 18, r: 16, b: 32, l: 38 };

    ctx.clearRect(0, 0, W, H);

    // background grid
    ctx.fillStyle = "#111a2e";
    ctx.fillRect(0, 0, W, H);

    // horizontal grid lines 0,25,50,75,100
    [0, 25, 50, 75, 100].forEach(val => {
      const y = P.t + (1 - val / 100) * (H - P.t - P.b);
      ctx.strokeStyle = val === 50 ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.06)";
      ctx.setLineDash(val === 0 || val === 100 ? [] : [4, 6]);
      ctx.beginPath();
      ctx.moveTo(P.l, y);
      ctx.lineTo(W - P.r, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = val >= 76 ? "#ef4444" : val >= 51 ? "#fb923c" : val >= 26 ? "#facc15" : "#22c55e";
      ctx.font = "10px JetBrains Mono";
      ctx.textAlign = "right";
      ctx.fillText(String(val), P.l - 8, y + 3);
    });

    if (data.length < 2) {
      ctx.fillStyle = "#8da0c6";
      ctx.font = "12px JetBrains Mono";
      ctx.textAlign = "center";
      ctx.fillText("Sin datos suficientes - Mostrando demo 7 días", W / 2, H / 2);
      return;
    }

    // x scale time
    const sorted = [...data].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    const tMin = new Date(sorted[0].timestamp).getTime();
    const tMax = new Date(sorted[sorted.length - 1].timestamp).getTime();
    const tRange = Math.max(1, tMax - tMin);

    const getX = (t: string) => {
      const tt = new Date(t).getTime();
      return P.l + ((tt - tMin) / tRange) * (W - P.l - P.r);
    };
    const getY = (riesgo: number) => P.t + (1 - riesgo / 100) * (H - P.t - P.b);

    // area gradient
    const grad = ctx.createLinearGradient(0, P.t, 0, H - P.b);
    grad.addColorStop(0, "rgba(94,233,255,0.28)");
    grad.addColorStop(1, "rgba(94,233,255,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    sorted.forEach((d, i) => {
      const x = getX(d.timestamp);
      const y = getY(d.riesgo);
      if (i === 0) {
        ctx.moveTo(x, H - P.b);
        ctx.lineTo(x, y);
      } else ctx.lineTo(x, y);
    });
    ctx.lineTo(getX(sorted[sorted.length - 1].timestamp), H - P.b);
    ctx.closePath();
    ctx.fill();

    // line
    ctx.strokeStyle = isDemo ? "rgba(94,233,255,0.75)" : "#5ee9ff";
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    sorted.forEach((d, i) => {
      const x = getX(d.timestamp);
      const y = getY(d.riesgo);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // points color by nivel
    sorted.forEach(d => {
      const x = getX(d.timestamp);
      const y = getY(d.riesgo);
      ctx.fillStyle = d.nivel === "rojo" ? "#ef4444" : d.nivel === "naranja" ? "#fb923c" : d.nivel === "amarillo" ? "#facc15" : "#22c55e";
      ctx.beginPath();
      ctx.arc(x, y, d.nivel === "rojo" ? 4 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (d.nivel === "rojo") {
        ctx.strokeStyle = "rgba(239,68,68,0.3)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    // x labels: 7 días
    const dayFormatter = new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "short" });
    // show ~7 labels
    const step = Math.max(1, Math.floor(sorted.length / 6));
    sorted.filter((_, i) => i % step === 0 || i === sorted.length - 1).forEach(d => {
      const x = getX(d.timestamp);
      ctx.fillStyle = "#8da0c6";
      ctx.font = "10px JetBrains Mono";
      ctx.textAlign = "center";
      ctx.fillText(dayFormatter.format(new Date(d.timestamp)), x, H - 8);
    });

    if (isDemo) {
      ctx.fillStyle = "rgba(141,160,198,0.7)";
      ctx.font = "10px JetBrains Mono";
      ctx.textAlign = "left";
      ctx.fillText("DEMO - Semana pasada simulada", P.l, P.t - 4);
    }
  }, [data, isDemo]);

  return <canvas ref={canvasRef} className="w-full h-[220px] rounded-xl overflow-hidden border border-[rgba(255,255,255,0.06)]" style={{ display: "block" }} />;
}

export default function App() {
  const [comuna, setComuna] = useState<Comuna>(COMUNAS[0]);
  const [loading, setLoading] = useState(true);
  const [modoSimulacion, setModoSimulacion] = useState(false);
  const [modoSimulacionMarine, setModoSimulacionMarine] = useState(false);
  const [current, setCurrent] = useState<CurrentWeather | null>(null);
  const [hourly, setHourly] = useState<HourlyData | null>(null);
  const [marineHourly, setMarineHourly] = useState<MarineHourly | null>(null);
  const [marineCurrent, setMarineCurrent] = useState<MarineCurrent | null>(null);
  const [risk, setRisk] = useState<RiskResult | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [tono, setTono] = useState<"sirena"|"pulso"|"campana">("sirena");
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [historial, setHistorial] = useState<any[]>([]);
  const [showInfo, setShowInfo] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [showAutoridades, setShowAutoridades] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);

  // WhatsApp + Config
  const [whatsappNumber, setWhatsappNumber] = useState<string>("+56 9");
  const [favoritas, setFavoritas] = useState<string[]>(["Tomé","Concepción"]);
  const [toast, setToast] = useState<string | null>(null);

  // intervalo 10 min exactos
  const [intervaloMinutos, setIntervaloMinutos] = useState<number>(10);
  const [segundosRestantes, setSegundosRestantes] = useState<number>(600);

  // semanal
  const [semanal, setSemanal] = useState<SemanalRecord[]>([]);
  const [loadingSemanal, setLoadingSemanal] = useState(true);
  const [showTablaCompleta, setShowTablaCompleta] = useState(false);
  const [isDemoSemanal, setIsDemoSemanal] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<number | null>(null);
  const lastSoundTriggerRef = useRef<number>(0);

  // PWA manifest
  useEffect(() => {
    try {
      const manifest = {
        name: "Detector Biobío - Historial Semanal",
        short_name: "AlertaTromba",
        description: "Detector Biobío - Historial Semanal con gráfico 7 días y persistencia real",
        start_url: ".",
        display: "standalone",
        background_color: "#070b14",
        theme_color: "#070b14",
        icons: [
          { src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%23111a2e'/%3E%3Ctext x='50%25' y='58%25' dominant-baseline='middle' text-anchor='middle' font-size='56'%3E%F0%9F%8C%AA%EF%B8%8F%3C/text%3E%3C/svg%3E", sizes: "192x192", type: "image/svg+xml" },
          { src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%23111a2e'/%3E%3Ctext x='50%25' y='58%25' dominant-baseline='middle' text-anchor='middle' font-size='56'%3E%F0%9F%8C%AA%EF%B8%8F%3C/text%3E%3C/svg%3E", sizes: "512x512", type: "image/svg+xml" }
        ]
      };
      const dataUri = "data:application/manifest+json," + encodeURIComponent(JSON.stringify(manifest));
      let link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement('link');
        link.rel = 'manifest';
        document.head.appendChild(link);
      }
      link.href = dataUri;

      let metaTheme = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (!metaTheme) {
        metaTheme = document.createElement('meta');
        metaTheme.name = 'theme-color';
        document.head.appendChild(metaTheme);
      }
      metaTheme.content = '#070b14';
    } catch {}

    const onBeforeInstall = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    const onOnline = () => setOfflineMode(false);
    const onOffline = () => setOfflineMode(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    setOfflineMode(!navigator.onLine);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // countdown ticker 1s
  useEffect(() => {
    const tickId = window.setInterval(() => {
      setSegundosRestantes(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(tickId);
  }, []);

  useEffect(() => {
    setSegundosRestantes(intervaloMinutos * 60);
  }, [intervaloMinutos]);

  // --- Records API helpers (trusted) ---
  const fetchRecordsList = async (collection: string, limit = 100) => {
    const res = await fetch("actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "records.list", args: { collection, limit } })
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json.data?.records ?? [];
  };

  const createRecord = async (collection: string, value: any, idempotency_key: string) => {
    const res = await fetch("actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "records.create", args: { collection, value, idempotency_key } })
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json.data;
  };

  const loadHistorial = async () => {
    try {
      const recs = await fetchRecordsList("alertas_tromba", 100);
      const sorted = recs.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setHistorial(sorted);
    } catch {}
  };

  const loadConfig = async () => {
    try {
      const recs = await fetchRecordsList("config_tromba", 50);
      if (recs.length > 0) {
        const sorted = recs.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        const last = sorted[0].value;
        if (last.whatsapp) setWhatsappNumber(last.whatsapp);
        if (last.favoritas) setFavoritas(last.favoritas);
        if (last.tono) setTono(last.tono);
        if (last.intervalo && [10,15,30].includes(last.intervalo)) {
          setIntervaloMinutos(last.intervalo);
          setSegundosRestantes(last.intervalo * 60);
        }
      }
    } catch {}
  };

  const generarDemoSemanal = (): SemanalRecord[] => {
    const now = Date.now();
    const out: SemanalRecord[] = [];
    // 7 días, cada 3 horas ~56 puntos
    for (let i = 6; i >= 0; i--) {
      const dayBase = now - i * 24 * 3600 * 1000;
      const isPeakDay = i === 2 || i === 5; // dos días con picos
      for (let h = 0; h < 24; h += 3) {
        const t = new Date(dayBase + h * 3600 * 1000 + (Math.random() * 3600000));
        let riesgo = 8 + Math.random() * 22;
        if (isPeakDay && h >= 12 && h <= 18) riesgo = 45 + Math.random() * 40; // tarde
        if (Math.random() < 0.08) riesgo = 60 + Math.random() * 35; // alerta aislada
        if (riesgo > 100) riesgo = 100;
        const nivel: RiskResult["nivel"] = riesgo >= 76 ? "rojo" : riesgo >= 51 ? "naranja" : riesgo >= 26 ? "amarillo" : "verde";
        out.push({
          id: `demo-${t.toISOString()}`,
          timestamp: t.toISOString(),
          riesgo: Math.round(riesgo),
          nivel,
          cape: Math.round(150 + Math.random() * 600),
          viento: Math.round(10 + Math.random() * 28),
          temp_mar: 12.5 + Math.random() * 2.2,
          humedad: Math.round(72 + Math.random() * 22),
          presion: Math.round(1005 + Math.random() * 10),
          ubicacion: COMUNAS[Math.floor(Math.random()*COMUNAS.length)].nombre,
          created_at: t.toISOString(),
        });
      }
    }
    return out.sort((a,b)=> new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  };

  const loadSemanal = async () => {
    setLoadingSemanal(true);
    try {
      const recs = await fetchRecordsList("ultimo_reporte", 100);
      const mapped: SemanalRecord[] = recs.map((r: any) => {
        const v = r.value;
        // v puede venir en formato nuevo o legacy
        const ts = v.timestamp ?? r.created_at;
        return {
          id: r.id,
          timestamp: ts,
          riesgo: v.riesgo ?? v.risk?.indice ?? 0,
          nivel: (v.nivel ?? v.risk?.nivel ?? "verde") as any,
          cape: v.cape ?? v.CAPE ?? v.risk?.desglose?.cape ?? 0,
          viento: v.viento ?? v.current?.wind_speed_10m ?? 0,
          temp_mar: v.temp_mar ?? v.marine?.sea_surface_temperature ?? 13,
          humedad: v.humedad ?? v.current?.relative_humidity_2m ?? 75,
          presion: v.presion ?? v.current?.pressure_msl ?? 1010,
          ubicacion: v.ubicacion ?? v.comuna ?? "Biobío",
          created_at: r.created_at,
        };
      }).filter((d: any) => {
        const diff = Date.now() - new Date(d.timestamp).getTime();
        return diff <= 7 * 24 * 3600 * 1000 + 3600 * 1000;
      }).sort((a,b)=> new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

      if (mapped.length < 8) {
        const demo = generarDemoSemanal();
        setSemanal(demo);
        setIsDemoSemanal(true);
      } else {
        setSemanal(mapped);
        setIsDemoSemanal(false);
      }
    } catch {
      // API no disponible -> demo para UI, sin localStorage
      const demo = generarDemoSemanal();
      setSemanal(demo);
      setIsDemoSemanal(true);
    } finally {
      setLoadingSemanal(false);
    }
  };

  const guardarConfig = async () => {
    try {
      const value = {
        whatsapp: whatsappNumber,
        favoritas,
        tono,
        intervalo: intervaloMinutos,
        timestamp: new Date().toISOString(),
      };
      const res = await fetch("actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "records.create",
          args: {
            collection: "config_tromba",
            value,
            idempotency_key: `config-${Date.now()}`
          }
        })
      });
      const json = await res.json();
      if (!json.error) {
        setToast(`✅ Config guardada: AUTO ${intervaloMinutos} MIN en BD`);
        setTimeout(()=>setToast(null), 2500);
        setShowConfig(false);
      } else {
        throw new Error(json.error);
      }
    } catch {
      setToast(`⚠️ No se pudo guardar en BD, reintenta online`);
      setTimeout(()=>setToast(null), 2500);
      setShowConfig(false);
    }
  };

  const guardarAlerta = async (r: RiskResult, c: Comuna, cur: CurrentWeather) => {
    const last = historial[0];
    if (last) {
      const lastTime = new Date(last.created_at).getTime();
      if (Date.now() - lastTime < intervaloMinutos * 60 * 1000 && last.value?.indice === r.indice) return;
    }
    try {
      const value = {
        comuna: c.nombre,
        indice: r.indice,
        nivel: r.nivel,
        etiqueta: r.etiqueta,
        cape: cur.cape,
        viento: cur.wind_speed_10m,
        humedad: cur.relative_humidity_2m,
        presion: cur.pressure_msl,
        timestamp: new Date().toISOString(),
      };
      await createRecord("alertas_tromba", value, `alerta-${c.nombre}-${r.indice}-${Math.floor(Date.now()/ (intervaloMinutos*60*1000))}`);
      loadHistorial();
    } catch {}
  };

  const guardarUltimoReporte = async (cur: CurrentWeather, marine: MarineCurrent | null, r: RiskResult, ubicacion: Comuna) => {
    try {
      const timestampISO = new Date().toISOString();
      const value = {
        timestamp: timestampISO,
        riesgo: r.indice,
        nivel: r.nivel,
        cape: cur.cape,
        viento: cur.wind_speed_10m,
        temp_mar: marine?.sea_surface_temperature ?? 0,
        humedad: cur.relative_humidity_2m,
        presion: cur.pressure_msl,
        ubicacion: ubicacion.nombre,
        // compat con versiones anteriores
        comuna: ubicacion.nombre,
        current: cur,
        marine,
        risk: r,
      };
      await createRecord("ultimo_reporte", value, `ultimo-${ubicacion.nombre}-${timestampISO}`);
      // recargar semanal para actualizar gráfico
      loadSemanal();
    } catch {}
  };

  const generarSimulacion = (c: Comuna) => {
    const simCurrent: CurrentWeather = {
      temperature_2m: 14 + Math.random() * 3,
      relative_humidity_2m: 82 + Math.random() * 12,
      wind_speed_10m: 18 + Math.random() * 22,
      wind_gusts_10m: 35 + Math.random() * 20,
      wind_direction_10m: 220 + Math.random() * 40,
      pressure_msl: 1004 + Math.random() * 6 - 3,
      cape: 350 + Math.random() * 900,
      cloud_cover: 85 + Math.random() * 15,
      apparent_temperature: 13,
    };
    const times = Array.from({ length: 48 }, (_, i) => {
      const d = new Date();
      d.setHours(d.getHours() + i);
      return d.toISOString();
    });
    const simHourly: HourlyData = {
      time: times,
      cape: times.map((_, i) => 200 + Math.sin(i / 6) * 300 + Math.random() * 400),
      wind_speed_10m: times.map(() => 15 + Math.random() * 20),
      wind_speed_500hPa: times.map(() => 45 + Math.random() * 25),
      wind_direction_10m: times.map(() => 230),
      wind_direction_500hPa: times.map(() => 260),
      relative_humidity_2m: times.map(() => 80 + Math.random() * 15),
      pressure_msl: times.map((_, i) => 1008 - i * 0.15 + Math.random()),
      temperature_2m: times.map(() => 14),
      precipitation: times.map(() => Math.random() > 0.7 ? Math.random() * 2 : 0),
      cloud_cover: times.map(() => 80 + Math.random() * 20),
    };
    const simMarineHourly: MarineHourly = {
      time: times,
      sea_surface_temperature: times.map(() => 12.5 + Math.random() * 2.5),
      wave_height: times.map(() => 1.2 + Math.random() * 1.8),
      wave_direction: times.map(() => 225 + Math.random() * 30),
    };
    const simMarineCurrent: MarineCurrent = {
      sea_surface_temperature: simMarineHourly.sea_surface_temperature[0],
      wave_height: simMarineHourly.wave_height[0],
      wave_direction: simMarineHourly.wave_direction[0],
    };
    return { cur: simCurrent, hor: simHourly, mHor: simMarineHourly, mCur: simMarineCurrent };
  };

  const fetchWeather = async (c: Comuna, isManual = false) => {
    if (isManual) setLoading(true);
    try {
      const simulateParallelFetch = async () => {
        const p1 = new Promise<{ cur: CurrentWeather; hor: HourlyData }>((resolve) => {
          setTimeout(() => {
            const sim = generarSimulacion(c);
            resolve({ cur: sim.cur, hor: sim.hor });
          }, 120);
        });
        const p2 = new Promise<{ mHor: MarineHourly; mCur: MarineCurrent }>((resolve) => {
          setTimeout(() => {
            const sim = generarSimulacion(c);
            resolve({ mHor: sim.mHor, mCur: sim.mCur });
          }, 140);
        });
        const [r1, r2] = await Promise.all([p1, p2]);
        return { ...r1, ...r2 };
      };

      const { cur, hor, mHor, mCur } = await simulateParallelFetch();

      const r = calcularIndiceRiesgo(cur, hor, c, 0);
      setCurrent(cur);
      setHourly(hor);
      setMarineHourly(mHor);
      setMarineCurrent(mCur);
      setRisk(r);
      setLastUpdate(new Date());
      setModoSimulacion(true);
      setModoSimulacionMarine(true);
      setOfflineMode(!navigator.onLine);
      setSegundosRestantes(intervaloMinutos * 60);
      // Persistencia real cada 10 min
      guardarUltimoReporte(cur, mCur, r, c);
      if (r.indice >= 50) guardarAlerta(r, c, cur);
      if (r.indice >= 76 && notifEnabled && "Notification" in window && Notification.permission === "granted") {
        const now = Date.now();
        if (now - lastSoundTriggerRef.current > intervaloMinutos * 60 * 1000) {
          new Notification(`🚨 Alerta Tromba - ${c.nombre}`, { body: `${r.etiqueta} - Índice ${r.indice}/100. CAPE ${cur.cape} J/kg (sim)` });
          lastSoundTriggerRef.current = now;
        }
      }
    } catch (e) {
      if (!current) {
        const { cur, hor, mHor, mCur } = generarSimulacion(c);
        const r = calcularIndiceRiesgo(cur, hor, c, 0);
        setCurrent(cur);
        setHourly(hor);
        setMarineHourly(mHor);
        setMarineCurrent(mCur);
        setRisk(r);
        setLastUpdate(new Date());
        setModoSimulacion(true);
        setModoSimulacionMarine(true);
        setSegundosRestantes(intervaloMinutos * 60);
      }
      if (!navigator.onLine) setOfflineMode(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistorial();
    loadConfig();
    loadSemanal();
    fetchWeather(comuna, true);
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = window.setInterval(() => fetchWeather(comuna), intervaloMinutos * 60 * 1000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchWeather(comuna, true);
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = window.setInterval(() => fetchWeather(comuna), intervaloMinutos * 60 * 1000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comuna, intervaloMinutos]);

  const playTone = (type: typeof tono) => {
    try {
      if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") ctx.resume();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      if (type === "sirena") {
        o.type = "sawtooth";
        o.frequency.setValueAtTime(620, ctx.currentTime);
        o.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.4);
        g.gain.setValueAtTime(0.0, ctx.currentTime);
        g.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 0.05);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
        o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.8);
      } else if (type === "pulso") {
        o.type = "square";
        o.frequency.setValueAtTime(440, ctx.currentTime);
        g.gain.setValueAtTime(0.4, ctx.currentTime);
        g.gain.setValueAtTime(0, ctx.currentTime + 0.15);
        g.gain.setValueAtTime(0.4, ctx.currentTime + 0.3);
        g.gain.setValueAtTime(0, ctx.currentTime + 0.45);
        o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.5);
      } else {
        o.type = "sine";
        o.frequency.setValueAtTime(880, ctx.currentTime);
        o.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.1);
        g.gain.setValueAtTime(0.5, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
        o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 1.2);
      }
    } catch {}
  };

  useEffect(() => {
    if (!soundEnabled || !risk) return;
    if (risk.indice >= 76) {
      const now = Date.now();
      if (now - lastSoundTriggerRef.current < 5000 && lastSoundTriggerRef.current !== 0) {
      } else {
        playTone(tono);
        lastSoundTriggerRef.current = now;
      }
      const id = setInterval(()=> {
        playTone(tono);
      }, tono === "pulso" ? 10000 : 15000);
      return () => clearInterval(id);
    }
  }, [soundEnabled, risk?.indice, tono, intervaloMinutos]);

  const graphData = useMemo(() => {
    if (!hourly) return [];
    return hourly.time.slice(0, 24).map((t, i) => ({
      time: new Date(t).toLocaleTimeString("es-CL", { hour: "2-digit" }),
      cape: hourly.cape[i],
      wind: hourly.wind_speed_10m[i],
      sst: marineHourly?.sea_surface_temperature[i] ?? marineCurrent?.sea_surface_temperature ?? 13,
    }));
  }, [hourly, marineHourly, marineCurrent]);

  const diferencialTermico = useMemo(() => {
    if (!current || !marineCurrent) return null;
    return current.temperature_2m - marineCurrent.sea_surface_temperature;
  }, [current, marineCurrent]);

  const semanalStats = useMemo(() => {
    if (semanal.length === 0) return { promedio: 0, max: 0, naranja: 0, roja: 0, total: 0 };
    const total = semanal.length;
    const sum = semanal.reduce((a, b) => a + b.riesgo, 0);
    const promedio = Math.round(sum / total);
    const max = Math.max(...semanal.map(d => d.riesgo));
    const naranja = semanal.filter(d => d.riesgo >= 51 && d.riesgo < 76).length;
    const roja = semanal.filter(d => d.riesgo >= 76).length;
    return { promedio, max, naranja, roja, total };
  }, [semanal]);

  const renderGraph = () => {
    if (graphData.length === 0) return null;
    const W = 600, H = 200, P = 32;
    const maxCape = Math.max(...graphData.map(d => d.cape), 100);
    const maxWind = Math.max(...graphData.map(d => d.wind), 20);
    const minSST = Math.min(...graphData.map(d => d.sst)) - 1;
    const maxSST = Math.max(...graphData.map(d => d.sst)) + 1;
    const rangeSST = maxSST - minSST || 1;

    const makePoints = (key: keyof typeof graphData[0], max: number, min = 0, range?: number) => {
      return graphData.map((d, i) => {
        const x = P + (i / (graphData.length - 1)) * (W - P * 2);
        let norm = 0;
        if (key === "sst") {
          norm = ((d.sst as number) - min) / (range || 1);
        } else {
          norm = (d[key] as number) / max;
        }
        const y = H - P - norm * (H - P * 2);
        return `${x},${y}`;
      }).join(" ");
    };

    const capePoints = makePoints("cape", maxCape);
    const windPoints = makePoints("wind", maxWind);
    const sstPoints = makePoints("sst", 0, minSST, rangeSST);

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[200px]">
        <defs>
          <linearGradient id="capeGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5ee9ff" stopOpacity="0.35"/>
            <stop offset="100%" stopColor="#5ee9ff" stopOpacity="0"/>
          </linearGradient>
        </defs>
        {[0,1,2,3].map(i => (
          <line key={i} x1={P} x2={W-P} y1={P + i*(H-P*2)/3} y2={P + i*(H-P*2)/3} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6"/>
        ))}
        <polyline fill="none" stroke="#5ee9ff" strokeWidth="2.5" points={capePoints} strokeLinejoin="round"/>
        <polygon fill="url(#capeGrad)" points={`${P},${H-P} ${capePoints} ${W-P},${H-P}`} opacity={0.45}/>
        <polyline fill="none" stroke="#fb923c" strokeWidth="1.8" strokeDasharray="6 4" points={windPoints} />
        <polyline fill="none" stroke="#60a5fa" strokeWidth="2.2" points={sstPoints} strokeLinejoin="round"/>
        {graphData.filter((_,i)=>i%4===0).map((d,i)=>{
          const idx = i*4;
          const x = P + (idx/(graphData.length-1))*(W-P*2);
          return <text key={idx} x={x} y={H-6} fill="#8da0c6" fontSize="10" textAnchor="middle" className="mono">{d.time}</text>
        })}
      </svg>
    );
  };

  const sanitizeNumber = (num: string) => num.replace(/[^0-9]/g, "");

  const generarMensajeWhatsappCorto = () => {
    if (!risk || !current) return "";
    const hora = lastUpdate ? lastUpdate.toLocaleTimeString("es-CL", { hour:"2-digit", minute:"2-digit"}) : new Date().toLocaleTimeString("es-CL");
    return `ALERTA TROMBA BIOBÍO: Riesgo ${risk.indice}% en ${comuna.nombre} a las ${hora}. Viento ${Math.round(current.wind_gusts_10m)}km/h, CAPE ${Math.round(current.cape)} J/kg. ${risk.etiqueta}. Revisa tu app Alerta Tromba. ${diferencialTermico !== null ? `Diferencial térmico ${diferencialTermico.toFixed(1)}°C.` : ""} [Auto cada ${intervaloMinutos} min]`;
  };

  const generarReporteCompleto = () => {
    if (!risk || !current || !marineCurrent) return "";
    const hora = lastUpdate ? lastUpdate.toLocaleString("es-CL") : new Date().toLocaleString("es-CL");
    return `🚨 *REPORTE TROMBA - BIOBÍO* 🚨
*${comuna.nombre}* - ${hora}
*${risk.etiqueta}* - Índice ${risk.indice}/100 (${risk.nivel.toUpperCase()})

🌬️ Viento: ${Math.round(current.wind_speed_10m)} km/h sost, rachas ${Math.round(current.wind_gusts_10m)} km/h, dir ${Math.round(current.wind_direction_10m)}°
⚡ CAPE: ${Math.round(current.cape)} J/kg | Cizalladura: ${risk.detalles.shear_kmh} km/h
💧 Humedad: ${current.relative_humidity_2m}% | Presión: ${Math.round(current.pressure_msl)} hPa (Δ ${risk.detalles.pressure_drop} hPa/3h)
🌊 MAR: SST ${marineCurrent.sea_surface_temperature.toFixed(1)}°C | Ola ${marineCurrent.wave_height.toFixed(1)}m dir ${Math.round(marineCurrent.wave_direction)}° | Diferencial Aire-Mar: ${diferencialTermico ? diferencialTermico.toFixed(1) : "N/D"}°C
📍 Coords: ${comuna.lat.toFixed(4)}, ${comuna.lon.toFixed(4)} ${modoSimulacion ? "(Simulación)" : "Open-Meteo real"}
${modoSimulacionMarine ? "⚠️ Datos marinos estimados" : "✅ Datos marinos Marine API"}
⏱️ Auto-actualización cada ${intervaloMinutos} min - Próxima en ${formatCountdown(segundosRestantes)}
📊 Semanal: Promedio ${semanalStats.promedio}, Máx ${semanalStats.max}, ${semanalStats.naranja+semanalStats.roja} alertas

#AlertaTromba #Biobío #Tomé #SHOA
App: Detector Biobío - Historial Semanal`;
  };

  const generarReporteAutoridades = () => {
    if (!risk || !current || !marineCurrent) return "";
    const fecha = lastUpdate ? lastUpdate.toLocaleString("es-CL") : new Date().toLocaleString("es-CL");
    return `REPORTE OFICIAL TROMBA MARINA - REGIÓN DEL BIOBÍO
Fecha/Hora: ${fecha}
Solicitante: Vecino/a de ${comuna.nombre}
Ubicación exacta: ${comuna.nombre}, ${comuna.lat.toFixed(4)}, ${comuna.lon.toFixed(4)}

EVALUACIÓN TÉCNICA:
- Índice de riesgo ponderado: ${risk.indice}/100 (${risk.nivel.toUpperCase()}) - ${risk.etiqueta}
- CAPE: ${Math.round(current.cape)} J/kg
- Viento sostenido: ${Math.round(current.wind_speed_10m)} km/h, rachas: ${Math.round(current.wind_gusts_10m)} km/h, dirección: ${Math.round(current.wind_direction_10m)}°
- Cizalladura 0-6km: ${risk.detalles.shear_kmh} km/h
- Humedad relativa: ${current.relative_humidity_2m}%
- Presión atmosférica: ${Math.round(current.pressure_msl)} hPa, caída: ${risk.detalles.pressure_drop} hPa en 3 horas
- Nubosidad: ${current.cloud_cover}%

CONDICIONES MARÍTIMAS:
- Temperatura superficial del mar: ${marineCurrent.sea_surface_temperature.toFixed(1)}°C
- Temperatura del aire: ${current.temperature_2m.toFixed(1)}°C
- Diferencial térmico Aire-Mar: ${diferencialTermico ? diferencialTermico.toFixed(1) : "N/D"}°C ${diferencialTermico && diferencialTermico > 5 ? "- RIESGO ALTO" : ""}
- Altura de ola: ${marineCurrent.wave_height.toFixed(1)} m

HISTORIAL SEMANAL (últimos 7 días):
- Mediciones guardadas: ${semanalStats.total} (persistencia real)
- Promedio semanal riesgo: ${semanalStats.promedio}/100
- Pico máximo: ${semanalStats.max}/100
- Alertas naranjas: ${semanalStats.naranja} | Rojas: ${semanalStats.roja}

SISTEMA:
- Actualización automática cada ${intervaloMinutos} minutos
- Persistencia: collections ultimo_reporte, alertas_tromba, config_tromba via records API
- Próxima actualización en: ${formatCountdown(segundosRestantes)}

RECOMENDACIÓN:
${risk.indice >= 76 ? "ALERTA ROJA: Evacuación preventiva de borde costero." : risk.indice >= 51 ? "PRECAUCIÓN: Posible desarrollo de tromba marina en próximas 2-3h." : "Sin riesgo inminente, mantener monitoreo."}

Fuente: Open-Meteo + Marine API + Algoritmo local. No reemplaza alerta oficial DMC/Senapred.
Contacto: ${whatsappNumber}
Generado por Detector Biobío - Historial Semanal AUTO ${intervaloMinutos} MIN`;
  };

  const abrirWhatsapp = (mensaje: string, numero?: string) => {
    let base = "https://wa.me/";
    if (numero) {
      const clean = sanitizeNumber(numero);
      if (clean.length >= 8) base += clean + "?text=";
      else base += "?text=";
    } else {
      base += "?text=";
    }
    const url = base + encodeURIComponent(mensaje);
    window.open(url, "_blank");
  };

  const probarAlertaWhatsapp = () => {
    const msg = generarMensajeWhatsappCorto();
    abrirWhatsapp(msg, whatsappNumber);
  };

  const compartirGrupoEmergencia = () => {
    const msg = generarReporteCompleto();
    abrirWhatsapp(msg);
  };

  const instalarApp = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setToast("✅ Instalando Detector Biobío...");
      }
      setDeferredPrompt(null);
      setIsInstallable(false);
    } else {
      setToast("En Android: Menú ⋮ > Instalar app. En iPhone: Compartir > Agregar al inicio");
      setTimeout(()=>setToast(null), 4000);
    }
  };

  const toggleNotifs = async () => {
    if (!("Notification" in window)) { setToast("Tu navegador no soporta notificaciones"); setTimeout(()=>setToast(null),3000); return; }
    if (Notification.permission === "granted") {
      setNotifEnabled(!notifEnabled);
    } else {
      const perm = await Notification.requestPermission();
      if (perm === "granted") setNotifEnabled(true);
      else { setToast("Notificaciones denegadas"); setTimeout(()=>setToast(null),3000); }
    }
  };

  const copiarReporteAutoridades = () => {
    const text = generarReporteAutoridades();
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setToast("📋 Reporte copiado");
      setTimeout(()=>setToast(null), 2500);
    } catch {
      setToast("Selecciona y copia manualmente");
      setTimeout(()=>setToast(null), 2500);
    }
  };

  return (
    <div data-safe-area-inset-root style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)" } as any} className="min-h-[100dvh] bg-[var(--bg)] overflow-x-clip">
      <header data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" } as any} className="sticky z-30 backdrop-blur-xl bg-[rgba(7,11,20,0.88)] border-b border-[var(--border)]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
            <div className="w-9 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center shrink-0">
              <span className="text-[18px]">🌪️</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="mono text-[9px] sm:text-[10px] tracking-[0.18em] text-[var(--text-dim)] uppercase leading-tight [overflow-wrap:anywhere]">Detector Biobío - Historial Semanal • Persistencia Real</p>
              <h1 className="text-[clamp(13px,3.8vw,17px)] font-extrabold leading-[1.1] mt-[2px] [overflow-wrap:anywhere] flex items-center gap-2 flex-wrap">
                Detector Biobío - Historial Semanal
                <span className="mono text-[9px] px-2.5 py-1 rounded-full bg-[var(--green)] text-black font-black tracking-[0.08em] border border-[var(--green)] shadow-[0_0_12px_rgba(34,197,94,0.4)]">AUTO - {intervaloMinutos} MIN • BD</span>
              </h1>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-dim)]">
                  Próxima actualización en: <span className="text-white font-bold">{formatCountdown(segundosRestantes)}</span>
                </span>
                <span className="mono text-[9px] px-2 py-1 rounded-full bg-[#0f172a] border border-[#1e3a5f] text-[#8ecfff]">{semanal.length} mediciones 7d</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto justify-end">
            <button onClick={() => setShowConfig(true)} className="h-9 px-3 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[11px] sm:text-[12px] font-bold hover:bg-[var(--surface-3)] transition">⚙️ Config</button>
            <button onClick={() => setShowInfo(true)} className="h-9 px-3 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[11px] sm:text-[12px] font-bold hover:bg-[var(--surface-3)] transition">¿Qué es?</button>
            <button onClick={instalarApp} className={`h-9 px-3 rounded-full font-extrabold text-[11px] sm:text-[12px] border transition flex items-center gap-1 ${isInstallable ? "bg-white text-black border-white animate-pulse" : "bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-dim)]"}`}>
              <span>📲</span> <span className="hidden sm:inline">{isInstallable ? "Instalar" : "Instalar"}</span><span className="sm:hidden">Instalar</span>
            </button>
          </div>
        </div>
      </header>

      {risk && (
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-4">
          <div
            className="relative overflow-hidden rounded-[20px] border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{
              background: `linear-gradient(135deg, ${getNivelColor(risk.nivel)}18, rgba(0,0,0,0))`,
              borderColor: `${getNivelColor(risk.nivel)}55`,
              animation: risk.nivel === "rojo" ? "pulse-red 2.2s infinite" : "none"
            }}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-[64px] h-[64px] sm:w-[72px] sm:h-[72px] rounded-[18px] flex items-center justify-center font-black text-[28px] mono shrink-0" style={{ background: getNivelColor(risk.nivel), color: risk.nivel === "amarillo" ? "black" : "white" }}>
                {risk.indice}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="mono text-[11px] px-2 py-1 rounded-full font-bold" style={{ background: getNivelColor(risk.nivel), color: risk.nivel === "amarillo" ? "black" : "white" }}>{risk.nivel.toUpperCase()}</span>
                  {offlineMode && <span className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--red)] text-white font-bold">MODO OFFLINE - Últimos datos BD</span>}
                  {!offlineMode && modoSimulacion && <span className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">MODO SIMULACIÓN</span>}
                  {modoSimulacionMarine && !offlineMode && <span className="mono text-[10px] px-2 py-1 rounded-full bg-[#0f172a] border border-[var(--border)]">MAR ESTIMADO</span>}
                  <span className="mono text-[11px] text-[var(--text-dim)]">{lastUpdate?.toLocaleTimeString("es-CL")} • {comuna.nombre}</span>
                  <span className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">BD: ultimo_reporte cada 10 min</span>
                </div>
                <p className="text-[18px] sm:text-[22px] font-extrabold leading-[1.1] mt-1">{risk.etiqueta}</p>
                <p className="mono text-[12px] text-[var(--text-dim)] mt-1 max-w-[60ch] [overflow-wrap:anywhere]">CAPE {Math.round(current?.cape ?? 0)} J/kg • Cizalladura {risk.detalles.shear_kmh} km/h • Caída presión {risk.detalles.pressure_drop} hPa/3h {diferencialTermico !== null ? `• Dif. Térmico ${diferencialTermico.toFixed(1)}°C` : ""} • Guardado en BD</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-full px-2 h-11">
                <span className="mono text-[10px] text-[var(--text-dim)]">Tono</span>
                <select value={tono} onChange={e=>setTono(e.target.value as any)} className="bg-transparent mono text-[11px] font-bold outline-none">
                  <option value="sirena">🚨 Sirena</option>
                  <option value="pulso">📟 Pulso</option>
                  <option value="campana">🔔 Campana</option>
                </select>
                <button onClick={()=>{ playTone(tono); setToast(`🔊 ${tono}`); setTimeout(()=>setToast(null), 1200); }} className="w-7 h-7 rounded-full bg-white text-black text-[12px]">▶</button>
              </div>
              <button onClick={() => setSoundEnabled(!soundEnabled)} className={`h-11 px-4 rounded-full font-bold text-[13px] border transition flex items-center gap-2 ${soundEnabled ? "bg-[var(--red)] text-white border-[var(--red)]" : "bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]"}`}>
                <span className="text-[16px]">{soundEnabled ? "🔊" : "🔇"}</span> {soundEnabled ? "Sonora ON" : "Alerta Sonora"}
              </button>
              <button onClick={toggleNotifs} className={`h-11 px-4 rounded-full font-bold text-[13px] border transition ${notifEnabled ? "bg-[var(--accent)] text-black border-[var(--accent)]" : "bg-[var(--surface-2)] border-[var(--border)]"}`}>
                {notifEnabled ? "🔔 Notif ON" : "🔕 Notif"}
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-3 space-y-4">
          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <p className="mono text-[11px] tracking-[0.14em] text-[var(--text-dim)] uppercase mb-3">Comuna Biobío</p>
            <div className="grid grid-cols-2 gap-2">
              {COMUNAS.map(c => {
                const isFav = favoritas.includes(c.nombre);
                return (
                  <button
                    key={c.nombre}
                    onClick={() => setComuna(c)}
                    className={`h-11 rounded-xl border text-[13px] font-bold text-left px-3 transition relative overflow-hidden ${comuna.nombre===c.nombre ? "bg-[var(--surface-3)] border-[var(--accent)] text-white" : "bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-dim)] hover:text-white"}`}
                  >
                    <span className="block leading-tight flex items-center gap-1">{isFav && <span className="text-[10px]">⭐</span>}{c.nombre}</span>
                    <span className="mono text-[10px] opacity-70">{c.tipo}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
              <p className="mono text-[10px] text-[var(--text-dim)] uppercase">Coordenadas</p>
              <p className="mono text-[13px] mt-1">{comuna.lat.toFixed(4)}, {comuna.lon.toFixed(4)}</p>
              <div className="mt-3 p-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
                <p className="mono text-[10px] text-[var(--text-dim)] uppercase flex items-center justify-between">
                  <span>Auto actualización + BD</span>
                  <span className="text-[var(--green)] font-bold">● {intervaloMinutos} MIN</span>
                </p>
                <p className="mono text-[18px] font-black mt-1 tracking-[0.05em]">{formatCountdown(segundosRestantes)}</p>
                <p className="mono text-[10px] text-[var(--text-dim)] mt-1">Próxima: {formatCountdown(segundosRestantes)} • Guarda en ultimo_reporte</p>
                <div className="w-full h-1.5 rounded-full bg-[var(--bg)] mt-2 overflow-hidden">
                  <div className="h-full bg-[var(--green)] transition-all duration-1000" style={{ width: `${((intervaloMinutos*60 - segundosRestantes)/(intervaloMinutos*60))*100}%` }} />
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] mt-2 leading-[1.35]">Persistencia real: cada medición se guarda en collection ultimo_reporte. Si riesgo &gt;50 también en alertas_tromba.</p>
              <button onClick={()=>fetchWeather(comuna,true)} className="mt-3 w-full h-9 rounded-full bg-white text-black font-bold text-[12px]">Actualizar y guardar ahora</button>
            </div>
          </div>

          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="mono text-[11px] tracking-[0.14em] text-[var(--text-dim)] uppercase">Alerta WhatsApp</p>
              <span className="text-[14px]">💬</span>
            </div>
            <label className="mono text-[10px] text-[var(--text-dim)] uppercase">Número chileno</label>
            <div className="mt-1 flex gap-2">
              <input
                value={whatsappNumber}
                onChange={e=>setWhatsappNumber(e.target.value)}
                placeholder="+56 9 1234 5678"
                className="flex-1 h-11 rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3 mono text-[13px] outline-none focus:border-[var(--accent)] [overflow-wrap:anywhere]"
              />
              <button onClick={guardarConfig} className="h-11 w-11 rounded-xl bg-[var(--surface-3)] border border-[var(--border)] text-[14px]">💾</button>
            </div>
            <p className="mono text-[10px] text-[var(--text-dim)] mt-2 leading-[1.3]">Se guarda en config_tromba collection via records API.</p>
            <div className="mt-3 space-y-2">
              <button onClick={probarAlertaWhatsapp} className="w-full h-11 rounded-full bg-[#25D366] text-black font-extrabold text-[12px] flex items-center justify-center gap-2 hover:brightness-110 transition">
                <span>📲</span> Probar Alerta WhatsApp
              </button>
              <button onClick={compartirGrupoEmergencia} className="w-full h-11 rounded-full bg-[var(--surface-2)] border border-[var(--border)] font-bold text-[12px] flex items-center justify-center gap-2 hover:bg-[var(--surface-3)] transition">
                <span>👥</span> Compartir en Grupo
              </button>
            </div>
            <div className="mt-3 p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
              <p className="mono text-[10px] text-[var(--text-dim)] uppercase mb-1">Vista previa mensaje corto</p>
              <p className="text-[11px] leading-[1.4] text-[var(--text-dim)] [overflow-wrap:anywhere]">{generarMensajeWhatsappCorto() || "Esperando datos..."}</p>
            </div>
          </div>

          {risk && (
            <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
              <p className="mono text-[11px] tracking-[0.14em] text-[var(--text-dim)] uppercase mb-3">Fórmula ponderada (0-100)</p>
              <div className="space-y-2.5">
                {[
                  { k:"CAPE", v:risk.desglose.cape, max:30, desc:">500 J/kg inestable" },
                  { k:"Cizalladura 0-6km", v:risk.desglose.cizalladura, max:25, desc:`${risk.detalles.shear_kmh} km/h` },
                  { k:"Helicidad", v:risk.desglose.helicidad, max:15, desc:`proxy ${risk.detalles.helicity_proxy}` },
                  { k:"Humedad", v:risk.desglose.humedad, max:10, desc:`${current?.relative_humidity_2m}%` },
                  { k:"Caída presión", v:risk.desglose.presion, max:10, desc:`${risk.detalles.pressure_drop} hPa` },
                  { k:"Factor mar", v:risk.desglose.mar, max:10, desc: comuna.tipo==="costa" ? "costa + humedad" : "interior" },
                ].map(it=>(
                  <div key={it.k} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold leading-tight">{it.k}</p>
                      <p className="mono text-[10px] text-[var(--text-dim)]">{it.desc}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="w-[64px] h-[6px] rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div className="h-full" style={{ width:`${(it.v/it.max)*100}%`, background: getNivelColor(risk.nivel) }} />
                      </div>
                      <span className="mono text-[11px] w-[28px] text-right">{it.v}</span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mono text-[10px] text-[var(--text-dim)] mt-3 leading-[1.4] [overflow-wrap:anywhere]">Suma = CAPE(30)+Shear(25)+Helicidad(15)+Humedad(10)+Presión(10)+Mar(10). Auto {intervaloMinutos} min + BD.</p>
            </div>
          )}
        </div>

        <div className="col-span-12 lg:col-span-6 space-y-4">
          <div className="rounded-[18px] bg-[linear-gradient(135deg,#0b1e3a,#111a2e)] border border-[#1e3a5f] p-4 relative overflow-hidden">
            <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-[#5ee9ff] opacity-10 blur-[20px]" />
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <p className="mono text-[11px] tracking-[0.14em] text-[#8ecfff] uppercase">Condiciones Marítimas - SHOA / Armada</p>
                {modoSimulacionMarine ? <span className="mono text-[9px] px-2 py-1 rounded-full bg-[#1a2a4a] border border-[#2a4a7a] text-[#8ecfff]">ESTIMACIÓN</span> : <span className="mono text-[9px] px-2 py-1 rounded-full bg-[#0f2a1a] border border-[#1f5a3a] text-[#6effb0]">MARINE API REAL</span>}
              </div>
              <span className="text-[16px]">🌊</span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-[rgba(0,0,0,0.3)] border border-[rgba(255,255,255,0.08)] p-3">
                <p className="mono text-[10px] text-[var(--text-dim)] uppercase">Temp. Superficial Mar</p>
                <p className="mono text-[20px] font-bold mt-1 leading-none">{marineCurrent ? `${marineCurrent.sea_surface_temperature.toFixed(1)}°C` : "--"}</p>
                <p className="text-[11px] text-[var(--text-dim)] mt-1 leading-tight">Guardado como temp_mar en BD cada 10 min</p>
              </div>
              <div className="rounded-xl bg-[rgba(0,0,0,0.3)] border border-[rgba(255,255,255,0.08)] p-3">
                <p className="mono text-[10px] text-[var(--text-dim)] uppercase">Altura y Dirección Ola</p>
                <p className="mono text-[20px] font-bold mt-1 leading-none">{marineCurrent ? `${marineCurrent.wave_height.toFixed(1)}m` : "--"}</p>
                <p className="text-[11px] text-[var(--text-dim)] mt-1">Dir {marineCurrent ? `${Math.round(marineCurrent.wave_direction)}°` : "--"}</p>
              </div>
              <div className={`rounded-xl border p-3 ${diferencialTermico && diferencialTermico > 5 ? "bg-[rgba(239,68,68,0.15)] border-[rgba(239,68,68,0.4)]" : diferencialTermico && diferencialTermico > 2 ? "bg-[rgba(251,146,60,0.15)] border-[rgba(251,146,60,0.4)]" : "bg-[rgba(0,0,0,0.3)] border-[rgba(255,255,255,0.08)]"}`}>
                <p className="mono text-[10px] text-[var(--text-dim)] uppercase">Diferencial Térmico</p>
                <p className="mono text-[18px] font-bold mt-1 leading-none">{diferencialTermico !== null ? `${diferencialTermico > 0 ? "+" : ""}${diferencialTermico.toFixed(1)}°C` : "--"}</p>
                <p className={`text-[11px] mt-1 font-bold leading-tight ${diferencialTermico && diferencialTermico > 5 ? "text-[var(--red)]" : diferencialTermico && diferencialTermico > 2 ? "text-[var(--orange)]" : "text-[var(--text-dim)]"}`}>
                  {diferencialTermico === null ? "Calculando..." : diferencialTermico > 5 ? "RIESGO ALTO si >5°C" : diferencialTermico > 2 ? "Riesgo moderado >2°C" : "Diferencial bajo"}
                </p>
              </div>
            </div>
          </div>

          {/* NUEVO: Historial 7 Días */}
          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4 relative overflow-hidden">
            <div className="absolute -right-16 -top-16 w-40 h-40 rounded-full bg-[var(--accent)] opacity-[0.06] blur-[18px]" />
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <p className="mono text-[11px] tracking-[0.14em] uppercase text-[var(--text-dim)]">Historial 7 Días</p>
                <span className={`mono text-[9px] px-2 py-1 rounded-full border font-bold ${isDemoSemanal ? "bg-[#1a1a2e] border-[#3a3a5a] text-[#a0a0d0]" : "bg-[#0f2a1a] border-[#1f5a3a] text-[#6effb0]"}`}>
                  {isDemoSemanal ? "DEMO SEMANAL" : `${semanal.length} MEDICIONES BD`}
                </span>
                <span className="mono text-[9px] px-2 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text-dim)]">0-100 riesgo</span>
              </div>
              <div className="flex gap-1.5">
                <button onClick={loadSemanal} className="mono text-[10px] px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] hover:bg-[var(--surface-3)]">🔄 Recargar BD</button>
              </div>
            </div>

            {loadingSemanal ? (
              <div className="h-[220px] flex items-center justify-center mono text-[12px] text-[var(--text-dim)]">Cargando historial semanal desde ultimo_reporte...</div>
            ) : (
              <WeeklyCanvas data={semanal} isDemo={isDemoSemanal} />
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="mono text-[9px] uppercase text-[var(--text-dim)]">Promedio semanal</p>
                <p className="mono text-[20px] font-black mt-1">{semanalStats.promedio}</p>
                <p className="text-[11px] text-[var(--text-dim)]">/100 riesgo medio 7d</p>
              </div>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="mono text-[9px] uppercase text-[var(--text-dim)]">Pico máximo</p>
                <p className="mono text-[20px] font-black mt-1" style={{ color: semanalStats.max >= 76 ? "var(--red)" : semanalStats.max >= 51 ? "var(--orange)" : "var(--green)" }}>{semanalStats.max}</p>
                <p className="text-[11px] text-[var(--text-dim)]">Máx riesgo 7d</p>
              </div>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="mono text-[9px] uppercase text-[var(--text-dim)]">Alertas naranjas</p>
                <p className="mono text-[20px] font-black mt-1 text-[var(--orange)]">{semanalStats.naranja}</p>
                <p className="text-[11px] text-[var(--text-dim)]">Riesgo 51-75</p>
              </div>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="mono text-[9px] uppercase text-[var(--text-dim)]">Alertas rojas</p>
                <p className="mono text-[20px] font-black mt-1 text-[var(--red)]">{semanalStats.roja}</p>
                <p className="text-[11px] text-[var(--text-dim)]">Riesgo 76-100</p>
              </div>
            </div>

            <div className="mt-3 flex gap-2">
              <button onClick={()=>setShowTablaCompleta(true)} className="flex-1 h-11 rounded-full bg-white text-black font-extrabold text-[12px] hover:brightness-110 transition">
                📋 Ver tabla completa ({semanal.length} registros)
              </button>
              <button onClick={loadSemanal} className="h-11 px-4 rounded-full bg-[var(--surface-2)] border border-[var(--border)] font-bold text-[12px]">
                Recargar
              </button>
            </div>

            <p className="mono text-[10px] text-[var(--text-dim)] mt-3 leading-[1.4]">
              {isDemoSemanal ? "⚠️ No hay suficientes datos reales aún. Mostrando demo de 7 días simulado. Cada 10 min se guarda automáticamente en collection ultimo_reporte con id timestamp_ISO." : "✅ Datos reales de los últimos 7 días desde collection ultimo_reporte (persistencia real). Cada 10 min guarda: timestamp, riesgo, CAPE, viento, temp_mar, humedad, presion, ubicacion. Demo automático si hay <8 mediciones."}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label:"Viento racheado", value: current ? `${Math.round(current.wind_gusts_10m)} km/h` : "--", sub: current ? `Sost ${Math.round(current.wind_speed_10m)} km/h • ${Math.round(current.wind_direction_10m)}°` : "cargando", icon:"💨", accent: risk && risk.desglose.cizalladura>18 ? "var(--orange)" : "var(--surface-2)" },
              { label:"CAPE", value: current ? `${Math.round(current.cape)} J/kg` : "--", sub: current ? (current.cape>1000 ? "Severo" : current.cape>500 ? "Moderado" : current.cape>200 ? "Débil" : "Estable") : "", icon:"⚡", accent: (current?.cape??0)>500 ? "var(--yellow)" : "var(--surface-2)" },
              { label:"Humedad", value: current ? `${current.relative_humidity_2m}%` : "--", sub: "Umbral tromba >75%", icon:"💧", accent: (current?.relative_humidity_2m??0)>80 ? "var(--accent)" : "var(--surface-2)" },
              { label:"Presión", value: current ? `${Math.round(current.pressure_msl)} hPa` : "--", sub: risk ? `Δ ${risk.detalles.pressure_drop} hPa /3h` : "", icon:"🧭", accent: risk && risk.detalles.pressure_drop>2 ? "var(--orange)" : "var(--surface-2)" },
              { label:"Cizalladura 0-6km", value: risk ? `${risk.detalles.shear_kmh} km/h` : "--", sub: "Viento 500hPa vs superficie", icon:"🌀", accent: "var(--surface-2)" },
              { label:"Nubosidad + Temp Mar", value: current ? `${current.cloud_cover}%` : "--", sub: marineCurrent ? `Mar ${marineCurrent.sea_surface_temperature.toFixed(1)}°C` : "", icon:"☁️", accent: "var(--surface-2)" },
            ].map(card=>(
              <div key={card.label} className="rounded-[16px] bg-[var(--surface)] border border-[var(--border)] p-3 sm:p-4 relative overflow-hidden">
                <div className="absolute -right-6 -top-6 w-20 h-20 rounded-full blur-[14px] opacity-20" style={{ background: card.accent }} />
                <div className="flex items-start justify-between">
                  <p className="mono text-[10px] tracking-[0.12em] uppercase text-[var(--text-dim)]">{card.label}</p>
                  <span className="text-[14px]">{card.icon}</span>
                </div>
                <p className="mono text-[20px] sm:text-[22px] font-bold mt-2 leading-none [overflow-wrap:anywhere]">{card.value}</p>
                <p className="text-[11px] text-[var(--text-dim)] mt-1 leading-[1.3] [overflow-wrap:anywhere]">{card.sub}</p>
              </div>
            ))}
          </div>

          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
              <p className="mono text-[11px] tracking-[0.14em] uppercase text-[var(--text-dim)]">Próximas 24h — CAPE + Viento + Temp. Mar</p>
              <div className="flex gap-1.5">
                <span className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">{modoSimulacion ? "Simulado" : "Open-Meteo"}</span>
                <span className="mono text-[10px] px-2 py-1 rounded-full bg-[#0f1f3a] border border-[#1e3a5f] text-[#8ecfff]">{modoSimulacionMarine ? "Mar estimado" : "Mar real"}</span>
                <span className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--green)] font-bold">AUTO {intervaloMinutos}M • BD</span>
              </div>
            </div>
            {loading ? (
              <div className="h-[200px] flex items-center justify-center mono text-[12px] text-[var(--text-dim)]">Cargando datos atmosféricos y marinos en paralelo…</div>
            ) : renderGraph()}
            <div className="flex gap-4 mt-2 flex-wrap">
              <span className="flex items-center gap-1.5 mono text-[10px] text-[var(--text-dim)]"><span className="w-3 h-[2px] bg-[#5ee9ff] block"/> CAPE J/kg</span>
              <span className="flex items-center gap-1.5 mono text-[10px] text-[var(--text-dim)]"><span className="w-3 h-[2px] bg-[#fb923c] block" style={{borderTop:"1px dashed #fb923c"}}/> Viento km/h</span>
              <span className="flex items-center gap-1.5 mono text-[10px] text-[var(--text-dim)]"><span className="w-3 h-[2px] bg-[#60a5fa] block"/> Temp Mar °C</span>
            </div>
          </div>

          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <p className="font-extrabold text-[14px]">¿Qué es una tromba marina? — Guía Biobío</p>
            <div className="grid sm:grid-cols-3 gap-3 mt-3 text-[12px] leading-[1.5] text-[var(--text-dim)]">
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="text-white font-bold text-[12px] mb-1">🌊 Tromba vs Tornado</p>
                La tromba marina se forma sobre el mar con agua relativamente más cálida que el aire. En Tomé-Concepción ocurre con vaguada costera, CAPE moderado (300-1200 J/kg) y cizalladura direccional. Dura 5-15 min.
              </div>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="text-white font-bold text-[12px] mb-1">⚠️ Señales locales + Mar</p>
                Cielo con base baja cumulonimbus, nube embudo, caída presión &gt;2 hPa/3h, humedad &gt;80% y viento que gira. Ahora con historial semanal guardado en BD puedes ver patrones.
              </div>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                <p className="text-white font-bold text-[12px] mb-1">📡 Persistencia real</p>
                Usamos records API: ultimo_reporte cada 10 min, alertas_tromba si &gt;50, config_tromba. Gráfico Canvas 7 días con promedio, pico máximo y conteo naranja/roja.
              </div>
            </div>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-3 space-y-4">
          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center justify-between">
              <p className="mono text-[11px] tracking-[0.14em] uppercase text-[var(--text-dim)]">Mi Configuración</p>
              <button onClick={()=>setShowConfig(true)} className="mono text-[10px] px-2 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">Editar</button>
            </div>
            <div className="mt-3 space-y-2 mono text-[11px]">
              <div className="flex justify-between"><span className="text-[var(--text-dim)]">WhatsApp:</span><span className="font-bold [overflow-wrap:anywhere]">{whatsappNumber || "Sin configurar"}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-dim)]">Favoritas:</span><span className="font-bold">{favoritas.join(", ")}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-dim)]">Tono alerta:</span><span className="font-bold">{tono}</span></div>
              <div className="flex justify-between items-center"><span className="text-[var(--text-dim)]">Intervalo:</span><span className="font-black px-2 py-1 rounded-full bg-[var(--green)] text-black text-[10px]">AUTO {intervaloMinutos} MIN • BD</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-dim)]">Próxima en:</span><span className="font-bold text-[var(--green)]">{formatCountdown(segundosRestantes)}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-dim)]">7d guardados:</span><span className="font-bold">{semanalStats.total}</span></div>
            </div>
            <div className="mt-3 p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
              <p className="mono text-[10px] text-[var(--text-dim)] uppercase">PWA - Instalar en celular</p>
              <p className="text-[11px] text-[var(--text-dim)] mt-1 leading-[1.35]">Android: Menú ⋮ {'>'} Instalar app. iPhone: Compartir □↑ {'>'} Agregar a inicio. Funciona con BD.</p>
              <button onClick={instalarApp} className="mt-2 w-full h-9 rounded-full bg-white text-black font-bold text-[11px]">📲 {isInstallable ? "Instalar ahora" : "Ver instrucciones"}</button>
            </div>
          </div>

          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <div className="flex items-center justify-between">
              <p className="mono text-[11px] tracking-[0.14em] uppercase text-[var(--text-dim)]">Historial de alertas &gt;50</p>
              <span className="mono text-[10px] bg-[var(--surface-2)] border border-[var(--border)] px-2 py-1 rounded-full">{historial.length} BD</span>
            </div>
            <div className="mt-3 space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {historial.length===0 ? (
                <p className="mono text-[12px] text-[var(--text-dim)] py-6 text-center">Sin alertas aún. Se guardan automáticamente en alertas_tromba cuando índice supera 50. Persistencia real.</p>
              ) : historial.map((h:any)=>(
                <div key={h.id} className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 flex gap-3">
                  <div className="w-2 self-stretch rounded-full" style={{ background: getNivelColor(h.value.nivel) }}/>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-[12px] leading-tight">{h.value.comuna} • {h.value.indice}</p>
                      <span className="mono text-[10px] text-[var(--text-dim)]">{new Date(h.value.timestamp).toLocaleString("es-CL", { hour:"2-digit", minute:"2-digit", day:"2-digit", month:"short"})}</span>
                    </div>
                    <p className="mono text-[11px] text-[var(--text-dim)] mt-1 [overflow-wrap:anywhere]">{h.value.etiqueta} • CAPE {Math.round(h.value.cape)} • V {Math.round(h.value.viento)}km/h</p>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={loadHistorial} className="mt-3 w-full h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border)] mono text-[11px] font-bold">Recargar desde BD</button>
          </div>

          <div className="rounded-[18px] border p-4" style={{ background:`linear-gradient(180deg, ${getNivelColor(risk?.nivel ?? "verde")}12, var(--surface))`, borderColor:`${getNivelColor(risk?.nivel ?? "verde")}33` }}>
            <p className="font-extrabold text-[13px]">Protocolo chileno si hay alerta roja</p>
            <ol className="list-decimal ml-4 mt-2 space-y-1.5 text-[12px] leading-[1.45] text-[var(--text-dim)]">
              <li>Aleja embarcaciones menores, carpas y toldos en playa.</li>
              <li>Cierra puertas y ventanas en dirección norte/oeste, corta gas si hay voladura.</li>
              <li>No grabes desde muelle. Refúgiate en estructura sólida.</li>
              <li>Avisa por WhatsApp a vecinos con este reporte + historial 7d.</li>
              <li>Sigue @Senapred y DMC. Esta app es complementaria. BD auto 10 min.</li>
            </ol>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <button onClick={compartirGrupoEmergencia} className="h-10 rounded-full bg-white text-black font-extrabold text-[11px]">WhatsApp Grupo</button>
              <button onClick={()=>setShowAutoridades(true)} className="h-10 rounded-full bg-[var(--red)] text-white font-extrabold text-[11px]">🚒 Reporte Autoridades</button>
            </div>
          </div>

          <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4">
            <p className="mono text-[10px] uppercase text-[var(--text-dim)]">Fuente datos + Persistencia</p>
            <p className="text-[12px] mt-1 leading-[1.4]">Open-Meteo Forecast + Marine API. Collections: ultimo_reporte (cada 10 min con timestamp_ISO), alertas_tromba (&gt;50), config_tromba. Gráfico Canvas 7 días con stats reales.</p>
            <div className="flex gap-2 mt-2">
              <a href="https://open-meteo.com/" target="_blank" rel="noopener" className="mono text-[11px] underline">Forecast</a>
              <a href="https://open-meteo.com/en/docs/marine-weather-api" target="_blank" rel="noopener" className="mono text-[11px] underline">Marine</a>
            </div>
            <p className="mono text-[10px] text-[var(--text-dim)] mt-3">Detector Biobío - Historial Semanal • Persistencia real via records API • {semanalStats.total} mediciones 7d</p>
          </div>
        </div>
      </main>

      {showTablaCompleta && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/70 backdrop-blur-[6px]">
          <div className="min-h-full flex items-start justify-center p-4">
            <div className="w-full max-w-[980px] rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-5 shadow-2xl mt-6">
              <div className="flex justify-between items-start gap-4 flex-wrap">
                <div>
                  <p className="mono text-[11px] tracking-[0.15em] text-[var(--text-dim)] uppercase">Tabla completa - ultimo_reporte</p>
                  <h2 className="text-[18px] font-extrabold mt-1 leading-tight">Historial 7 Días - {semanal.length} registros {isDemoSemanal ? "(DEMO)" : "(BD real)"}</h2>
                  <p className="mono text-[11px] text-[var(--text-dim)] mt-1">Cada registro: timestamp_ISO, riesgo 0-100, CAPE, viento, temp_mar, humedad, presion, ubicacion. Collection ultimo_reporte.</p>
                </div>
                <button onClick={()=>setShowTablaCompleta(false)} className="w-9 h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">✕</button>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                  <p className="mono text-[10px] uppercase text-[var(--text-dim)]">Promedio</p>
                  <p className="mono text-[18px] font-black">{semanalStats.promedio}/100</p>
                </div>
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                  <p className="mono text-[10px] uppercase text-[var(--text-dim)]">Máximo</p>
                  <p className="mono text-[18px] font-black">{semanalStats.max}/100</p>
                </div>
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                  <p className="mono text-[10px] uppercase text-[var(--text-dim)]">Naranjas</p>
                  <p className="mono text-[18px] font-black text-[var(--orange)]">{semanalStats.naranja}</p>
                </div>
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3">
                  <p className="mono text-[10px] uppercase text-[var(--text-dim)]">Rojas</p>
                  <p className="mono text-[18px] font-black text-[var(--red)]">{semanalStats.roja}</p>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-left border-collapse min-w-[720px]">
                  <thead className="bg-[var(--bg)]">
                    <tr className="mono text-[10px] uppercase text-[var(--text-dim)]">
                      <th className="p-3 font-bold">Fecha/Hora</th>
                      <th className="p-3 font-bold">Ubicación</th>
                      <th className="p-3 font-bold">Riesgo</th>
                      <th className="p-3 font-bold">Nivel</th>
                      <th className="p-3 font-bold">CAPE</th>
                      <th className="p-3 font-bold">Viento</th>
                      <th className="p-3 font-bold">Temp Mar</th>
                      <th className="p-3 font-bold">Humedad/Presión</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...semanal].sort((a,b)=> new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()).map(r=>(
                      <tr key={r.id} className="border-t border-[var(--border)] hover:bg-[var(--surface-2)] mono text-[11px]">
                        <td className="p-3 [overflow-wrap:anywhere]">{new Date(r.timestamp).toLocaleString("es-CL", { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit"})}</td>
                        <td className="p-3 font-bold">{r.ubicacion}</td>
                        <td className="p-3 font-black" style={{ color: getNivelColor(r.nivel) }}>{r.riesgo}</td>
                        <td className="p-3"><span className="px-2 py-1 rounded-full text-[10px] font-bold" style={{ background: getNivelColor(r.nivel), color: r.nivel==="amarillo" ? "black" : "white" }}>{r.nivel}</span></td>
                        <td className="p-3">{Math.round(r.cape)} J/kg</td>
                        <td className="p-3">{Math.round(r.viento)} km/h</td>
                        <td className="p-3">{r.temp_mar.toFixed(1)}°C</td>
                        <td className="p-3">{r.humedad}% / {Math.round(r.presion)} hPa</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex gap-2">
                <button onClick={()=>setShowTablaCompleta(false)} className="flex-1 h-11 rounded-full bg-white text-black font-bold">Cerrar</button>
                <button onClick={loadSemanal} className="flex-1 h-11 rounded-full bg-[var(--surface-2)] border border-[var(--border)] font-bold text-[12px]">🔄 Recargar desde BD</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showInfo && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/70 backdrop-blur-[6px]">
          <div className="min-h-full flex items-center justify-center p-4">
            <div className="w-full max-w-[560px] rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-6 shadow-2xl">
              <div className="flex justify-between items-start gap-4">
                <div>
                  <p className="mono text-[11px] tracking-[0.15em] text-[var(--text-dim)] uppercase">Educativo - Historial Semanal</p>
                  <h2 className="text-[20px] font-extrabold mt-1 leading-tight">¿Cómo funciona el historial semanal?</h2>
                </div>
                <button onClick={()=>setShowInfo(false)} className="w-9 h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">✕</button>
              </div>
              <div className="mt-4 space-y-3 text-[13px] leading-[1.6] text-[var(--text-dim)]">
                <p><span className="text-white font-bold">1. Persistencia real:</span> Cada 10 minutos la app hace fetch y guarda en collection ultimo_reporte via records API: timestamp_ISO como id, riesgo 0-100, CAPE, viento, temp_mar, humedad, presion, ubicacion.</p>
                <p><span className="text-white font-bold">2. Alertas:</span> Si riesgo &gt;50 se guarda también en alertas_tromba. Config del usuario en config_tromba.</p>
                <p><span className="text-white font-bold">3. Gráfico 7 días:</span> Canvas con línea de riesgo 0-100, área degradada, puntos coloreados por nivel. Si hay menos de 8 mediciones, muestra demo simulado de la semana pasada para que veas el diseño.</p>
                <p><span className="text-white font-bold">4. Estadísticas:</span> Promedio semanal, pico máximo, cantidad naranjas/rojas. Botón Ver tabla completa muestra todos los registros guardados.</p>
                <p className="text-white">Al cargar, la app hace records.list para ultimo_reporte y alertas_tromba para reconstruir todo. Si la API falla, usa demo sin perder la UI.</p>
              </div>
              <button onClick={()=>setShowInfo(false)} className="mt-5 w-full h-11 rounded-full bg-white text-black font-bold">Entendido</button>
            </div>
          </div>
        </div>
      )}

      {showConfig && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/70 backdrop-blur-[6px]">
          <div className="min-h-full flex items-center justify-center p-4">
            <div className="w-full max-w-[480px] rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-6 shadow-2xl">
              <div className="flex justify-between items-start gap-4">
                <div>
                  <p className="mono text-[11px] tracking-[0.15em] text-[var(--text-dim)] uppercase">Configuración • BD real</p>
                  <h2 className="text-[18px] font-extrabold mt-1 leading-tight">Panel de Configuración</h2>
                  <p className="mono text-[11px] text-[var(--text-dim)] mt-1">Se guarda en config_tromba via records API</p>
                </div>
                <button onClick={()=>setShowConfig(false)} className="w-9 h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">✕</button>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <label className="mono text-[11px] uppercase text-[var(--text-dim)]">Número WhatsApp chileno</label>
                  <input value={whatsappNumber} onChange={e=>setWhatsappNumber(e.target.value)} placeholder="+56 9 1234 5678" className="mt-1 w-full h-11 rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3 mono text-[13px] outline-none focus:border-[var(--accent)]"/>
                </div>

                <div>
                  <label className="mono text-[11px] uppercase text-[var(--text-dim)] flex items-center justify-between">
                    <span>Intervalo de actualización + guardado BD</span>
                    <span className="text-[var(--green)] font-black">AUTO {intervaloMinutos} MIN</span>
                  </label>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[
                      { v:10, label:"10 min", recom:true },
                      { v:15, label:"15 min", recom:false },
                      { v:30, label:"30 min", recom:false },
                    ].map(opt=>(
                      <button
                        key={opt.v}
                        onClick={()=>setIntervaloMinutos(opt.v)}
                        className={`h-[52px] rounded-xl border flex flex-col items-center justify-center gap-0.5 transition ${intervaloMinutos===opt.v ? "bg-[var(--green)] text-black border-[var(--green)] font-black shadow-[0_0_18px_rgba(34,197,94,0.4)]" : "bg-[var(--bg)] border-[var(--border)] text-[var(--text-dim)] hover:text-white"}`}
                      >
                        <span className="mono text-[13px]">{opt.label}</span>
                        {opt.recom && <span className="mono text-[8px] uppercase tracking-[0.08em]">{intervaloMinutos===opt.v ? "✓ Recomendado" : "Recomendado"}</span>}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mono text-[11px] uppercase text-[var(--text-dim)]">Comunas favoritas</label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {COMUNAS.map(c=>(
                      <label key={c.nombre} className={`flex items-center gap-2 h-10 rounded-xl border px-3 cursor-pointer transition ${favoritas.includes(c.nombre) ? "bg-[var(--surface-3)] border-[var(--accent)]" : "bg-[var(--bg)] border-[var(--border)]"}`}>
                        <input type="checkbox" checked={favoritas.includes(c.nombre)} onChange={e=>{
                          if (e.target.checked) setFavoritas([...favoritas, c.nombre]);
                          else setFavoritas(favoritas.filter(f=>f!==c.nombre));
                        }} className="accent-[#5ee9ff]"/>
                        <span className="text-[12px] font-bold">{c.nombre}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mono text-[11px] uppercase text-[var(--text-dim)]">Tono de alerta sonora</label>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[
                      { id:"sirena", label:"🚨 Sirena" },
                      { id:"pulso", label:"📟 Pulso" },
                      { id:"campana", label:"🔔 Campana" },
                    ].map(t=>(
                      <button key={t.id} onClick={()=>{ setTono(t.id as any); playTone(t.id as any); }} className={`h-11 rounded-xl border mono text-[12px] font-bold ${tono===t.id ? "bg-white text-black border-white" : "bg-[var(--bg)] border-[var(--border)] text-[var(--text-dim)]"}`}>{t.label}</button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-2">
                <button onClick={()=>setShowConfig(false)} className="h-11 rounded-full bg-[var(--surface-2)] border border-[var(--border)] font-bold text-[13px]">Cancelar</button>
                <button onClick={guardarConfig} className="h-11 rounded-full bg-white text-black font-extrabold text-[13px]">💾 Guardar en BD</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAutoridades && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/70 backdrop-blur-[6px]">
          <div className="min-h-full flex items-center justify-center p-4">
            <div className="w-full max-w-[620px] rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-6 shadow-2xl">
              <div className="flex justify-between items-start gap-4">
                <div>
                  <p className="mono text-[11px] tracking-[0.15em] text-[var(--text-dim)] uppercase">Reporte Oficial</p>
                  <h2 className="text-[18px] font-extrabold mt-1 leading-tight">Reporte para Autoridades - Con historial semanal</h2>
                </div>
                <button onClick={()=>setShowAutoridades(false)} className="w-9 h-9 rounded-full bg-[var(--surface-2)] border border-[var(--border)]">✕</button>
              </div>
              <div className="mt-4">
                <textarea readOnly value={generarReporteAutoridades()} className="w-full h-[360px] rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 mono text-[11px] leading-[1.5] text-[var(--text)] outline-none resize-none [overflow-wrap:anywhere]"/>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button onClick={copiarReporteAutoridades} className="h-11 rounded-full bg-[var(--surface-2)] border border-[var(--border)] font-bold text-[12px]">📋 Copiar texto</button>
                <button onClick={()=>abrirWhatsapp(generarReporteAutoridades())} className="h-11 rounded-full bg-[#25D366] text-black font-extrabold text-[12px]">📲 Enviar por WhatsApp</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <footer className="max-w-[1280px] mx-auto px-6 py-8 mono text-[10px] text-[var(--text-dim)] text-center">
        Detector Biobío - Historial Semanal • Persistencia real: ultimo_reporte cada 10 min (timestamp ISO), alertas_tromba &gt;50, config_tromba • Gráfico Canvas 7 días • {semanalStats.total} mediciones • AUTO {intervaloMinutos} MIN • BD via records API
      </footer>

      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] bg-[var(--surface-2)] border border-[var(--border)] text-white px-4 py-2 rounded-full mono text-[12px] shadow-xl max-w-[90vw] text-center [overflow-wrap:anywhere]">
          {toast}
        </div>
      )}
    </div>
  );
}
