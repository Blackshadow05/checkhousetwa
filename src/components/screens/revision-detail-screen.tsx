"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  CircleAlert,
  Clock3,
  Copy,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import { EvidenceGallery } from "@/components/screens/evidence-gallery";
import { RevisionEditSheet } from "@/components/screens/revision-edit-sheet";
import { RevisionEvidenceEditSheet } from "@/components/screens/revision-evidence-edit-sheet";
import { RevisionNoteSheet } from "@/components/screens/revision-note-sheet";
import { RevisionRecognitionDetail } from "@/components/screens/revision-recognition-detail";
import { StatusBadge } from "@/components/ui/status-badge";
import { useRevisiones } from "@/components/screens/revisiones-provider";
import { fetchRevisionEdits, fetchRevisionNotes } from "@/app/actions/revisiones";
import {
  casitaNumber,
  dayLabel,
  ELECTRONIC_FIELDS,
  EQUIPMENT_FIELDS,
  initials,
  normalizeText,
  puertasVentanasOk,
  revisionEvidence,
  shortTime,
} from "@/lib/revisiones-display";
import {
  displayAuditValue,
  puedeEditarRevision,
  REVISION_EDIT_LABELS,
  type RevisionEditField,
  type RevisionEditHistoryItem,
} from "@/lib/revision-edit";
import { puedeEditarEvidencias } from "@/lib/revision-evidence-edit";
import {
  mergeNotaRevision,
  type RevisionNoteItem,
} from "@/lib/revision-notes";
import type { InicioRevisionRow, UsuarioShell } from "@/types/database";
import { evidencePhotoLimit } from "@/lib/revision-form";
import { useOnline } from "@/lib/use-online";
import { useInventarioCasitas } from "@/hooks/use-inventario-casitas";
import { faltantesRevision, resumenFaltantes, resumenNoLleva } from "@/lib/revision-faltantes";
import { dedupeRequest } from "@/lib/dedupe-request";
import { fechaHoraRegistro } from "@/lib/fechas";

type ValueKind = "empty" | "yes" | "no" | "count" | "status" | "text";

function describeValue(value: string | null | undefined): { kind: ValueKind; text: string } {
  const raw = (value ?? "").trim();
  if (!raw || raw === "—") return { kind: "empty", text: "Sin registro" };
  const normalized = normalizeText(raw);
  if (normalized === "si") return { kind: "yes", text: "Sí" };
  if (normalized === "no") return { kind: "no", text: "No" };
  if (/^\d+$/.test(raw)) return { kind: "count", text: String(Number(raw)) };
  if (
    /^(check inn?|check out|back to back|room move)$/.test(normalized) ||
    normalized.includes("upsell")
  ) {
    return { kind: "status", text: raw };
  }
  return { kind: "text", text: raw };
}

function DetailValue({ value }: { value: string | null | undefined }) {
  const { kind, text } = describeValue(value);
  if (kind === "status") return <StatusBadge value={text} />;
  // Solo el "No" se resalta; "Sí" es lo normal y va con estilo neutro.
  if (kind === "no") {
    return (
      <span className="detail-pill is-no">
        <X size={13} strokeWidth={2.6} aria-hidden="true" />
        {text}
      </span>
    );
  }
  return <span className={`detail-value is-${kind}`}>{text}</span>;
}

function DoorsValue({ value }: { value: string | null }) {
  const text = value?.trim();
  if (!text) return <span className="detail-value is-empty">Sin registro</span>;
  if (puertasVentanasOk(text)) return <span className="detail-value is-text">{text}</span>;
  return (
    <span className="detail-pill is-no">
      <CircleAlert size={13} strokeWidth={2.6} aria-hidden="true" />
      {text}
    </span>
  );
}

function DetailRow({
  label,
  field,
  valueText,
  onEdit,
  children,
}: {
  label: string;
  field: RevisionEditField;
  valueText: string;
  onEdit: ((field: RevisionEditField) => void) | null;
  children: ReactNode;
}) {
  const content = (
    <>
      <span className="detail-row-label">{label}</span>
      <span className="detail-row-value">
        {children}
        {onEdit && <Pencil size={15} className="detail-edit-icon" aria-hidden="true" />}
      </span>
    </>
  );
  if (!onEdit) return <div className="detail-row">{content}</div>;
  return (
    <button
      type="button"
      className="detail-row"
      aria-label={`${label}: ${valueText}. Editar`}
      onClick={() => onEdit(field)}
    >
      {content}
    </button>
  );
}

function DetailTile({
  label,
  field,
  value,
  onEdit,
}: {
  label: string;
  field: RevisionEditField;
  value: string | null | undefined;
  onEdit: ((field: RevisionEditField) => void) | null;
}) {
  const content = (
    <>
      <span className="detail-tile-top">
        <span className="detail-tile-label">{label}</span>
        {onEdit && <Pencil size={14} className="detail-edit-icon" aria-hidden="true" />}
      </span>
      <DetailValue value={value} />
    </>
  );
  if (!onEdit) return <div className="detail-tile">{content}</div>;
  return (
    <button
      type="button"
      className="detail-tile"
      aria-label={`${label}: ${describeValue(value).text}. Editar`}
      onClick={() => onEdit(field)}
    >
      {content}
    </button>
  );
}

function DetailPerson({ row, editing }: { row: InicioRevisionRow; editing: boolean }) {
  return (
    <>
      <span className="detail-avatar" aria-hidden="true">
        {initials(row.quien_revisa)}
      </span>
      <span className="detail-person-copy">
        <span>Revisó</span>
        <strong>{row.quien_revisa}</strong>
        {row.marcada_por && row.marcada_por !== row.quien_revisa && (
          <span>Marcó primero: {row.marcada_por}{row.marcada_at ? ` · ${shortTime(row.marcada_at)}` : ""}</span>
        )}
      </span>
      {editing && <Pencil size={15} className="detail-edit-icon" aria-hidden="true" />}
    </>
  );
}

function copyText(row: InicioRevisionRow) {
  const lines = [
    `Casita ${row.casita}`,
    `Revisó: ${row.quien_revisa}`,
    `Caja fuerte: ${row.caja_fuerte}`,
    `Fecha: ${fechaHoraRegistro(row.created_at)}`,
  ];
  if (row.puertas_ventanas) lines.push(`Puertas y ventanas: ${row.puertas_ventanas}`);
  if (row.room_move) lines.push(`Movimiento: ${row.room_move}`);
  if (row.notas) lines.push(`Notas: ${row.notas}`);
  if (row.nota_extra?.trim()) lines.push(`Nota extra: ${row.nota_extra.trim()}`);
  return lines.join("\n");
}

function EditButton({
  field,
  onEdit,
}: {
  field: RevisionEditField;
  onEdit: ((field: RevisionEditField) => void) | null;
}) {
  if (!onEdit) return null;
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={`Editar ${REVISION_EDIT_LABELS[field].toLowerCase()}`}
      onClick={() => onEdit(field)}
    >
      <Pencil size={17} aria-hidden="true" />
    </button>
  );
}

function DetailActions({
  editing,
  onToggleEdit,
  onCopy,
}: {
  editing: boolean;
  onToggleEdit: (() => void) | null;
  onCopy: () => void;
}) {
  return (
    <div className="detail-actions">
      {!editing && (
        <button
          type="button"
          className="icon-button"
          aria-label="Copiar detalle"
          onClick={onCopy}
        >
          <Copy size={17} />
        </button>
      )}
      {onToggleEdit && (
        <button
          type="button"
          className={`detail-edit-toggle${editing ? " is-active" : ""}`}
          aria-pressed={editing}
          onClick={onToggleEdit}
        >
          {editing ? <Check size={17} aria-hidden="true" /> : <Pencil size={16} aria-hidden="true" />}
          {editing ? "Listo" : "Editar"}
        </button>
      )}
    </div>
  );
}

export function RevisionDetailScreen({ usuario }: { usuario: UsuarioShell }) {
  const { selectedRevision, closeRevision, today } = useRevisiones();
  const online = useOnline();
  const inventario = useInventarioCasitas(true);
  const backRef = useRef<HTMLButtonElement>(null);
  const [sharedEntry] = useState(
    () => document.documentElement.dataset.detailTransition === "open",
  );
  const loadingMoreRef = useRef(false);
  const currentRevisionId = selectedRevision?.id ?? "";
  const selectedImages = selectedRevision ? revisionEvidence(selectedRevision) : [];
  const selectedPhotoLimit = selectedRevision
    ? evidencePhotoLimit(
        selectedRevision.caja_fuerte === "—" ? "" : selectedRevision.caja_fuerte,
        selectedRevision.casita,
      )
    : 0;
  const canEditFields = selectedRevision
    ? puedeEditarRevision(usuario, selectedRevision.quien_revisa)
    : false;
  const canEditEvidence = selectedRevision
    ? puedeEditarEvidencias(usuario, selectedRevision.quien_revisa) &&
      (selectedPhotoLimit > 0 || selectedImages.length > 0)
    : false;
  const editable = canEditFields || canEditEvidence;
  const [trackedRevisionId, setTrackedRevisionId] = useState(currentRevisionId);
  const [copyMessage, setCopyMessage] = useState("");
  const [editingField, setEditingField] = useState<RevisionEditField | null>(null);
  const [editingEvidence, setEditingEvidence] = useState(false);
  const [editing, setEditing] = useState(false);
  const [historyState, setHistoryState] = useState<{
    revisionId: string;
    rows: RevisionEditHistoryItem[];
    error: string | null;
    loadedRevision: string | null;
    loadedTick: number;
  }>({
    revisionId: currentRevisionId,
    rows: [],
    error: null,
    loadedRevision: null,
    loadedTick: -1,
  });
  const [historyTick, setHistoryTick] = useState(0);
  const [notesState, setNotesState] = useState<{
    revisionId: string;
    rows: RevisionNoteItem[];
    error: string | null;
    hasMore: boolean;
    loadedCount: number;
    loadedRevision: string | null;
    loadedTick: number;
    loadingMore: boolean;
  }>({
    revisionId: currentRevisionId,
    rows: [],
    error: null,
    hasMore: false,
    loadedCount: 0,
    loadedRevision: null,
    loadedTick: -1,
    loadingMore: false,
  });
  const [notesTick, setNotesTick] = useState(0);
  const [noteMessage, setNoteMessage] = useState<{
    revisionId: string;
    text: string;
  } | null>(null);
  const [noteSheetOpen, setNoteSheetOpen] = useState(false);

  if (trackedRevisionId !== currentRevisionId) {
    setTrackedRevisionId(currentRevisionId);
    setHistoryState({
      revisionId: currentRevisionId,
      rows: [],
      error: null,
      loadedRevision: null,
      loadedTick: -1,
    });
    setHistoryTick(0);
    setNotesState({
      revisionId: currentRevisionId,
      rows: [],
      error: null,
      hasMore: false,
      loadedCount: 0,
      loadedRevision: null,
      loadedTick: -1,
      loadingMore: false,
    });
    setNotesTick(0);
    setNoteMessage(null);
    setNoteSheetOpen(false);
    setEditing(false);
    setEditingField(null);
    setEditingEvidence(false);
  }

  if (editing && !editable) {
    setEditing(false);
    setEditingField(null);
    setEditingEvidence(false);
  }
  if (editingField !== null && !canEditFields) {
    setEditingField(null);
  }
  if (editingEvidence && !canEditEvidence) {
    setEditingEvidence(false);
  }

  const history = historyState.rows;
  const historyError = historyState.error;
  const historyLoading =
    online &&
    Boolean(currentRevisionId) &&
    (historyState.loadedRevision !== currentRevisionId ||
      historyState.loadedTick !== historyTick);

  const notes = notesState.rows;
  const notesError = notesState.error;
  const notesLoading =
    online &&
    Boolean(currentRevisionId) &&
    (notesState.loadedRevision !== notesState.revisionId ||
      notesState.loadedTick !== notesTick);

  useEffect(() => {
    backRef.current?.focus();
  }, [selectedRevision?.id]);

  useEffect(() => {
    if (!copyMessage) return;
    const timer = window.setTimeout(() => setCopyMessage(""), 2400);
    return () => window.clearTimeout(timer);
  }, [copyMessage]);

  useEffect(() => {
    if (!noteMessage) return;
    const timer = window.setTimeout(() => setNoteMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [noteMessage]);

  useEffect(() => {
    const id = selectedRevision?.id;
    if (!id || !online) return;
    let live = true;
    void dedupeRequest(`notes:${id}:${notesTick}`, () => fetchRevisionNotes(id))
      .then((result) => {
        if (!live) return;
        setNotesState((current) => {
          if (current.revisionId !== id) return current;
          if (result.error) {
            return {
              ...current,
              error: result.error,
              loadedRevision: id,
              loadedTick: notesTick,
              rows: result.rows.length
                ? mergeNotaRevision(current.rows, result.rows)
                : current.rows,
            };
          }
          return {
            ...current,
            error: null,
            loadedRevision: id,
            loadedTick: notesTick,
            rows: mergeNotaRevision(current.rows, result.rows),
            hasMore: result.hasMore,
            loadedCount: result.rows.length,
          };
        });
      })
      .catch(() => {
        if (!live) return;
        setNotesState((current) =>
          current.revisionId === id
            ? {
                ...current,
                error: "No pudimos conectar para cargar las notas.",
                loadedRevision: id,
                loadedTick: notesTick,
              }
            : current,
        );
      });
    return () => {
      live = false;
    };
  }, [notesTick, online, selectedRevision?.id]);

  useEffect(() => {
    const id = selectedRevision?.id;
    if (!id || !online) return;
    let live = true;
    void dedupeRequest(`edits:${id}:${historyTick}`, () => fetchRevisionEdits(id))
      .then((result) => {
        if (!live) return;
        setHistoryState((current) => {
          if (current.revisionId !== id) return current;
          if (result.error) {
            return {
              ...current,
              error: result.error,
              loadedRevision: id,
              loadedTick: historyTick,
              rows: result.rows.length ? result.rows : current.rows,
            };
          }
          return {
            ...current,
            error: null,
            loadedRevision: id,
            loadedTick: historyTick,
            rows: result.rows,
          };
        });
      })
      .catch(() => {
        if (!live) return;
        setHistoryState((current) =>
          current.revisionId === id
            ? {
                ...current,
                error: "No pudimos conectar para cargar el historial.",
                loadedRevision: id,
                loadedTick: historyTick,
              }
            : current,
        );
      });
    return () => {
      live = false;
    };
  }, [historyTick, online, selectedRevision?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.defaultPrevented || document.querySelector(".pswp--open")) {
        return;
      }
      if (document.querySelector(".bottom-sheet[open]")) return;
      if (editingEvidence) {
        setEditingEvidence(false);
        return;
      }
      if (editing) {
        setEditing(false);
        return;
      }
      closeRevision();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeRevision, editing, editingEvidence]);

  if (!selectedRevision) return null;

  const row = selectedRevision;
  const images = selectedImages;
  const copyRevision = async () => {
    try {
      await navigator.clipboard.writeText(copyText(row));
      setCopyMessage("Detalle copiado");
    } catch {
      setCopyMessage("No se pudo copiar. Inténtalo de nuevo.");
    }
  };

  // Mientras llega el inventario (con conexión y sin copia guardada) no se adivina el resumen.
  const inventarioPendiente =
    inventario.rows === null && online && (inventario.status === "idle" || inventario.status === "loading");
  const casitaInventario =
    inventario.rows?.find((item) => item.casita === Number(casitaNumber(row.casita))) ?? null;
  const faltantes = inventarioPendiente ? null : faltantesRevision(row, casitaInventario);
  const noLleva = faltantes && resumenNoLleva(faltantes.noLleva);

  const activeEditing = editing && editable;
  const activeFieldEditing = activeEditing && canEditFields;
  const onEdit = activeFieldEditing ? setEditingField : null;
  const canEditPhotos = activeEditing && canEditEvidence;
  const actions = (
    <DetailActions
      editing={activeEditing}
      onToggleEdit={editable ? () => setEditing((value) => !value) : null}
      onCopy={() => void copyRevision()}
    />
  );
  const title = (
    <div className="detail-title">
      <h1 id="detail-title">Casita {row.casita}</h1>
      <EditButton field="casita" onEdit={onEdit} />
    </div>
  );

  const handleNoteCreated = (note: RevisionNoteItem) => {
    setNotesState((current) =>
      current.revisionId === note.revisionId
        ? {
            ...current,
            rows: mergeNotaRevision(current.rows, note),
            error: null,
          }
        : current,
    );
    setNoteMessage({ revisionId: note.revisionId, text: "Nota guardada." });
  };

  const loadMoreNotes = async () => {
    const id = notesState.revisionId;
    if (
      !id ||
      !online ||
      loadingMoreRef.current ||
      !notesState.hasMore
    ) {
      return;
    }
    loadingMoreRef.current = true;
    const offset = notesState.loadedCount;
    setNotesState((current) =>
      current.revisionId === id
        ? { ...current, loadingMore: true, error: null }
        : current,
    );
    try {
      const result = await fetchRevisionNotes(id, offset);
      setNotesState((current) => {
        if (current.revisionId !== id) return current;
        if (result.error) {
          return { ...current, loadingMore: false, error: result.error };
        }
        return {
          ...current,
          rows: mergeNotaRevision(current.rows, result.rows),
          hasMore: result.hasMore,
          loadedCount: current.loadedCount + result.rows.length,
          loadingMore: false,
        };
      });
    } catch {
      setNotesState((current) =>
        current.revisionId === id
          ? {
              ...current,
              loadingMore: false,
              error: "No pudimos conectar para cargar las notas.",
            }
          : current,
      );
    } finally {
      loadingMoreRef.current = false;
    }
  };

  return (
    <section
      className={`detail-screen${activeFieldEditing ? " is-editing" : ""}`}
      data-shared-entry={sharedEntry || undefined}
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-title"
    >
      <div className="detail-scroll">
        <header className={images.length ? "detail-media" : "detail-toolbar"}>
          <button
            ref={backRef}
            type="button"
            className="detail-back"
            aria-label="Volver"
            onClick={closeRevision}
          >
            <ChevronLeft size={24} />
          </button>
          {images.length > 0 ? (
            <EvidenceGallery paths={images} casita={row.casita} />
          ) : (
            <>
              {title}
              {actions}
            </>
          )}
        </header>

        <div className="detail-body">
          {images.length > 0 && (
            <div className="detail-title-row">
              {title}
              {actions}
            </div>
          )}

          {activeEditing ? (
            <p className="detail-edit-hint" role="status">
              {activeFieldEditing && canEditPhotos
                ? "Toca el dato que quieras cambiar. También puedes añadir o quitar fotos de evidencia."
                : activeFieldEditing
                  ? "Toca el dato que quieras cambiar."
                  : "Puedes añadir o quitar fotos de evidencia en esta revisión."}
            </p>
          ) : null}
          {canEditPhotos ? (
            <button
              type="button"
              className="secondary-button detail-evidence-edit"
              onClick={() => setEditingEvidence(true)}
            >
              <Camera size={16} aria-hidden="true" />
              {images.length ? "Añadir o quitar fotos" : "Añadir fotos de evidencia"}
            </button>
          ) : null}

          {faltantes ? (
            <div
              className={`detail-faltantes${faltantes.faltan.length ? " is-missing" : ""}`}
              role="status"
            >
              <span className="detail-faltantes-badge" aria-hidden="true">
                {faltantes.faltan.length ? (
                  <CircleAlert size={18} strokeWidth={2.2} />
                ) : (
                  <Check size={18} strokeWidth={2.4} />
                )}
              </span>
              <div>
                <p>{resumenFaltantes(faltantes.faltan)}</p>
                {noLleva && <p className="detail-faltantes-nota">{noLleva}</p>}
              </div>
            </div>
          ) : null}

          <div className="detail-summary">
            {onEdit ? (
              <button
                type="button"
                className="detail-person"
                aria-label={`Revisó ${row.quien_revisa}. Editar`}
                onClick={() => setEditingField("quien_revisa")}
              >
                <DetailPerson row={row} editing />
              </button>
            ) : (
              <div className="detail-person">
                <DetailPerson row={row} editing={false} />
              </div>
            )}
            <dl className="detail-meta">
              <div>
                <dt>
                  <CalendarDays size={14} aria-hidden="true" />
                  Fecha
                </dt>
                <dd>{dayLabel(row.created_at.slice(0, 10), today)}</dd>
              </div>
              <div>
                <dt>
                  <Clock3 size={14} aria-hidden="true" />
                  Hora
                </dt>
                <dd>{shortTime(row.created_at)}</dd>
              </div>
            </dl>
          </div>

          <section className="detail-card" aria-label="Seguridad">
            <div className="detail-card-heading">
              <h2>Seguridad</h2>
            </div>
            <div className="detail-rows">
              <DetailRow
                label="Caja fuerte"
                field="caja_fuerte"
                valueText={describeValue(row.caja_fuerte).text}
                onEdit={onEdit}
              >
                {row.caja_fuerte?.trim() ? (
                  <StatusBadge value={row.caja_fuerte} />
                ) : (
                  <span className="detail-value is-empty">Sin registro</span>
                )}
              </DetailRow>
              <DetailRow
                label="Movimiento"
                field="room_move"
                valueText={describeValue(row.room_move).text}
                onEdit={onEdit}
              >
                <DetailValue value={row.room_move} />
              </DetailRow>
              <DetailRow
                label="Puertas y ventanas"
                field="puertas_ventanas"
                valueText={describeValue(row.puertas_ventanas).text}
                onEdit={onEdit}
              >
                <DoorsValue value={row.puertas_ventanas} />
              </DetailRow>
            </div>
          </section>

          <section className="detail-card" aria-label="Electrónicos">
            <div className="detail-card-heading">
              <h2>Electrónicos</h2>
            </div>
            <div className="detail-tiles">
              {ELECTRONIC_FIELDS.map((field) => (
                <DetailTile
                  key={field.key}
                  label={field.label}
                  field={field.key}
                  value={row[field.key]}
                  onEdit={onEdit}
                />
              ))}
            </div>
          </section>

          <section className="detail-card" aria-label="Equipamiento">
            <div className="detail-card-heading">
              <h2>Equipamiento</h2>
            </div>
            <div className="detail-tiles">
              {EQUIPMENT_FIELDS.map((field) => (
                <DetailTile
                  key={field.key}
                  label={field.label}
                  field={field.key}
                  value={row[field.key]}
                  onEdit={onEdit}
                />
              ))}
            </div>
          </section>

          <section className="detail-card" aria-label="Notas">
            <div className="detail-card-heading">
              <h2>Notas de revisión</h2>
              <EditButton field="notas" onEdit={onEdit} />
            </div>
            <p className={`detail-notes${row.notas ? "" : " is-empty"}`}>
              {row.notas || "Sin notas"}
            </p>
            {row.nota_extra?.trim() ? (
              <div className="detail-extra-note">
                <h3 className="detail-extra-note-title">Nota extra</h3>
                <p className="detail-notes">{row.nota_extra.trim()}</p>
              </div>
            ) : null}
          </section>

          <section className="detail-card" aria-label="Historial de ediciones">
            <div className="detail-card-heading">
              <h2>Historial de ediciones</h2>
              {history.length > 0 && <span className="detail-card-count">{history.length}</span>}
            </div>
            {history.length === 0 ? (
              historyError ? null : !online ? (
                <p className="detail-history-status" role="status">
                  Sin conexión. El historial se cargará al reconectar.
                </p>
              ) : historyLoading ? (
                <p className="detail-history-status" role="status">Cargando historial…</p>
              ) : (
                <p className="detail-history-status">Aún no hay ediciones en esta revisión.</p>
              )
            ) : (
              <ol className="detail-history">
                {history.map((item) => (
                  <li key={item.id} className="detail-history-item">
                    <p className="detail-history-meta">
                      <strong>{item.actor}</strong>
                      <span>
                        {dayLabel(item.createdAt.slice(0, 10), today)} · {shortTime(item.createdAt)}
                      </span>
                    </p>
                    <p className="detail-history-field">{item.label}</p>
                    <p className="detail-history-change">
                      <span className="is-before">
                        <span className="sr-only">Antes: </span>
                        {displayAuditValue(item.previous)}
                      </span>
                      <ArrowRight size={14} className="detail-history-arrow" aria-hidden="true" />
                      <span className="is-after">
                        <span className="sr-only">Ahora: </span>
                        {displayAuditValue(item.next)}
                      </span>
                    </p>
                  </li>
                ))}
              </ol>
            )}
            {historyError ? (
              <p className="detail-history-status" role="status">{historyError}</p>
            ) : null}
            {historyError && online ? (
              <button
                type="button"
                className="secondary-button detail-note-retry"
                disabled={historyLoading}
                onClick={() => setHistoryTick((tick) => tick + 1)}
              >
                Reintentar
              </button>
            ) : null}
          </section>

          <section className="detail-card" aria-label="Notas adicionales">
            <div className="detail-card-heading">
              <h2>Notas adicionales</h2>
              {notes.length > 0 && <span className="detail-card-count">{notes.length}</span>}
            </div>
            {notes.length === 0 ? (
              notesError ? null : !online ? (
                <p className="detail-history-status" role="status">
                  Sin conexión. Las notas se cargarán al reconectar.
                </p>
              ) : notesLoading ? (
                <p className="detail-history-status" role="status">Cargando notas…</p>
              ) : (
                <p className="detail-history-status">
                  Aún no hay notas adicionales. Usa «Agregar nota» para registrar la primera.
                </p>
              )
            ) : (
              <ol className="detail-notes-list">
                {notes.map((note) => (
                  <li key={note.id} className="detail-note-item">
                    <p className="detail-note-meta">
                      <span className="detail-avatar is-small" aria-hidden="true">
                        {note.usuario ? initials(note.usuario) : "?"}
                      </span>
                      <strong>{note.usuario || "Sin usuario"}</strong>
                      <span>
                        {note.createdAt
                          ? `${dayLabel(note.createdAt.slice(0, 10), today)} · ${shortTime(note.createdAt)}`
                          : "Sin fecha"}
                      </span>
                    </p>
                    <p className="detail-note-text">{note.nota}</p>
                    {note.imagen ? (
                      <div className="detail-note-media">
                        <EvidenceGallery
                          paths={[note.imagen]}
                          casita={row.casita}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            {notesState.hasMore ? (
              <button
                type="button"
                className="secondary-button detail-note-more"
                disabled={notesLoading || notesState.loadingMore || !online}
                onClick={() => void loadMoreNotes()}
              >
                {notesState.loadingMore ? "Cargando más…" : "Cargar más notas"}
              </button>
            ) : null}
            {notesError ? (
              <p className="detail-history-status" role="status">{notesError}</p>
            ) : null}
            {notesError && online ? (
              <button
                type="button"
                className="secondary-button detail-note-retry"
                onClick={() => setNotesTick((tick) => tick + 1)}
              >
                Reintentar
              </button>
            ) : null}
            <button
              type="button"
              className="detail-note-add"
              onClick={() => {
                setNoteMessage(null);
                setNoteSheetOpen(true);
              }}
            >
              <Plus size={18} aria-hidden="true" />
              Agregar nota
            </button>
            {noteMessage && noteMessage.revisionId === notesState.revisionId ? (
              <p className="detail-note-feedback" role="status">
                <Check size={14} strokeWidth={2.6} aria-hidden="true" />
                {noteMessage.text}
              </p>
            ) : null}
          </section>
          <RevisionRecognitionDetail items={row.reconocimiento} revisor={row.quien_revisa} />
        </div>
      </div>
      <p className="sr-only" role="status">
        {copyMessage}
      </p>
      {copyMessage ? (
        <p className="copy-feedback" aria-hidden="true">
          {copyMessage}
        </p>
      ) : null}
      <RevisionEditSheet
        open={editingField !== null}
        revisionId={row.id}
        field={editingField}
        onClose={() => setEditingField(null)}
        onSaved={(result) => {
          setHistoryTick((tick) => tick + 1);
          if (result?.openEvidence) setEditingEvidence(true);
        }}
      />
      <RevisionEvidenceEditSheet
        open={editingEvidence}
        revisionId={row.id}
        onClose={() => setEditingEvidence(false)}
        onSaved={() => setHistoryTick((tick) => tick + 1)}
      />
      <RevisionNoteSheet
        open={noteSheetOpen}
        revisionId={row.id}
        onClose={() => setNoteSheetOpen(false)}
        onCreated={handleNoteCreated}
      />
    </section>
  );
}
