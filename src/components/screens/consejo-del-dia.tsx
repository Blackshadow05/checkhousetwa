"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Lightbulb } from "lucide-react";
import { fetchConsejosDiarios } from "@/app/actions/consejos-diarios";
import { CONSEJOS_DIARIOS, consejoDay, consejoForDay, nextConsejoDayDelay } from "@/lib/consejos-diarios";
import styles from "./inicio-screen.module.css";

function subscribeDay(callback: () => void) {
  let timer = 0;
  const update = () => {
    window.clearTimeout(timer);
    callback();
    timer = window.setTimeout(update, nextConsejoDayDelay());
  };
  timer = window.setTimeout(update, nextConsejoDayDelay());
  window.addEventListener("focus", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("focus", update);
    document.removeEventListener("visibilitychange", update);
  };
}

export function ConsejoDelDia({ initialDay, online }: {
  initialDay: string;
  online: boolean;
}) {
  const day = useSyncExternalStore(subscribeDay, consejoDay, () => initialDay);
  const [catalog, setCatalog] = useState(CONSEJOS_DIARIOS);
  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    void fetchConsejosDiarios().then((data) => {
      if (!cancelled && data?.length) setCatalog(data);
    }).catch(() => {
      // Keep the bundled or last loaded catalog when the connection fails.
    });
    return () => { cancelled = true; };
  }, [online]);
  const tip = consejoForDay(day, catalog);
  const icon = <span className={styles.adviceIcon}><Lightbulb size={19} aria-hidden="true" /></span>;

  return (
    <section className={styles.advice} aria-labelledby="daily-advice-title">
      {icon}
      <div>
        <h2 id="daily-advice-title">Consejo del día</h2>
        <p>{tip.consejo}</p>
      </div>
    </section>
  );
}
