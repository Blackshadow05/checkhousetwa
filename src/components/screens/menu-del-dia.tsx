"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronRight, Utensils } from "lucide-react";
import { fetchInicioMenus } from "@/app/actions/menus";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import { menuChipLabel, menuDateHeading } from "@/lib/menus";
import type { MenuDelDia } from "@/types/database";
import styles from "./inicio-screen.module.css";

type Snapshot = { id: "menus"; rows: MenuDelDia[]; savedAt: string };

function MenuDishes({ comidas }: { comidas: string[] }) {
  if (comidas.length === 0) {
    return <h3 className={styles.menuDate}>Sin platos</h3>;
  }

  return (
    <ul className={styles.dishes}>
      {comidas.map((dish, index) => (
        <li key={`${index}-${dish}`}>{dish}</li>
      ))}
    </ul>
  );
}

export function MenuDelDia({
  initialMenus,
  initialError,
  today,
  online,
}: {
  initialMenus: MenuDelDia[];
  initialError: string | null;
  today: string;
  online: boolean;
}) {
  const [menus, setMenus] = useState(initialMenus);
  const [error, setError] = useState(initialError);
  const [previousInitial, setPreviousInitial] = useState({ menus: initialMenus, error: initialError });
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedFecha, setSelectedFecha] = useState(
    initialMenus.find((menu) => menu.fecha === today)?.fecha ??
      initialMenus[0]?.fecha ??
      today,
  );
  const requestId = useRef(0);
  const titleId = useId();

  if (previousInitial.menus !== initialMenus || previousInitial.error !== initialError) {
    setPreviousInitial({ menus: initialMenus, error: initialError });
    if (!initialError) setMenus(initialMenus);
    setError(initialError);
  }

  const refreshMenus = useCallback(async () => {
    if (!navigator.onLine) return;
    const request = ++requestId.current;
    setRefreshing(true);
    try {
      const result = await fetchInicioMenus();
      if (request !== requestId.current) return;
      setError(result.error);
      if (!result.error) setMenus(result.menus);
    } catch {
      if (request === requestId.current) setError("No se pudo actualizar el menú");
    } finally {
      if (request === requestId.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (error || !online) return;
    void idbPut<Snapshot>(IDB_STORES.snapshots, {
      id: "menus", rows: menus, savedAt: new Date().toISOString(),
    }).catch(() => {});
  }, [error, menus, online]);

  useEffect(() => {
    if (menus.length || (!error && online)) return;
    let cancelled = false;
    void idbGet<Snapshot>(IDB_STORES.snapshots, "menus").then((cached) => {
      if (!cancelled && cached?.rows.length) setMenus(cached.rows);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [error, menus.length, online]);

  const lastDay = useRef(today);
  useEffect(() => {
    const newDay = lastDay.current !== today;
    lastDay.current = today;
    if (newDay || initialError) void refreshMenus();
    window.addEventListener("online", refreshMenus);
    window.addEventListener("casitas:menus-actualizados", refreshMenus);
    return () => {
      window.removeEventListener("online", refreshMenus);
      window.removeEventListener("casitas:menus-actualizados", refreshMenus);
    };
  }, [initialError, refreshMenus, today]);

  const todayMenu = useMemo(
    () => menus.find((menu) => menu.fecha === today) ?? null,
    [menus, today],
  );
  const upcoming = useMemo(
    () => menus.filter((menu) => menu.fecha > today),
    [menus, today],
  );
  const latestMenu = useMemo(
    () =>
      menus.length > 0
        ? menus.reduce((latest, menu) => (menu.fecha > latest.fecha ? menu : latest), menus[0])
        : null,
    [menus],
  );
  const selectedMenu = useMemo(
    () =>
      menus.find((menu) => menu.fecha === selectedFecha) ??
      todayMenu ??
      upcoming[0] ??
      latestMenu ??
      null,
    [latestMenu, menus, selectedFecha, todayMenu, upcoming],
  );

  const openMenus = () => {
    setSelectedFecha(todayMenu?.fecha ?? upcoming[0]?.fecha ?? latestMenu?.fecha ?? today);
    setOpen(true);
  };

  const featured = todayMenu ?? upcoming[0] ?? null;
  const label = featured && !todayMenu ? "Próximo menú" : "Menú del día";
  const icon = <span className={styles.menuIcon}><Utensils size={18} aria-hidden="true" /></span>;
  const status = (!online || error) && menus.length > 0 && (
    <p className={styles.savedStatus} role="status">Menú guardado en este dispositivo</p>
  );
  const empty = (
    <div className={styles.empty}>
      <p role="status">
        {!online && !menus.length ? "No hay menús guardados" : error ? "Menú no disponible" : "Sin menú para hoy"}
      </p>
      {online && (
        <button className={styles.textButton} type="button" disabled={refreshing} onClick={refreshMenus}>
          {refreshing ? "Actualizando…" : error ? "Reintentar" : "Actualizar"}
        </button>
      )}
    </div>
  );

  return (
    <>
      <section className={styles.card} aria-labelledby={titleId}>
        <div className={styles.menuHeading}>
          {icon}
          <h2 id={titleId}>{label}</h2>
          {menus.length > 0 && (
            <button type="button" className={styles.textButton} onClick={openMenus} aria-haspopup="dialog">
              {featured ? menus.length > 1 ? "Otros días" : "Ver menú" : "Ver último"}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {status}
        {featured && !todayMenu && <p className={styles.menuDate}>{menuDateHeading(featured.fecha)}</p>}
        {featured ? <MenuDishes comidas={featured.comidas} /> : empty}
      </section>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Menús" swipeToClose>
        {status}
        {menus.length > 0 && (
          <div className={styles.menuDays} role="group" aria-label="Días con menú">
            {menus.map((menu) => (
              <button
                key={menu.id}
                type="button"
                aria-pressed={selectedMenu?.fecha === menu.fecha}
                onClick={() => setSelectedFecha(menu.fecha)}
              >
                {menuChipLabel(menu.fecha, today)}
              </button>
            ))}
          </div>
        )}
        {!featured && empty}
        {selectedMenu && (
          <div aria-live="polite">
            <h3 className={styles.menuDate}>{menuDateHeading(selectedMenu.fecha)}</h3>
            <MenuDishes comidas={selectedMenu.comidas} />
          </div>
        )}
      </BottomSheet>
    </>
  );
}
