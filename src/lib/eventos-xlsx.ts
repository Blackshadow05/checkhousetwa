import {
  COLUMNAS_EXPORTACION_EVENTO,
  construirFilasExportacion,
  sanitizarCeldaHoja,
} from "@/lib/eventos-export";
import type { EventoInvitadoRow } from "@/types/database";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const INVALID_XML_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(texto: string): string {
  return texto
    .replace(INVALID_XML_CHARS_RE, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function dosDateTime(date: Date): { time: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    dosDate: ((year - 1980) << 9) | (month << 5) | day,
  };
}

type ZipEntry = {
  name: string;
  data: Uint8Array;
};

function buildZip(entries: readonly ZipEntry[], now: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const { time, dosDate } = dosDateTime(now);

  const encoded = entries.map((entry) => ({
    nameBytes: encoder.encode(entry.name),
    data: entry.data,
    crc: crc32(entry.data),
    offset: 0,
  }));

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of encoded) {
    item.offset = localTotal;
    localTotal += 30 + item.nameBytes.length + item.data.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let cursor = 0;

  // Local file headers + raw file bytes (method 0: STORE)
  for (const item of encoded) {
    view.setUint32(cursor, 0x04034b50, true);
    view.setUint16(cursor + 4, 20, true); // version needed
    view.setUint16(cursor + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(cursor + 8, 0, true); // STORE
    view.setUint16(cursor + 10, time, true);
    view.setUint16(cursor + 12, dosDate, true);
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.data.length, true);
    view.setUint32(cursor + 22, item.data.length, true);
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true);
    cursor += 30;
    out.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
    out.set(item.data, cursor);
    cursor += item.data.length;
  }

  const centralStart = cursor;

  // Central directory headers
  for (const item of encoded) {
    view.setUint32(cursor, 0x02014b50, true);
    view.setUint16(cursor + 4, 20, true); // version made by
    view.setUint16(cursor + 6, 20, true); // version needed
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(cursor + 10, 0, true); // STORE
    view.setUint16(cursor + 12, time, true);
    view.setUint16(cursor + 14, dosDate, true);
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.data.length, true);
    view.setUint32(cursor + 24, item.data.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // extra len
    view.setUint16(cursor + 32, 0, true); // comment len
    view.setUint16(cursor + 34, 0, true); // disk start
    view.setUint16(cursor + 36, 0, true); // internal attrs
    view.setUint32(cursor + 38, 0, true); // external attrs
    view.setUint32(cursor + 42, item.offset, true);
    cursor += 46;
    out.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  }

  // End of central directory record
  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, encoded.length, true);
  view.setUint16(cursor + 10, encoded.length, true);
  view.setUint32(cursor + 12, centralTotal, true);
  view.setUint32(cursor + 16, centralStart, true);
  view.setUint16(cursor + 20, 0, true);

  return out;
}

function buildContentTypesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    "</Types>"
  );
}

function buildRootRelsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    "</Relationships>"
  );
}

function buildWorkbookXml(sheetName: string): string {
  const safeName = escapeXml(
    sheetName.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Invitados",
  );
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets>` +
    "</workbook>"
  );
}

function buildWorkbookRelsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    "</Relationships>"
  );
}

function buildStylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2">' +
    '<font><sz val="11"/><color rgb="FF263B31"/><name val="Arial"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>' +
    "</fonts>" +
    '<fills count="4">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF285542"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF6F7F4"/><bgColor indexed="64"/></patternFill></fill>' +
    "</fills>" +
    '<borders count="2">' +
    "<border><left/><right/><top/><bottom/><diagonal/></border>" +
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE5E9E1"/></bottom><diagonal/></border>' +
    "</borders>" +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="6">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    // 1: Header
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    // 2: Body odd left
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    // 3: Body even left (subtle zebra)
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    // 4: Body odd center (#)
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    // 5: Body even center (#)
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    "</cellXfs>" +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>"
  );
}

function buildWorksheetXml(invitados: readonly EventoInvitadoRow[]): string {
  const headers = [...COLUMNAS_EXPORTACION_EVENTO];
  const rows = construirFilasExportacion(invitados);
  const totalRows = rows.length + 1;
  const lastCol = columnLetter(headers.length - 1);

  const minWidths = [6, 26, 13, 15, 12, 15, 14, 14, 24];
  const widths = headers.map((header, colIdx) => {
    let maxLen = Math.max(header.length, minWidths[colIdx] ?? 12);
    for (const row of rows) {
      const len = (row[colIdx] ?? "").length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, maxLen + 3);
  });

  const colsXml = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
    )
    .join("");

  const headerCells = headers
    .map((header, colIdx) => {
      const ref = `${columnLetter(colIdx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(header)}</t></is></c>`;
    })
    .join("");

  const bodyRowsXml = rows
    .map((row, rowIdx) => {
      const rowNum = rowIdx + 2;
      const even = rowIdx % 2 === 1;
      const textStyle = even ? 3 : 2;
      const numStyle = even ? 5 : 4;
      const cells = row
        .map((rawValue, colIdx) => {
          const ref = `${columnLetter(colIdx)}${rowNum}`;
          if (colIdx === 0) {
            return `<c r="${ref}" t="n" s="${numStyle}"><v>${rowIdx + 1}</v></c>`;
          }
          const safe = sanitizarCeldaHoja(rawValue.replace(/\r?\n+/g, " "));
          if (!safe) {
            return `<c r="${ref}" s="${textStyle}"/>`;
          }
          return `<c r="${ref}" t="inlineStr" s="${textStyle}"><is><t xml:space="preserve">${escapeXml(safe)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowNum}" ht="21" customHeight="1">${cells}</row>`;
    })
    .join("");

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="A1:${lastCol}${totalRows}"/>` +
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    "</sheetView></sheetViews>" +
    '<sheetFormatPr defaultRowHeight="20"/>' +
    `<cols>${colsXml}</cols>` +
    "<sheetData>" +
    `<row r="1" ht="26" customHeight="1">${headerCells}</row>` +
    bodyRowsXml +
    "</sheetData>" +
    `<autoFilter ref="A1:${lastCol}${totalRows}"/>` +
    "</worksheet>"
  );
}

export function generarXlsxEventoBytes(
  invitados: readonly EventoInvitadoRow[],
  nombreHoja = "Invitados",
): Uint8Array {
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", data: encoder.encode(buildContentTypesXml()) },
    { name: "_rels/.rels", data: encoder.encode(buildRootRelsXml()) },
    { name: "xl/workbook.xml", data: encoder.encode(buildWorkbookXml(nombreHoja)) },
    { name: "xl/_rels/workbook.xml.rels", data: encoder.encode(buildWorkbookRelsXml()) },
    { name: "xl/styles.xml", data: encoder.encode(buildStylesXml()) },
    { name: "xl/worksheets/sheet1.xml", data: encoder.encode(buildWorksheetXml(invitados)) },
  ];
  return buildZip(entries);
}

export function crearArchivoXlsxEvento(
  invitados: readonly EventoInvitadoRow[],
  nombreArchivo: string,
  nombreHoja = "Invitados",
): File {
  const bytes = generarXlsxEventoBytes(invitados, nombreHoja);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  return new File([buffer], nombreArchivo, { type: XLSX_MIME });
}
