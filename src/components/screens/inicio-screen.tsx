"use client";

import {
  ArrowRight,
  CalendarDays,
  Check,
  CloudOff,
  LoaderCircle,
  LogOut,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fetchLatestRevisionCasita } from "@/app/actions/revisiones";
import { LoginForm, type RetornoGoogle } from "@/components/auth/login-form";
import { CasitaLandscape } from "@/components/screens/casita-landscape";
import { ConsejoDelDia } from "@/components/screens/consejo-del-dia";
import { ExpandCasitas, HoyCasitas } from "@/components/screens/hoy-casitas";
import { MenuDelDia } from "@/components/screens/menu-del-dia";
import { useRevisiones } from "@/components/screens/revisiones-provider";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { casitasSinRevision } from "@/lib/casitas-sin-revision";
import { fechaTexto } from "@/lib/fechas";
import { weekdayName } from "@/lib/menus";
import { useOperacionesMemo } from "@/hooks/use-operaciones-memo";
import { HOY_GRUPO_CHIP_LIMITE, chipsVisiblesGrupo, grupoMuestraExpansion } from "@/lib/hoy-casitas-expansion";
import { casitasEnOcupacion, groupHoyCasitasConMemo } from "@/lib/hoy-casitas-board";
import { casitaNumber, contarCasitasHoy, initials } from "@/lib/revisiones-display";
import { useOnline } from "@/lib/use-online";
import { usePullToRefresh } from "@/lib/use-pull-to-refresh";
import type { MenuDelDia as MenuDelDiaRow } from "@/types/database";
import styles from "./inicio-screen.module.css";

export type InicioAccount = {
  nombre: string;
  rol?: string | null;
  loggingOut: boolean;
  error: string;
  onLogout: () => void;
};

const DAY_OPTIONS = [3, 7];

const ROLE_LABELS: Record<string, string> = {
  user: "Usuario",
  admin: "Administrador",
  SuperAdmin: "Superadministrador",
};

function subscribeClock(callback: () => void) {
  const timer = window.setInterval(callback, 60_000);
  return () => window.clearInterval(timer);
}

function greetingNow() {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "America/Costa_Rica",
    }).format(new Date()),
  );
  if (hour >= 5 && hour < 12) return "Buenos días";
  if (hour >= 12 && hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

function Greeting({ today, nombre }: { today: string; nombre?: string }) {
  const greeting = useSyncExternalStore(subscribeClock, greetingNow, greetingNow);
  const firstName = nombre?.trim().split(/\s+/)[0];
  return (
    <div className={styles.hero}>
      <CasitaLandscape />
      <div className={styles.heroCopy}>
        <h1>{greeting}{firstName && <>, <strong>{firstName}</strong></>}</h1>
        <time dateTime={today}>
          <CalendarDays size={15} aria-hidden="true" />
          {weekdayName(today)}, {fechaTexto(today, false).toLocaleLowerCase("es-CR")}
        </time>
      </div>
    </div>
  );
}

export function InicioAccountButton({ account }: { account: InicioAccount }) {
  const [accountOpen, setAccountOpen] = useState(false);
  const rol = account.rol?.trim();
  return (
    <>
      <button
        type="button"
        className={styles.avatar}
        onClick={() => setAccountOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Abrir cuenta de ${account.nombre}`}
      >
        {initials(account.nombre)}
      </button>
      <BottomSheet open={accountOpen} onClose={() => setAccountOpen(false)} title="Cuenta" swipeToClose>
        <div className={styles.accountProfile}>
          <span className={styles.avatarLarge} aria-hidden="true">
            {initials(account.nombre)}
          </span>
          <div>
            <strong>{account.nombre}</strong>
            <span>{(rol && ROLE_LABELS[rol]) || "Sesión iniciada"}</span>
          </div>
        </div>
        {account.error && (
          <p className={`auth-error ${styles.accountError}`} role="alert">
            {account.error}
          </p>
        )}
        <button
          type="button"
          className={styles.logoutButton}
          disabled={account.loggingOut}
          onClick={account.onLogout}
        >
          {account.loggingOut ? (
            <LoaderCircle size={19} className="auth-spinner" aria-hidden="true" />
          ) : (
            <LogOut size={19} aria-hidden="true" />
          )}
          {account.loggingOut ? "Cerrando sesión" : "Cerrar sesión"}
        </button>
      </BottomSheet>
    </>
  );
}

export function PublicInicioScreen({
  menus, menusError, today, retornoGoogle: retornoInicial, onSuccess,
}: {
  menus: MenuDelDiaRow[];
  menusError: string | null;
  today: string;
  retornoGoogle?: RetornoGoogle;
  onSuccess: (user: { id: number; nombre: string }) => void;
}) {
  const online = useOnline();
  const [loginOpen, setLoginOpen] = useState(Boolean(retornoInicial));
  const [retornoGoogle, setRetornoGoogle] = useState(retornoInicial);
  const signedIn = useRef<{ id: number; nombre: string } | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("auth")) return;
    url.searchParams.delete("auth");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  return (
    <>
      <main className="app-main">
        <div className="app-screen is-home">
          <section className={`${styles.screen} ${styles.publicScreen}`} aria-label="Inicio">
            <Greeting today={today} />
            <ConsejoDelDia initialDay={today} online={online} />
            <MenuDelDia initialMenus={menus} initialError={menusError} today={today} online={online} />
          </section>
        </div>
      </main>
      <div className={styles.actionBar}>
        {!online && (
          <p className={styles.actionNote} role="status">
            <WifiOff size={15} aria-hidden="true" /> Necesitas conexión para iniciar sesión.
          </p>
        )}
        <button type="button" className={styles.loginButton} disabled={!online} onClick={() => setLoginOpen(true)} aria-haspopup="dialog">
          Iniciar sesión <ArrowRight size={20} aria-hidden="true" />
        </button>
      </div>
      <BottomSheet
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onExited={() => {
          setRetornoGoogle(undefined);
          if (signedIn.current) onSuccess(signedIn.current);
        }}
        title="Iniciar sesión"
      >
        {loginOpen && (
          <LoginForm
            online={online}
            variant="sheet"
            retornoGoogle={retornoGoogle}
            onSuccess={(user) => {
              signedIn.current = user;
              setLoginOpen(false);
            }}
          />
        )}
      </BottomSheet>
    </>
  );
}

export function InicioScreen({
  nombre,
  menus = [],
  menusError = null,
}: {
  nombre: string;
  menus?: MenuDelDiaRow[];
  menusError?: string | null;
}) {
  const {
    today,
    online,
    revisiones,
    upsells,
    revisionActivity,
    error,
    localAvailable,
    activityError,
    refreshing,
    refresh,
    openRevision,
  } = useRevisiones();
  const [showAll, setShowAll] = useState(false);
  const [board, setBoard] = useState<"hoy" | "pendientes">("hoy");
  const [days, setDays] = useState(7);
  const [opening, setOpening] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const openingRef = useRef<number | null>(null);
  const screenRef = useRef<HTMLElement>(null);
  const pullRef = useRef<HTMLDivElement>(null);
  const memo = useOperacionesMemo(true);
  const memoRows = memo.confirmado && memo.rows ? memo.rows : null;
  const groups = useMemo(
    () => groupHoyCasitasConMemo(revisiones, today, upsells, memoRows),
    [revisiones, today, upsells, memoRows],
  );
  const totalHoy = contarCasitasHoy(groups);
  const ocupadas = useMemo(
    () => casitasEnOcupacion(groups, revisiones),
    [groups, revisiones],
  );
  const pendientes = useMemo(
    () => casitasSinRevision(revisionActivity, today, days, ocupadas),
    [revisionActivity, today, days, ocupadas],
  );

  usePullToRefresh(
    screenRef,
    pullRef,
    useCallback(() => refresh({ force: true }), [refresh]),
    refreshing,
  );

  const openLatestRevision = async (casita: number) => {
    if (openingRef.current !== null) return;
    openingRef.current = casita;
    setOpening(casita);
    setNotice(null);
    const number = String(casita);
    const local = [...revisiones, ...upsells]
      .filter((row) => !row.pendiente && casitaNumber(row.casita) === number)
      .sort((left, right) => right.created_at.localeCompare(left.created_at))[0];
    const latestActivity = (revisionActivity ?? [])
      .filter((row) => casitaNumber(row.casita) === number)
      .sort((left, right) => (right.created_at ?? "").localeCompare(left.created_at ?? ""))[0];
    const localConfirmedLatest = Boolean(local && latestActivity && local.id === latestActivity.id);
    if (localConfirmedLatest && local) {
      openRevision(local);
      openingRef.current = null;
      setOpening(null);
      return;
    }
    if (!navigator.onLine) {
      if (local) {
        openRevision(local);
      } else {
        setNotice(
          `Casita ${casita}: sin conexión, no tenemos su revisión en este dispositivo.`,
        );
      }
      openingRef.current = null;
      setOpening(null);
      return;
    }
    try {
      const result = await fetchLatestRevisionCasita(number);
      if (result.error) {
        setNotice(`Casita ${casita}: ${result.error}`);
        return;
      }
      if (!result.row) {
        setNotice(`Casita ${casita} no tiene revisiones registradas.`);
        return;
      }
      openRevision(result.row);
    } catch {
      setNotice(`Casita ${casita}: no pudimos abrir la última revisión.`);
    } finally {
      openingRef.current = null;
      setOpening(null);
    }
  };

  const pendingItems = (numbers: readonly string[]) =>
    numbers.map((number) => (
      <li key={number}>
        <button
          className={styles.pendingItem}
          type="button"
          disabled={opening !== null}
          aria-busy={opening === Number(number)}
          aria-label={`Ver última revisión de Casita ${number}`}
          onClick={() => void openLatestRevision(Number(number))}
        >
          {opening === Number(number) ? (
            <LoaderCircle size={18} className="auth-spinner" aria-hidden="true" />
          ) : (
            number
          )}
        </button>
      </li>
    ));

  return (
    <section ref={screenRef} className={styles.screen} aria-label="Inicio">
      <div ref={pullRef} className={styles.pull} data-state="idle" aria-hidden="true">
        <span>
          <RefreshCw size={18} strokeWidth={2.2} />
        </span>
      </div>
      <header className={styles.welcome}>
        <Greeting today={today} nombre={nombre} />
        <ConsejoDelDia initialDay={today} online={online} />
      </header>
      <MenuDelDia initialMenus={menus} initialError={menusError} today={today} online={online} />
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="Casitas"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const selectToday = event.key === "Home" || (event.key !== "End" && board === "pendientes");
          setBoard(selectToday ? "hoy" : "pendientes");
          event.currentTarget.querySelectorAll("button")[selectToday ? 0 : 1].focus();
        }}
      >
        <button
          id="hoy-tab"
          type="button"
          role="tab"
          aria-controls="hoy-casitas"
          aria-selected={board === "hoy"}
          tabIndex={board === "hoy" ? 0 : -1}
          onClick={() => setBoard("hoy")}
        >
          Casitas de hoy
          {(totalHoy > 0 || localAvailable || (!error && !refreshing)) && <span>{totalHoy}</span>}
        </button>
        <button
          id="pending-tab"
          type="button"
          role="tab"
          aria-controls="pending-casitas"
          aria-selected={board === "pendientes"}
          tabIndex={board === "pendientes" ? 0 : -1}
          onClick={() => setBoard("pendientes")}
        >
          Sin revisión {pendientes && <span>{pendientes.length}</span>}
        </button>
      </div>
      <div id="hoy-casitas" role="tabpanel" aria-labelledby="hoy-tab" hidden={board !== "hoy"}>
        <HoyCasitas groups={groups} />
      </div>
      <section id="pending-casitas" role="tabpanel" hidden={board !== "pendientes"} aria-labelledby="pending-tab">
        <div className={`${styles.card} ${styles.pendingCard}`}>
          <div className={styles.sectionHeading}>
            <h2>Más de {days} días</h2>
            <div className={styles.segmented} role="group" aria-label="Días sin revisión">
              {DAY_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={days === option}
                  onClick={() => { setDays(option); setShowAll(false); setNotice(null); }}
                >
                  {option} días
                </button>
              ))}
            </div>
          </div>
          {pendientes === null ? (
            refreshing ? (
              <div className={styles.skeletonGrid} role="status" aria-label="Actualizando">
                {Array.from({ length: HOY_GRUPO_CHIP_LIMITE }, (_, index) => <span key={index} />)}
              </div>
            ) : (
              <div className={styles.empty} role="status">
                <span className={styles.emptyIcon}>
                  <CloudOff size={20} aria-hidden="true" />
                </span>
                <p>{online ? "No disponible por ahora" : "Sin datos guardados"}</p>
                {online && (
                  <button className={styles.textButton} type="button" onClick={() => void refresh()}>
                    Reintentar
                  </button>
                )}
              </div>
            )
          ) : (
            <>
              {(!online || activityError) && (
                <p className={styles.savedStatus} role="status">Mostrando datos guardados</p>
              )}
              {pendientes.length === 0 ? (
                <div className={styles.empty}>
                  <span className={`${styles.emptyIcon} ${styles.emptyOk}`}>
                    <Check size={20} aria-hidden="true" />
                  </span>
                  <p>Todas las casitas están al día</p>
                </div>
              ) : (
                <>
                  <p className={styles.hint}>Toca una casita para abrir su última revisión.</p>
                  <ul id="hoy-chips-pendientes" className={styles.pendingGrid} aria-label="Casitas sin revisión reciente">
                    {pendingItems(chipsVisiblesGrupo(pendientes, showAll))}
                  </ul>
                  {notice && <p className={styles.notice} role="status">{notice}</p>}
                </>
              )}
              {grupoMuestraExpansion(pendientes.length) && (
                <ExpandCasitas id="pendientes" expanded={showAll} onToggle={() => setShowAll(!showAll)} />
              )}
            </>
          )}
        </div>
      </section>
    </section>
  );
}
