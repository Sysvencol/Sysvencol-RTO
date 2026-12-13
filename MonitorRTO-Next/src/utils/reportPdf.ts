import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getDailySummary, getOutages, saveExportedFile } from "../api";
import type { MonitorSnapshot } from "../types";

function formatDur(sec: number | null): string {
  if (!sec || sec <= 0) return "En curso";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export async function generateExecutivePdfReport(
  snapshot: MonitorSnapshot,
  period: "weekly" | "monthly"
): Promise<string> {
  const daysBack = period === "weekly" ? 7 : 30;
  const now = new Date();
  const cutoff = new Date(now.getTime() - daysBack * 86400 * 1000);

  const [allOutages, dailyRows] = await Promise.all([
    getOutages(500),
    getDailySummary(daysBack),
  ]);

  const outages = allOutages.filter((o) => {
    const dt = new Date(o.startedAt);
    return Number.isNaN(dt.getTime()) || dt >= cutoff;
  });

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();

  // Corporate Sysvencol Header Banner (#243F60)
  doc.setFillColor(36, 63, 96);
  doc.rect(0, 0, pageW, 34, "F");
  doc.setTextColor(147, 197, 253);
  doc.setFontSize(8);
  doc.setFont("helvetica", "bold");
  doc.text("SYSVENCOL, C.A. — INFORME EJECUTIVO DE DISPONIBILIDAD RTO", 14, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont("helvetica", "bolditalic");
  const titlePeriod = period === "weekly" ? "Reporte Semanal (Últimos 7 días)" : "Reporte Mensual (Últimos 30 días)";
  doc.text(`${titlePeriod} — ${snapshot.rigName}`, 14, 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Locación: ${snapshot.locationName}  |  Estación: ${snapshot.stationName}  |  Emitido: ${now.toLocaleString()}`,
    14,
    28
  );

  // KPI Summary Boxes
  const avgSla =
    dailyRows.length > 0
      ? dailyRows.reduce((acc, r) => acc + r.availabilityPct, 0) / dailyRows.length
      : snapshot.devices.length > 0
        ? snapshot.devices.reduce((acc, d) => acc + d.uptimePct, 0) / snapshot.devices.length
        : 100;
  const totalDowntimeSec = outages.reduce((acc, o) => acc + (o.durationSec || 0), 0);

  const kpis = [
    { label: "DISPONIBILIDAD SLA", value: `${avgSla.toFixed(2)}%`, color: [5, 150, 105] as [number, number, number] },
    { label: "TOTAL INCIDENTES", value: String(outages.length), color: [225, 29, 72] as [number, number, number] },
    { label: "TIEMPO CAÍDO", value: formatDur(totalDowntimeSec), color: [217, 119, 6] as [number, number, number] },
    { label: "EQUIPOS MONITOR.", value: String(snapshot.devices.length), color: [37, 99, 235] as [number, number, number] },
  ];

  const boxW = (pageW - 28 - 9) / 4;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 40, boxW, 18, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, 46);
    doc.setFontSize(13);
    doc.setTextColor(k.color[0], k.color[1], k.color[2]);
    doc.text(k.value, x + 3, 54);
  });

  // Table 1: Equipment Summary
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(15, 23, 42);
  doc.text("1. Resumen de Disponibilidad por Equipo", 14, 67);

  autoTable(doc, {
    startY: 70,
    head: [["Equipo", "IP / Host", "Grupo", "Estado Actual", "Latencia Prom.", "SLA %", "Caídas"]],
    body: snapshot.devices.map((d) => [
      d.device.name,
      d.device.host,
      d.device.groupName,
      d.state.toUpperCase(),
      d.avgLatencyMs !== null ? `${d.avgLatencyMs.toFixed(1)} ms` : "—",
      `${d.uptimePct.toFixed(1)}%`,
      String(d.outagesToday),
    ]),
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // Table 2: Incidents Log
  const afterTable1 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 130;
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Bitácora de Caídas (${outages.length} eventos en el período)`, 14, afterTable1 + 10);

  autoTable(doc, {
    startY: afterTable1 + 13,
    head: [["Equipo", "IP", "Inicio", "Duración", "Estado", "Notas"]],
    body:
      outages.length > 0
        ? outages.slice(0, 60).map((o) => [
            o.deviceName,
            o.host,
            o.startedAt,
            formatDur(o.durationSec),
            o.status.toUpperCase(),
            o.notes || "—",
          ])
        : [["Sin incidentes registrados en este período", "", "", "", "", ""]],
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [36, 63, 96], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // Footer
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Sysvencol, C.A. · Monitor RTO Next · rto.sysvencol.com — Página ${i} de ${pageCount}`,
      14,
      doc.internal.pageSize.getHeight() - 8
    );
  }

  const stamp = now.toISOString().slice(0, 10);
  const rigSlug = snapshot.rigName.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const filename = `Reporte_${period === "weekly" ? "Semanal" : "Mensual"}_${rigSlug}_${stamp}.pdf`;
  const arrayBuf = doc.output("arraybuffer");
  return saveExportedFile(filename, new Uint8Array(arrayBuf));
}
