import { useEffect, useMemo, useRef, useState } from "react";
import { MapPinOff } from "lucide-react";
import L from "leaflet";
import "leaflet.markercluster";
import "leaflet/dist/leaflet.css";
import "./visuals.css";

const number = new Intl.NumberFormat("ru-RU");
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

interface MapSite {
  id: string;
  name?: string | null;
  status?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

function located(
  site: MapSite,
): site is MapSite & { latitude: number; longitude: number } {
  return (
    finite(site.latitude) &&
    Math.abs(site.latitude) <= 90 &&
    finite(site.longitude) &&
    Math.abs(site.longitude) <= 180
  );
}

function siteState(status: string | null | undefined) {
  if (status === "normal" || status === "online")
    return { label: "В сети", tone: "online" };
  if (status === "offline") return { label: "Нет связи", tone: "offline" };
  if (status === "warning")
    return { label: "Часть устройств без связи", tone: "warning" };
  if (status === "empty") return { label: "Без устройств", tone: "unknown" };
  return { label: "Нет данных", tone: "unknown" };
}

export default function SiteMap({
  sites,
  compact = false,
  onOpen,
}: {
  sites: MapSite[];
  compact?: boolean;
  onOpen?: (id: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const instance = useRef<L.Map | null>(null);
  const fitted = useRef(false);
  const open = useRef(onOpen);
  const stations = useMemo(() => sites.filter(located), [sites]);
  const populated = stations.length > 0;
  const [tilesFailed, setTilesFailed] = useState(false);
  useEffect(() => {
    open.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    if (!element.current || !populated) return;
    const map = L.map(element.current, {
      scrollWheelZoom: false,
      maxZoom: 19,
      zoomControl: false,
    });
    let failed = 0;
    const tiles = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    );
    tiles.on("tileerror", () => {
      if (++failed >= 3) setTilesFailed(true);
    });
    tiles.on("tileload", () => {
      failed = 0;
      setTilesFailed(false);
    });
    tiles.addTo(map);
    L.control
      .zoom({
        position: "topright",
        zoomInTitle: "Приблизить",
        zoomOutTitle: "Отдалить",
      })
      .addTo(map);
    instance.current = map;
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      map.remove();
      instance.current = null;
      fitted.current = false;
    };
  }, [populated]);

  useEffect(() => {
    const map = instance.current;
    if (!map || !stations.length) return;
    const bounds = L.latLngBounds([]);
    const cluster = L.markerClusterGroup({
      maxClusterRadius: 42,
      showCoverageOnHover: false,
      animate: false,
      iconCreateFunction: (group) =>
        L.divIcon({
          className: "ata-site-cluster",
          iconSize: [38, 38],
          html: "<span>" + group.getChildCount() + "</span>",
        }),
    });
    for (const site of stations) {
      const state = siteState(site.status);
      const label = (site.name || "Объект " + site.id) + " · " + state.label;
      const latlng: L.LatLngTuple = [site.latitude, site.longitude];
      const marker = L.marker(latlng, {
        title: label,
        alt: label,
        keyboard: true,
        icon: L.divIcon({
          className: "ata-map-marker " + state.tone,
          html: "<i></i>",
          iconSize: [22, 22],
        }),
      });
      const popup = document.createElement("div");
      popup.className = "ata-site-popup";
      const link = document.createElement("a");
      link.textContent = site.name || "Объект " + site.id;
      link.href = "/sites/" + encodeURIComponent(site.id);
      link.addEventListener("click", (event) => {
        if (
          !open.current ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        open.current(site.id);
      });
      const status = document.createElement("span");
      status.textContent = state.label;
      popup.append(link, status);
      marker.bindPopup(popup);
      cluster.addLayer(marker);
      bounds.extend(latlng);
    }
    if (!fitted.current) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: false });
      fitted.current = true;
    }
    map.addLayer(cluster);
    return () => {
      cluster.remove();
    };
  }, [stations]);

  return (
    <div className={"ata-map" + (compact ? " compact" : "")}>
      {populated ? (
        <div
          ref={element}
          className="ata-map-canvas"
          role="region"
          aria-label="Карта станций"
        />
      ) : (
        <div className="ata-map-empty">
          <MapPinOff aria-hidden="true" />
          <strong>Нет объектов с координатами</strong>
        </div>
      )}
      {populated && tilesFailed && (
        <div className="ata-map-note" role="status">
          Картографическая подложка недоступна
        </div>
      )}
      {populated && sites.length > stations.length && (
        <div className="ata-map-count">
          Без координат · {number.format(sites.length - stations.length)}
        </div>
      )}
    </div>
  );
}
