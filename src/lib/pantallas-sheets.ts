import { ESTADO_PANTALLA_LABELS, latestPantallaReports, pantallaTime, type PantallaEstado, type PantallaReport } from "@/lib/pantallas";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ENCODER = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; content: string }[]): Uint8Array {
  const encoded = entries.map(entry => {
    const nameBytes = ENCODER.encode(entry.name);
    const dataBytes = ENCODER.encode(entry.content);
    return { nameBytes, dataBytes, crc: crc32(dataBytes) };
  });

  let localSize = 0;
  let centralSize = 0;
  for (const item of encoded) {
    localSize += 30 + item.nameBytes.length + item.dataBytes.length;
    centralSize += 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  const offsets: number[] = [];
  let pos = 0;

  for (const item of encoded) {
    offsets.push(pos);
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0x0800, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0x5421, true);
    view.setUint32(pos + 14, item.crc, true);
    view.setUint32(pos + 18, item.dataBytes.length, true);
    view.setUint32(pos + 22, item.dataBytes.length, true);
    view.setUint16(pos + 26, item.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);
    pos += 30;
    out.set(item.nameBytes, pos);
    pos += item.nameBytes.length;
    out.set(item.dataBytes, pos);
    pos += item.dataBytes.length;
  }

  const centralStart = pos;
  for (let i = 0; i < encoded.length; i++) {
    const item = encoded[i];
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0, true);
    view.setUint16(pos + 14, 0x5421, true);
    view.setUint32(pos + 16, item.crc, true);
    view.setUint32(pos + 20, item.dataBytes.length, true);
    view.setUint32(pos + 24, item.dataBytes.length, true);
    view.setUint16(pos + 28, item.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true);
    view.setUint16(pos + 32, 0, true);
    view.setUint16(pos + 34, 0, true);
    view.setUint16(pos + 36, 0, true);
    view.setUint32(pos + 38, 0, true);
    view.setUint32(pos + 42, offsets[i], true);
    pos += 46;
    out.set(item.nameBytes, pos);
    pos += item.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, encoded.length, true);
  view.setUint16(pos + 10, encoded.length, true);
  view.setUint32(pos + 12, centralSize, true);
  view.setUint32(pos + 16, centralStart, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

function escapeXml(text: string): string {
  return text
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Google Sheets' =IMAGE() does not support WebP/HEIC/AVIF.
 * Cloudinary delivers JPEG automatically when swapping those extensions to .jpg;
 * standard .jpg/.png URLs are preserved verbatim.
 */
export function sheetImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:"
      && parsed.hostname === "res.cloudinary.com"
      && parsed.pathname.includes("/image/upload/")
      && /\.(?:webp|heic|heif|avif)$/i.test(parsed.pathname)
    ) {
      parsed.pathname = parsed.pathname.replace(/\.(?:webp|heic|heif|avif)$/i, ".jpg");
      return parsed.toString();
    }
  } catch {
    // Keep original URL if parsing fails.
  }
  return trimmed;
}

function inlineStringCell(ref: string, text: string, style: number): string {
  const safe = escapeXml(text.replace(/\r\n?/g, "\n"));
  return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${safe}</t></is></c>`;
}

function imageFormulaCell(ref: string, url: string, style: number): string {
  const normalized = sheetImageUrl(url);
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") return inlineStringCell(ref, normalized, style);
  } catch {
    return inlineStringCell(ref, normalized, style);
  }
  const safeUrl = escapeXml(normalized.replace(/"/g, "%22"));
  return `<c r="${ref}" s="${style}"><f>IMAGE("${safeUrl}")</f></c>`;
}

function emptyCell(ref: string, style: number): string {
  return `<c r="${ref}" s="${style}"/>`;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Reporte de pantallas" sheetId="1" r:id="rId1"/>
  </sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;

const WORKBOOK_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="10"/><color rgb="FF17382B"/><name val="Arial"/></font>
    <font><b/><sz val="14"/><color rgb="FF17382B"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF17382B"/><name val="Arial"/></font>
    <font><sz val="9"/><color rgb="FF52665C"/><name val="Arial"/></font>
    <font><b/><sz val="9"/><color rgb="FFB91C1C"/><name val="Arial"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF3F0"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE6EEE9"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF5F7F5"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFC9D6CE"/></left>
      <right style="thin"><color rgb="FFC9D6CE"/></right>
      <top style="thin"><color rgb="FFC9D6CE"/></top>
      <bottom style="thin"><color rgb="FFC9D6CE"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFC9D6CE"/></left>
      <right style="thin"><color rgb="FFC9D6CE"/></right>
      <top style="thin"><color rgb="FFC9D6CE"/></top>
      <bottom style="medium"><color rgb="FF8FA89B"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFC9D6CE"/></left>
      <right style="thin"><color rgb="FFC9D6CE"/></right>
      <top style="thin"><color rgb="FFC9D6CE"/></top>
      <bottom/>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="10">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="3" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="3" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

const PHOTO_COLS = ["B", "C", "D"] as const;

export function buildPantallasSheetXml(reports: PantallaReport[], dateLabel: string): string {
  const rows = latestPantallaReports(reports);
  if (!rows.length) throw new Error("Selecciona al menos un reporte con fotos.");

  const rowXml: string[] = [];
  const merges: string[] = ["A1:D1"];

  rowXml.push(
    `<row r="1" spans="1:4" ht="30" customHeight="1">${inlineStringCell("A1", `Reporte de pantallas · ${dateLabel}`, 1)}${emptyCell("B1", 1)}${emptyCell("C1", 1)}${emptyCell("D1", 1)}</row>`
  );
  rowXml.push(
    `<row r="2" spans="1:4" ht="24" customHeight="1">${inlineStringCell("A2", "Casita y notas", 2)}${inlineStringCell("B2", "Pantalla 1", 3)}${inlineStringCell("C2", "Pantalla 2", 3)}${inlineStringCell("D2", "Pantalla 3", 3)}</row>`
  );

  let currentRow = 3;
  for (const report of rows) {
    const imgRow = currentRow;
    const capRow = currentRow + 1;
    merges.push(`A${imgRow}:A${capRow}`);

    const metaLines = [
      `Casita ${report.numero_casita ?? ""}`,
      `${pantallaTime(report.fecha_hora)} · ${report.nombre_usuario}`,
    ];
    if (report.notas?.trim()) metaLines.push("", `Notas: ${report.notas.trim()}`);
    const infoText = metaLines.join("\n");

    const imgCells = [inlineStringCell(`A${imgRow}`, infoText, 4)];
    const capCells = [emptyCell(`A${capRow}`, 4)];

    for (let i = 0; i < PHOTO_COLS.length; i++) {
      const col = PHOTO_COLS[i];
      const photo = report.fotos[i];
      if (!photo) {
        imgCells.push(emptyCell(`${col}${imgRow}`, 8));
        capCells.push(emptyCell(`${col}${capRow}`, 9));
        continue;
      }
      imgCells.push(imageFormulaCell(`${col}${imgRow}`, photo.url, 5));
      const estadoTexto = ESTADO_PANTALLA_LABELS[photo.estado as PantallaEstado] || photo.estado;
      const codigoTexto = photo.codigo ? ` · #${photo.codigo}` : "";
      const puntosTexto = photo.puntos != null && photo.estado !== "en buen estado" && photo.estado !== "no hay pantalla"
        ? ` (${photo.puntos} ${photo.puntos === 1 ? "pt" : "pts"})`
        : "";
      const caption = `${photo.ubicacion}${codigoTexto} · ${estadoTexto}${puntosTexto}`;
      const damaged = ["moderada", "grave", "defectuosa"].includes(photo.estado);
      capCells.push(inlineStringCell(`${col}${capRow}`, caption, damaged ? 7 : 6));
    }

    rowXml.push(`<row r="${imgRow}" spans="1:4" ht="145" customHeight="1">${imgCells.join("")}</row>`);
    rowXml.push(`<row r="${capRow}" spans="1:4" ht="28" customHeight="1">${capCells.join("")}</row>`);
    currentRow += 2;
  }

  const lastRow = currentRow - 1;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:D${lastRow}"/>
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="30" customWidth="1"/>
    <col min="2" max="4" width="32" customWidth="1"/>
  </cols>
  <sheetData>${rowXml.join("")}</sheetData>
  <mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

/** Builds a Google Sheets–ready .xlsx file formatted like the PDF, embedding photos via real =IMAGE("...") formulas. */
export function createPantallasSheet(reports: PantallaReport[]): File {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const sheetXml = buildPantallasSheetXml(reports, date);
  const bytes = buildZip([
    { name: "[Content_Types].xml", content: CONTENT_TYPES_XML },
    { name: "_rels/.rels", content: ROOT_RELS_XML },
    { name: "xl/workbook.xml", content: WORKBOOK_XML },
    { name: "xl/_rels/workbook.xml.rels", content: WORKBOOK_RELS_XML },
    { name: "xl/styles.xml", content: STYLES_XML },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml },
  ]);

  return new File([new Uint8Array(bytes)], `reporte-pantallas-${date}.xlsx`, { type: XLSX_MIME });
}
