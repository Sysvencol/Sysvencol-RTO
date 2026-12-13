import cameraImg from "../assets/equip/camera.png";
import firewallImg from "../assets/equip/firewall.png";
import plcImg from "../assets/equip/plc.png";
import routerImg from "../assets/equip/router.png";
import satelliteImg from "../assets/equip/satellite.png";
import serverImg from "../assets/equip/server.png";
import switchImg from "../assets/equip/switch.png";
import workstationImg from "../assets/equip/workstation.png";
import type { DeviceIcon } from "../types";

export type IllustrationKind =
  | DeviceIcon
  | "switch"
  | "router"
  | "antenna"
  | "patch"
  | "monitor"
  | "camera"
  | "plc";

interface DeviceIllustrationProps {
  kind: IllustrationKind;
  nameHint?: string;
  status?: "online" | "degraded" | "offline" | "maintenance" | "waiting" | "idle";
  className?: string;
  style?: React.CSSProperties;
}

function resolveAsset(kind: IllustrationKind, nameHint?: string): string {
  const hint = (nameHint || "").toLowerCase();
  if (hint.includes("plc") || kind === "plc") return plcImg;
  if (hint.includes("cámara") || hint.includes("camara") || hint.includes("cctv") || kind === "camera") {
    return cameraImg;
  }
  if (hint.includes("switch") || kind === "switch" || kind === "patch") return switchImg;
  if (hint.includes("starlink") || hint.includes("antena") || kind === "Cloud" || kind === "antenna") {
    return satelliteImg;
  }
  if (hint.includes("mikrotik") || kind === "Router" || kind === "router") return routerImg;
  if (kind === "Firewall" || hint.includes("firewall")) return firewallImg;
  if (kind === "Server" || hint.includes("servidor") || hint.includes("wits") || hint.includes("box")) {
    return serverImg;
  }
  return workstationImg;
}

/**
 * Uniform Microsoft Fluency studio-grade hardware illustrations bundled offline
 * inside the app (matches Figma v3.0 1:1).
 */
export function DeviceIllustration({
  kind,
  nameHint,
  className = "h-9 w-9",
  style,
}: DeviceIllustrationProps) {
  const src = resolveAsset(kind, nameHint);
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      style={style}
      className={`object-contain select-none ${className}`}
    />
  );
}
