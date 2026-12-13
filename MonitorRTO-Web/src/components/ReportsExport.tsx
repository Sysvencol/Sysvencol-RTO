"use client";

import { Download, FileText } from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDuration, type DeviceRow, type OutageRow, type RigRow } from "./types";

interface ReportsExportProps {
  scopeLabel: string;
  rigs: RigRow[];
  devices: DeviceRow[];
  outages: OutageRow[];
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function ReportsExport({ scopeLabel, rigs, devices, outages }: ReportsExportProps) {
  const rigNameMap = new Map(rigs.map((r) => [r.id, r.name]));
  const dateStamp = new Date().toISOString().slice(0, 10);

  function handleExportCsv() {
    const headers = [
      "Taladro",
      "Equipo",
      "Host / IP",
      "Grupo",
      "Estado",
      "Latencia (ms)",
      "SLA (%)",
      "Mantenimiento",
    ];
    const rows = devices.map((d) => [
      rigNameMap.get(d.rigId) ?? d.rigId,
      d.name,
      d.host,
      d.groupName,
      d.state,
      d.latencyMs !== null ? d.latencyMs.toFixed(1) : "",
      d.uptimePct.toFixed(1),
      d.maintenanceUntil ? d.maintenanceReason || "Activo" : "",
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
    downloadBlob(`MonitorRTO_Equipos_${dateStamp}.csv`, csv, "text/csv;charset=utf-8;");
  }

  function handleExportOutagesCsv() {
    const headers = ["Taladro", "Equipo", "IP", "Inicio", "Fin", "Duración", "Estado", "Estación", "Notas"];
    const rows = outages.map((o) => [
      rigNameMap.get(o.rigId) ?? o.rigId,
      o.deviceName,
      o.host,
      o.startedAt,
      o.endedAt ?? "",
      formatDuration(o.durationSec),
      o.status,
      o.station,
      o.notes,
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
    downloadBlob(`MonitorRTO_Caidas_${dateStamp}.csv`, csv, "text/csv;charset=utf-8;");
  }

  function handleExportPdf() {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 297, 24, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("SYSVENCOL RTO — Reporte Operacional de Red", 14, 11);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(
      `Alcance: ${scopeLabel}  ·  Generado: ${new Date().toLocaleString("es-VE")}`,
      14,
      18
    );

    const online = devices.filter((d) => d.state === "online" || d.state === "degraded").length;
    const offline = devices.filter((d) => d.state === "offline").length;
    const avgSla =
      devices.length > 0
        ? (devices.reduce((acc, d) => acc + d.uptimePct, 0) / devices.length).toFixed(2)
        : "100.00";

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text(
      `Resumen: ${online}/${devices.length} en línea  |  ${offline} caído(s)  |  SLA Promedio: ${avgSla}%  |  Caídas registradas: ${outages.length}`,
      14,
      32
    );

    autoTable(doc, {
      startY: 36,
      head: [["Taladro", "Equipo", "IP", "Grupo", "Estado", "Latencia", "SLA %"]],
      body: devices.map((d) => [
        rigNameMap.get(d.rigId) ?? d.rigId,
        d.name,
        d.host,
        d.groupName,
        d.state.toUpperCase(),
        d.latencyMs !== null ? `${d.latencyMs.toFixed(1)} ms` : "—",
        `${d.uptimePct.toFixed(1)}%`,
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 64, 175] },
    });

    if (outages.length > 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("Historial de Caídas", 14, 16);
      autoTable(doc, {
        startY: 22,
        head: [["Taladro", "Equipo", "IP", "Inicio", "Duración", "Estado", "Notas"]],
        body: outages.slice(0, 80).map((o) => [
          rigNameMap.get(o.rigId) ?? o.rigId,
          o.deviceName,
          o.host,
          new Date(o.startedAt).toLocaleString("es-VE"),
          formatDuration(o.durationSec),
          o.status,
          o.notes || "—",
        ]),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [185, 28, 28] },
      });
    }

    doc.save(`MonitorRTO_Reporte_${dateStamp}.pdf`);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={handleExportCsv}
        title="Exportar equipos filtrados a CSV"
        className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-emerald-600" />
        CSV Equipos
      </button>
      <button
        type="button"
        onClick={handleExportOutagesCsv}
        title="Exportar historial de caídas a CSV"
        className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-amber-600" />
        CSV Caídas
      </button>
      <button
        type="button"
        onClick={handleExportPdf}
        title="Generar reporte PDF gerencial"
        className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
      >
        <FileText className="h-3.5 w-3.5" />
        PDF
      </button>
    </div>
  );
}
