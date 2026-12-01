"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { guardarInvitadosEvento } from "@/app/actions/eventos";
import {
  claveEvento,
  fechaEventoValida,
  normalizarInvitadosEscaneados,
  unirPaginasInvitados,
  type InvitadoEscaneado,
} from "@/lib/eventos-invitados";
import { prepararImagenInvitados } from "@/lib/eventos-scan-image";
import { todayKey } from "@/lib/revisiones-display";
import { useOnline } from "@/lib/use-online";
import { createUuid } from "@/lib/uuid";

export type FaseAgregarEvento =
  | "evento"
  | "escanear"
  | "leyendo"
  | "error"
  | "revisando"
  | "guardando"
  | "guardado";

type ProgresoLectura = {
  actual: number;
  total: number;
  detectadosEnLote: number;
};

type Estado = {
  fase: FaseAgregarEvento;
  nombreEvento: string;
  fechaEvento: string;
  fotoUrl: string | null;
  archivoPdfNombre: string | null;
  invitados: InvitadoEscaneado[];
  error: string;
  aviso: string;
  guardados: number;
  paginasEscaneadas: number;
  progreso: ProgresoLectura | null;
  fallidasCount: number;
};

function estadoInicial(): Estado {
  return {
    fase: "evento",
    nombreEvento: "",
    fechaEvento: todayKey(),
    fotoUrl: null,
    archivoPdfNombre: null,
    invitados: [],
    error: "",
    aviso: "",
    guardados: 0,
    paginasEscaneadas: 0,
    progreso: null,
    fallidasCount: 0,
  };
}

const LECTURA_MAX_MS = 70_000;
const MAX_IMAGENES_POR_LOTE = 15;
const MAX_PDF_BYTES = 4_500_000;

function esArchivoPdf(file: File) {
  return (
    file.type.toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name)
  );
}

export function useAgregarEvento() {
  const online = useOnline();
  const [estado, setEstado] = useState<Estado>(estadoInicial);
  const ticket = useRef(0);
  const colaArchivos = useRef<File[]>([]);
  const archivosFallidos = useRef<File[]>([]);
  const urlFoto = useRef<string | null>(null);
  const controlador = useRef<AbortController | null>(null);
  const guardandoAhora = useRef(false);
  const invitadosRef = useRef<InvitadoEscaneado[]>([]);

  useEffect(() => {
    invitadosRef.current = estado.invitados;
  }, [estado.invitados]);

  const setNombreEvento = useCallback((nombreEvento: string) => {
    setEstado((prev) => ({ ...prev, nombreEvento, error: "" }));
  }, []);

  const setFechaEvento = useCallback((fechaEvento: string) => {
    setEstado((prev) => ({ ...prev, fechaEvento, error: "" }));
  }, []);

  const continuarAEscaneo = useCallback(() => {
    setEstado((prev) => {
      const nombre = prev.nombreEvento.replace(/\s+/g, " ").trim();
      if (!nombre) {
        return { ...prev, error: "Escribe el nombre del evento para continuar." };
      }
      if (!fechaEventoValida(prev.fechaEvento)) {
        return { ...prev, error: "Elige una fecha válida para el evento." };
      }
      return {
        ...prev,
        nombreEvento: nombre,
        fase: prev.invitados.length ? "revisando" : "escanear",
        error: "",
      };
    });
  }, []);

  const editarDatosEvento = useCallback(() => {
    if (guardandoAhora.current) return;
    setEstado((prev) => ({ ...prev, fase: "evento", error: "" }));
  }, []);

  const leerUnaImagen = useCallback(
    async (
      file: File,
      id: number,
    ): Promise<{ ok: true; invitados: InvitadoEscaneado[] } | { ok: false; error: string }> => {
      const controller = new AbortController();
      controlador.current = controller;
      let agotado = false;
      const timer = window.setTimeout(() => {
        agotado = true;
        controller.abort();
      }, LECTURA_MAX_MS);

      const esPdf = esArchivoPdf(file);
      try {
        let body: Blob;
        let contentType: string;
        if (esPdf) {
          if (file.size > MAX_PDF_BYTES) {
            return {
              ok: false,
              error:
                "Este PDF supera el límite de 4.5 MB. Prueba con un archivo más liviano o con fotos.",
            };
          }
          body = file;
          contentType = "application/pdf";
        } else {
          try {
            body = await prepararImagenInvitados(file);
            contentType = "image/jpeg";
          } catch {
            return {
              ok: false,
              error: "No pudimos preparar esta imagen. Prueba con otra foto.",
            };
          }
        }
        if (ticket.current !== id) return { ok: false, error: "" };
        if (!navigator.onLine) {
          return {
            ok: false,
            error: "Sin conexión. Conéctate para escanear la lista de invitados.",
          };
        }
        const response = await fetch("/api/eventos/escanear", {
          method: "POST",
          headers: { "Content-Type": contentType },
          body,
          signal: controller.signal,
        });
        const data: unknown = await response.json().catch(() => null);
        if (ticket.current !== id) return { ok: false, error: "" };
        if (!response.ok) {
          const mensaje = (data as { error?: unknown } | null)?.error;
          return {
            ok: false,
            error:
              typeof mensaje === "string" && mensaje
                ? mensaje
                : esPdf
                  ? "No se pudo leer este PDF. Inténtalo de nuevo."
                  : "No se pudo leer esta imagen. Inténtalo de nuevo.",
          };
        }
        const detectados = normalizarInvitadosEscaneados(data).map((item) => ({
          ...item,
          key: createUuid(),
        }));
        if (!detectados.length) {
          return {
            ok: false,
            error: esPdf
              ? "No encontramos invitados en este PDF."
              : "No encontramos invitados en esta imagen. Prueba con una foto más clara.",
          };
        }
        return { ok: true, invitados: detectados };
      } catch {
        if (controller.signal.aborted && !agotado) return { ok: false, error: "" };
        if (agotado) {
          return { ok: false, error: "La lectura tardó demasiado. Inténtalo de nuevo." };
        }
        if (!navigator.onLine) {
          return {
            ok: false,
            error: "Sin conexión. Conéctate para escanear la lista.",
          };
        }
        return {
          ok: false,
          error: esPdf
            ? "No se pudo leer el PDF. Revisa tu conexión e inténtalo de nuevo."
            : "No se pudo leer la imagen. Revisa tu conexión e inténtalo de nuevo.",
        };
      } finally {
        window.clearTimeout(timer);
      }
    },
    [],
  );

  const procesarLote = useCallback(
    async (files: File[], anexar: boolean, id: number) => {
      const lote = files.slice(0, MAX_IMAGENES_POR_LOTE);
      const total = lote.length;
      let acumulados: InvitadoEscaneado[] = anexar ? [...invitadosRef.current] : [];
      let detectadosEnLote = 0;
      let paginasExitosas = 0;
      let traslapesOmitidos = 0;
      const fallidas: File[] = [];
      let ultimoError = "";

      for (let index = 0; index < total; index += 1) {
        if (ticket.current !== id) return;
        const file = lote[index];
        const esPdf = esArchivoPdf(file);
        if (urlFoto.current) {
          URL.revokeObjectURL(urlFoto.current);
          urlFoto.current = null;
        }
        if (!esPdf) {
          urlFoto.current = URL.createObjectURL(file);
        }

        setEstado((prev) => ({
          ...prev,
          fase: "leyendo",
          fotoUrl: urlFoto.current,
          archivoPdfNombre: esPdf ? file.name || "Documento PDF" : null,
          error: "",
          aviso: "",
          progreso: { actual: index + 1, total, detectadosEnLote },
        }));

        const resultado = await leerUnaImagen(file, id);
        if (ticket.current !== id) return;

        if (resultado.ok) {
          const { lista, omitidosPorTraslape } = unirPaginasInvitados(
            acumulados,
            resultado.invitados,
          );
          acumulados = lista;
          invitadosRef.current = lista;
          detectadosEnLote += resultado.invitados.length - omitidosPorTraslape;
          traslapesOmitidos += omitidosPorTraslape;
          paginasExitosas += 1;
        } else {
          fallidas.push(file);
          if (resultado.error) ultimoError = resultado.error;
        }
      }

      if (ticket.current !== id) return;
      archivosFallidos.current = fallidas;

      if (paginasExitosas === 0 && !anexar) {
        setEstado((prev) => ({
          ...prev,
          fase: "error",
          error:
            ultimoError ||
            "No pudimos leer los archivos seleccionados. Inténtalo de nuevo.",
          progreso: null,
          fallidasCount: fallidas.length,
        }));
        return;
      }

      const avisos: string[] = [];
      if (files.length > MAX_IMAGENES_POR_LOTE) {
        avisos.push(
          `Se procesaron los primeros ${MAX_IMAGENES_POR_LOTE} archivos. Puedes agregar el resto ahora.`,
        );
      }
      if (traslapesOmitidos > 0) {
        avisos.push(
          `Se omitieron ${traslapesOmitidos} ${traslapesOmitidos === 1 ? "fila repetida" : "filas repetidas"} entre páginas.`,
        );
      }

      const errorParcial =
        fallidas.length > 0
          ? fallidas.length === 1
            ? `1 página no se pudo leer (${ultimoError || "revisa la nitidez"}). Puedes reintentarla sin perder los demás invitados.`
            : `${fallidas.length} páginas no se pudieron leer. Puedes reintentarlas sin perder los demás invitados.`
          : "";

      setEstado((prev) => ({
        ...prev,
        fase: acumulados.length > 0 ? "revisando" : "error",
        invitados: acumulados,
        paginasEscaneadas: (anexar ? prev.paginasEscaneadas : 0) + paginasExitosas,
        error: errorParcial || (acumulados.length === 0 ? ultimoError : ""),
        aviso: avisos.join(" "),
        progreso: null,
        fallidasCount: fallidas.length,
      }));
    },
    [leerUnaImagen],
  );

  const elegirFotos = useCallback(
    (files: FileList | File[] | null | undefined, anexar = false) => {
      const lista = files ? Array.from(files).filter((file) => file.size > 0) : [];
      if (!lista.length) return;
      controlador.current?.abort();
      const id = ++ticket.current;
      colaArchivos.current = lista;
      archivosFallidos.current = [];
      void procesarLote(lista, anexar, id);
    },
    [procesarLote],
  );

  const reintentar = useCallback(() => {
    const pendientes = archivosFallidos.current.length
      ? archivosFallidos.current
      : colaArchivos.current;
    if (!pendientes.length) return;
    controlador.current?.abort();
    const id = ++ticket.current;
    const anexar = invitadosRef.current.length > 0;
    void procesarLote(pendientes, anexar, id);
  }, [procesarLote]);

  const volverDeError = useCallback(() => {
    controlador.current?.abort();
    ticket.current += 1;
    archivosFallidos.current = [];
    setEstado((prev) => ({
      ...prev,
      fase: prev.invitados.length ? "revisando" : "escanear",
      error: "",
      progreso: null,
      fallidasCount: 0,
    }));
  }, []);

  const actualizarInvitado = useCallback(
    (
      key: string,
      campo: "nombre_invitado" | "id_invitado" | "placa",
      valor: string,
    ) => {
      setEstado((prev) => ({
        ...prev,
        error: "",
        invitados: prev.invitados.map((item) => {
          if (item.key !== key) return item;
          if (campo === "nombre_invitado") {
            return {
              ...item,
              nombre_invitado: valor,
              duda_nombre: false,
              motivo_duda: item.duda_id ? item.motivo_duda : null,
            };
          }
          if (campo === "id_invitado") {
            return {
              ...item,
              id_invitado: valor ? valor : null,
              duda_id: false,
              motivo_duda: item.duda_nombre ? item.motivo_duda : null,
            };
          }
          return { ...item, placa: valor ? valor.toUpperCase() : null };
        }),
      }));
    },
    [],
  );

  const confirmarDuda = useCallback((key: string) => {
    setEstado((prev) => ({
      ...prev,
      invitados: prev.invitados.map((item) =>
        item.key === key
          ? { ...item, duda_nombre: false, duda_id: false, motivo_duda: null }
          : item,
      ),
    }));
  }, []);

  const eliminarInvitado = useCallback((key: string) => {
    setEstado((prev) => ({
      ...prev,
      error: "",
      invitados: prev.invitados.filter((item) => item.key !== key),
    }));
  }, []);

  const agregarFilaManual = useCallback(() => {
    setEstado((prev) => ({
      ...prev,
      fase: "revisando",
      error: "",
      invitados: [
        ...prev.invitados,
        {
          key: createUuid(),
          nombre_invitado: "",
          id_invitado: null,
          placa: null,
          duda_nombre: false,
          duda_id: false,
          motivo_duda: null,
        },
      ],
    }));
  }, []);

  const subir = useCallback(async () => {
    if (estado.fase !== "revisando" || guardandoAhora.current) return;
    const validos = estado.invitados
      .map((item) => ({
        nombre_invitado: item.nombre_invitado.replace(/\s+/g, " ").trim(),
        id_invitado: item.id_invitado?.replace(/\s+/g, " ").trim() || null,
        placa: item.placa?.replace(/\s+/g, " ").trim().toUpperCase() || null,
      }))
      .filter((item) => item.nombre_invitado.length > 0);

    if (!validos.length) {
      setEstado((prev) => ({
        ...prev,
        error: "Agrega o escribe al menos un invitado antes de subir.",
      }));
      return;
    }
    if (!navigator.onLine) {
      setEstado((prev) => ({
        ...prev,
        error: "Sin conexión. Conéctate para subir la lista de invitados.",
      }));
      return;
    }

    guardandoAhora.current = true;
    const id = ticket.current;
    setEstado((prev) => ({ ...prev, fase: "guardando", error: "" }));
    try {
      const result = await guardarInvitadosEvento({
        nombre_evento: estado.nombreEvento,
        fecha_evento: estado.fechaEvento,
        invitados: validos,
      });
      if (ticket.current !== id) return;
      if (result.error !== null) {
        setEstado((prev) => ({ ...prev, fase: "revisando", error: result.error }));
        return;
      }
      const clave = claveEvento(estado.nombreEvento, estado.fechaEvento);
      archivosFallidos.current = [];
      setEstado((prev) => ({
        ...prev,
        fase: "guardado",
        guardados: result.guardados,
        error: "",
        aviso: "",
        fallidasCount: 0,
      }));
      window.dispatchEvent(
        new CustomEvent("casitas:eventos-actualizados", {
          detail: {
            clave,
            nombre_evento: estado.nombreEvento,
            fecha_evento: estado.fechaEvento,
          },
        }),
      );
    } catch {
      if (ticket.current === id) {
        setEstado((prev) => ({
          ...prev,
          fase: "revisando",
          error: "No se pudo subir la lista. Revisa tu conexión e inténtalo de nuevo.",
        }));
      }
    } finally {
      guardandoAhora.current = false;
    }
  }, [estado.fase, estado.fechaEvento, estado.invitados, estado.nombreEvento]);

  const reiniciar = useCallback(() => {
    if (guardandoAhora.current) return;
    controlador.current?.abort();
    ticket.current += 1;
    if (urlFoto.current) URL.revokeObjectURL(urlFoto.current);
    urlFoto.current = null;
    colaArchivos.current = [];
    archivosFallidos.current = [];
    invitadosRef.current = [];
    setEstado(estadoInicial());
  }, []);

  useEffect(
    () => () => {
      controlador.current?.abort();
      if (urlFoto.current) URL.revokeObjectURL(urlFoto.current);
    },
    [],
  );

  return {
    ...estado,
    online,
    setNombreEvento,
    setFechaEvento,
    continuarAEscaneo,
    editarDatosEvento,
    elegirFotos,
    reintentar,
    volverDeError,
    actualizarInvitado,
    confirmarDuda,
    eliminarInvitado,
    agregarFilaManual,
    subir,
    reiniciar,
  };
}
