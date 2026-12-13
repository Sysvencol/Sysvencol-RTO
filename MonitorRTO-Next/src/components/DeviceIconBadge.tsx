import { Cloud, Monitor, Router, Server, Shield } from "lucide-react";
import type { DeviceIcon } from "../types";

export function DeviceIconGlyph({
  icon,
  className = "h-5 w-5",
}: {
  icon: DeviceIcon;
  className?: string;
}) {
  switch (icon) {
    case "Server":
      return <Server className={className} />;
    case "Router":
      return <Router className={className} />;
    case "Firewall":
      return <Shield className={className} />;
    case "Cloud":
      return <Cloud className={className} />;
    default:
      return <Monitor className={className} />;
  }
}
