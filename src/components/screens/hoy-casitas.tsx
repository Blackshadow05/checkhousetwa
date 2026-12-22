"use client";

import {
  ArrowLeftRight, ChevronDown, ChevronUp, Clock3, House, KeyRound, LoaderCircle,
  LogIn, LogOut, Star,
} from "lucide-react";
import { useState } from "react";
import { fetchLatestRevisionCasita } from "@/app/actions/revisiones";
import { useRevisiones } from "@/components/screens/revisiones-provider";
import { etiquetaExpansionGrupo, vistaExpansionGrupo } from "@/lib/hoy-casitas-expansion";
import {
  type HoyBoardChip,
  type HoyBoardGroup,
} from "@/lib/revisiones-display";
import styles from "./inicio-screen.module.css";

const GROUP_ICONS: Record<string, typeof House> = {
  check_in: LogIn,
  check_in_hoy: LogIn,
  check_in_manana: KeyRound,
  ocupacion: House,
  pendiente_guardar: Clock3,
  upsell: Star,
  room_move: ArrowLeftRight,
  check_out: LogOut,
};

function tituloGrupo(group: HoyBoardGroup) {
  return group.id === "upsell" ? "Upsells vigentes" : group.label;
}

function ChipsGrupo({
  group,
  titulo,
  rows,
  opening,
  onOpen,
}: {
  group: HoyBoardGroup;
  titulo: string;
  rows: readonly HoyBoardChip[];
  opening: string | null;
  onOpen: (chip: HoyBoardChip) => void;
}) {
  return (
    <div className={styles.chips} id={`hoy-chips-${group.id}`} data-hoy-chips={group.id}>
      {rows.map((chip) => {
        const upsell = chip.tone === "blue" && group.id !== "upsell";
        const backToBack = chip.tone === "olive" && group.id !== "pendiente_guardar";
        const salida =
          chip.tone === "rose" &&
          (group.id === "pendiente_guardar" || group.id === "ocupacion");
        const estado = upsell
          ? `${titulo}, Upsell`
          : backToBack
            ? `${titulo}, Back to Back`
            : salida
              ? `${titulo}, salida de hoy`
              : titulo;
        return (
          <button
            key={chip.row?.id || chip.casita}
            type="button"
            className={styles.chip}
            data-tone={chip.tone}
            data-revision-card={chip.row?.id || undefined}
            disabled={opening !== null}
            aria-busy={opening === chip.casita}
            onClick={() => onOpen(chip)}
            aria-label={`Casita ${chip.casita}, ${estado}. Ver detalle`}
          >
            {opening === chip.casita ? (
              <LoaderCircle size={18} className="auth-spinner" aria-hidden="true" />
            ) : (
              <>
                {chip.casita}
                {upsell && <Star className={styles.chipMarker} size={10} fill="currentColor" aria-hidden="true" />}
                {salida && <LogOut className={styles.chipMarker} size={11} aria-hidden="true" />}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function ExpandCasitas({ id, expanded, onToggle }: {
  id: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const Icon = expanded ? ChevronUp : ChevronDown;
  return (
    <button
      className={styles.expandGroup}
      type="button"
      aria-expanded={expanded}
      aria-controls={`hoy-chips-${id}`}
      data-hoy-expansion={id}
      onClick={onToggle}
    >
      {etiquetaExpansionGrupo(expanded)}
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

function Grupo({
  group,
  heading,
  opening,
  onOpen,
}: {
  group: HoyBoardGroup;
  heading: "h2" | "h3";
  opening: string | null;
  onOpen: (chip: HoyBoardChip) => void;
}) {
  const Title = heading;
  const titulo = tituloGrupo(group);
  const Icon = GROUP_ICONS[group.id] ?? House;
  const [expandido, setExpandido] = useState(false);
  const vista = vistaExpansionGrupo(group, expandido);

  return (
    <div className={heading === "h2" ? styles.group : styles.subGroup} data-hoy-grupo={group.id}>
      <Title className={styles.groupHeading} data-tone={group.tone}>
        <Icon size={19} aria-hidden="true" />
        {titulo}
        <span>{vista.encabezado}</span>
      </Title>
      <div>
        {group.rows.length > 0 && (
          <>
            <ChipsGrupo group={group} titulo={titulo} rows={vista.filasVisibles} opening={opening} onOpen={onOpen} />
            {vista.muestraControl && (
              <ExpandCasitas id={group.id} expanded={expandido} onToggle={() => setExpandido(!expandido)} />
            )}
          </>
        )}
        {group.sections?.map((section) => (
          <Grupo key={section.id} group={section} heading="h3" opening={opening} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

export function HoyCasitas({ groups }: { groups: HoyBoardGroup[] }) {
  const { openRevision, error, online, localAvailable, refreshing, refresh } = useRevisiones();
  const unavailable = !!error && !localAvailable && !groups.length;
  const [opening, setOpening] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openChip = (chip: HoyBoardChip) => {
    if (opening) return;
    if (chip.row) {
      openRevision(chip.row);
      return;
    }
    setOpening(chip.casita);
    setNotice(null);
    if (!navigator.onLine) {
      setNotice(`Casita ${chip.casita}: sin conexión, no tenemos su revisión en este dispositivo.`);
      setOpening(null);
      return;
    }
    void fetchLatestRevisionCasita(chip.casita)
      .then((result) => {
        if (result.error) setNotice(`Casita ${chip.casita}: ${result.error}`);
        else if (!result.row) setNotice(`Casita ${chip.casita} no tiene revisiones registradas.`);
        else openRevision(result.row);
      })
      .catch(() => {
        setNotice(`Casita ${chip.casita}: no pudimos abrir la última revisión.`);
      })
      .finally(() => setOpening(null));
  };

  return (
    <div className={styles.board}>
      {(!online || error) && !unavailable && (
        <p className={styles.savedStatus} role="status">Mostrando datos guardados</p>
      )}
      {groups.length === 0 && (
        <div className={styles.card}>
          {refreshing ? (
            <div className={styles.skeletonGrid} role="status" aria-label="Actualizando">
              {Array.from({ length: 7 }, (_, index) => <span key={index} />)}
            </div>
          ) : (
            <div className={styles.empty}>
              <span className={styles.emptyIcon}><House size={20} aria-hidden="true" /></span>
              <p role="status">
                {unavailable ? online ? "No se pudieron cargar las casitas" : "Sin datos guardados" : "Sin movimientos por ahora"}
              </p>
              {unavailable && online && (
                <button className={styles.textButton} type="button" onClick={() => void refresh({ force: true })}>
                  Reintentar
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {groups.map((group) => (
        <Grupo key={group.id} group={group} heading="h2" opening={opening} onOpen={openChip} />
      ))}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
    </div>
  );
}
