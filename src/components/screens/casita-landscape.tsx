import Image from "next/image";
import styles from "./inicio-screen.module.css";

// La misma escena acompaña el cambio de horario y tema, incluso sin conexión.
export function CasitaLandscape() {
  return (
    <div className={styles.landscape} aria-hidden="true">
      <Image
        className={`${styles.landscapeArt} ${styles.landscapeDay}`}
        src="/images/inicio-banner-dia.webp"
        alt=""
        width={1280}
        height={720}
        unoptimized
        loading="eager"
        decoding="async"
        draggable={false}
      />
      <Image
        className={`${styles.landscapeArt} ${styles.landscapeSunset}`}
        src="/images/inicio-banner-atardecer.webp"
        alt=""
        width={1280}
        height={720}
        unoptimized
        loading="eager"
        decoding="async"
        draggable={false}
      />
      <Image
        className={`${styles.landscapeArt} ${styles.landscapeNight}`}
        src="/images/inicio-banner-noche.webp"
        alt=""
        width={1280}
        height={720}
        unoptimized
        loading="eager"
        decoding="async"
        draggable={false}
      />
      <span className={styles.landscapeShade} />
    </div>
  );
}
