"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchInvitadosEvento,
  guardarInvitadosEvento,
} from "@/app/actions/eventos";
import {
  claveEvento,
  detectarDuplicadosInvitados,
  EVENTOS_SCAN_MAX_INVITADOS,
  fechaEventoValida,
  INVITADO_NOTA_MAX,
  limpiarNotaInvitado,
  normalizarInvitadosEscaneados,
  tipoInvitadoEfectivo,
  type EventoResumen,
  type GrupoDuplicado,
  type InvitadoEscaneado,
  type TipoInvitado,
} from "@/lib/eventos-invitados";
import { prepararImagenInvitados } from "@/lib/eventos-scan-image";
import { idbGet, IDB_STORES } from "@/lib/idb/database";
import { todayKey } from "@/lib/revisiones-display";
import { useOnline } from "@/lib/use-online";
import { createUuid } from "@/lib/uuid";
import type { EventoInvitadoRow } from "@/types/database";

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
  tipo: TipoInvitado;
};

type ArchivoPendiente = {
  file: File;
  tipo: TipoInvitado;
};

type Estado = {
  fase: FaseAgregarEvento;
  nombreEvento: string;
  fechaEvento: string;
  eventoExistente: boolean;
  existentesEvento: EventoInvitadoRow[];
  existentesOmitidosIds: string[];
  cargandoExistentes: boolean;
  errorExistentes: string;
  tipoEscaneo: TipoInvitado;
  fotoUrl: string | null;
  archivoPdfNombre: string | null;
  invitados: InvitadoEscaneado[];
  error: string;
  aviso: string;
  guardados: number;
  actualizados: number;
  paginasEscaneadas: number;
  progreso: ProgresoLectura | null;
  fallidasCount: number;
  duplicadosAvisoSeq: number;
};

function estadoInicial(): Estado {
  return {
    fase: "evento",
    nombreEvento: "",
    fechaEvento: todayKey(),
    eventoExistente: false,
    existentesEvento: [],
    existentesOmitidosIds: [],
    cargandoExistentes: false,
    errorExistentes: "",
    tipoEscaneo: "Invitado",
    fotoUrl: null,
    archivoPdfNombre: null,
    invitados: [],
    error: "",
    aviso: "",
    guardados: 0,
    actualizados: 0,
    paginasEscaneadas: 0,
    progreso: null,
    fallidasCount: 0,
    duplicadosAvisoSeq: 0,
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
  const existentesTicket = useRef(0);
  const claveCargada = useRef<string | null>(null);
  const colaArchivos = useRef<ArchivoPendiente[]>([]);
  const archivosFallidos = useRef<ArchivoPendiente[]>([]);
  const urlFoto = useRef<string | null>(null);
  const controlador = useRef<AbortController | null>(null);
  const guardandoAhora = useRef(false);
  const invitadosRef = useRef<InvitadoEscaneado[]>([]);
  const tipoEscaneoRef = useRef<TipoInvitado>("Invitado");
  const nombreEventoRef = useRef("");
  const fechaEventoRef = useRef(todayKey());
  const existentesVisiblesRef = useRef<EventoInvitadoRow[]>([]);

  const existentesVisibles = useMemo(() => {
    if (!estado.existentesOmitidosIds.length) return estado.existentesEvento;
    const omitidos = new Set(estado.existentesOmitidosIds);
    return estado.existentesEvento.filter((row) => !omitidos.has(row.id));
  }, [estado.existentesEvento, estado.existentesOmitidosIds]);

  const duplicados: GrupoDuplicado[] = useMemo(
    () => detectarDuplicadosInvitados(estado.invitados, existentesVisibles),
    [estado.invitados, existentesVisibles],
  );

  useEffect(() => {
    invitadosRef.current = estado.invitados;
  }, [estado.invitados]);

  useEffect(() => {
    tipoEscaneoRef.current = estado.tipoEscaneo;
  }, [estado.tipoEscaneo]);

  useEffect(() => {
    nombreEventoRef.current = estado.nombreEvento;
    fechaEventoRef.current = estado.fechaEvento;
  }, [estado.nombreEvento, estado.fechaEvento]);

  useEffect(() => {
    existentesVisiblesRef.current = existentesVisibles;
  }, [existentesVisibles]);

  const cargarExistentes = useCallback(
    async (
      nombreEvento: string,
      fechaEvento: string,
      marcarExistente: boolean,
    ) => {
      const clave = claveEvento(nombreEvento, fechaEvento);
      const reqId = ++existentesTicket.current;
      claveCargada.current = clave;
      let recibioServidor = false;

      setEstado((prev) => ({
        ...prev,
        cargandoExistentes: true,
        errorExistentes: "",
      }));

      // Precarga inmediata desde caché local si existe mientras llega la respuesta de Supabase
      void idbGet<{ invitados?: EventoInvitadoRow[] }>(
        IDB_STORES.snapshots,
        `eventos-invitados-v1:${clave}`,
      )
        .then((snap) => {
          if (
            reqId !== existentesTicket.current ||
            recibioServidor ||
            !Array.isArray(snap?.invitados) ||
            snap.invitados.length === 0
          ) {
            return;
          }
          const filasCache = snap.invitados;
          existentesVisiblesRef.current = filasCache;
          setEstado((prev) => ({
            ...prev,
            existentesEvento: filasCache,
            eventoExistente: prev.eventoExistente || filasCache.length > 0,
          }));
        })
        .catch(() => {});

      if (!navigator.onLine) {
        if (reqId !== existentesTicket.current) return;
        setEstado((prev) => ({
          ...prev,
          cargandoExistentes: false,
          errorExistentes: marcarExistente
            ? "Sin conexión: no pudimos verificar los últimos registros guardados del evento."
            : "",
        }));
        return;
      }

      try {
        const result = await fetchInvitadosEvento(nombreEvento, fechaEvento);
        if (reqId !== existentesTicket.current) return;
        recibioServidor = true;

        if (result.error !== null) {
          setEstado((prev) => ({
            ...prev,
            cargandoExistentes: false,
            errorExistentes: marcarExistente
              ? "No pudimos verificar los registros actuales del evento."
              : "",
          }));
          return;
        }

        const filas = result.invitados;
        existentesVisiblesRef.current = filas;
        const detectaNuevosDuplicados =
          invitadosRef.current.length > 0 &&
          detectarDuplicadosInvitados(invitadosRef.current, filas).length > 0;

        setEstado((prev) => ({
          ...prev,
          existentesEvento: filas,
          existentesOmitidosIds: [],
          eventoExistente: marcarExistente || filas.length > 0,
          cargandoExistentes: false,
          errorExistentes: "",
          duplicadosAvisoSeq: detectaNuevosDuplicados
            ? prev.duplicadosAvisoSeq + 1
            : prev.duplicadosAvisoSeq,
        }));
      } catch {
        if (reqId !== existentesTicket.current) return;
        setEstado((prev) => ({
          ...prev,
          cargandoExistentes: false,
          errorExistentes: marcarExistente
            ? "No pudimos verificar los registros actuales del evento."
            : "",
        }));
      }
    },
    [],
  );

  const setNombreEvento = useCallback((nombreEvento: string) => {
    setEstado((prev) => ({ ...prev, nombreEvento, error: "" }));
  }, []);

  const setFechaEvento = useCallback((fechaEvento: string) => {
    setEstado((prev) => ({ ...prev, fechaEvento, error: "" }));
  }, []);

  const setTipoEscaneo = useCallback((tipoEscaneo: TipoInvitado) => {
    tipoEscaneoRef.current = tipoEscaneo;
    setEstado((prev) => ({ ...prev, tipoEscaneo }));
  }, []);

  const continuarAEscaneo = useCallback(() => {
    const nombre = nombreEventoRef.current.replace(/\s+/g, " ").trim();
    const fecha = fechaEventoRef.current;

    if (!nombre) {
      setEstado((prev) => ({
        ...prev,
        error: "Escribe el nombre del evento para continuar.",
      }));
      return;
    }
    if (!fechaEventoValida(fecha)) {
      setEstado((prev) => ({
        ...prev,
        error: "Elige una fecha válida para el evento.",
      }));
      return;
    }

    const clave = claveEvento(nombre, fecha);
    const cambioEvento = claveCargada.current !== clave;

    setEstado((prev) => ({
      ...prev,
      nombreEvento: nombre,
      fase: prev.invitados.length ? "revisando" : "escanear",
      eventoExistente: cambioEvento ? false : prev.eventoExistente,
      existentesEvento: cambioEvento ? [] : prev.existentesEvento,
      existentesOmitidosIds: cambioEvento ? [] : prev.existentesOmitidosIds,
      invitados: cambioEvento
        ? prev.invitados.map((item) => ({ ...item, reemplazar_id: null }))
        : prev.invitados,
      error: "",
    }));

    if (cambioEvento) {
      void cargarExistentes(nombre, fecha, false);
    }
  }, [cargarExistentes]);

  const abrirEventoExistente = useCallback(
    (ev: EventoResumen) => {
      if (guardandoAhora.current) return;
      controlador.current?.abort();
      ticket.current += 1;
      if (urlFoto.current) {
        URL.revokeObjectURL(urlFoto.current);
        urlFoto.current = null;
      }
      colaArchivos.current = [];
      archivosFallidos.current = [];
      invitadosRef.current = [];
      tipoEscaneoRef.current = "Invitado";
      nombreEventoRef.current = ev.nombre_evento;
      fechaEventoRef.current = ev.fecha_evento;
      existentesVisiblesRef.current = [];

      setEstado({
        ...estadoInicial(),
        fase: "escanear",
        nombreEvento: ev.nombre_evento,
        fechaEvento: ev.fecha_evento,
        eventoExistente: true,
        cargandoExistentes: true,
        tipoEscaneo: "Invitado",
      });

      void cargarExistentes(ev.nombre_evento, ev.fecha_evento, true);
    },
    [cargarExistentes],
  );

  const agregarMasAlEventoActual = useCallback(() => {
    if (guardandoAhora.current) return;
    const nombre = nombreEventoRef.current.replace(/\s+/g, " ").trim();
    const fecha = fechaEventoRef.current;
    if (!nombre || !fechaEventoValida(fecha)) return;

    controlador.current?.abort();
    ticket.current += 1;
    if (urlFoto.current) {
      URL.revokeObjectURL(urlFoto.current);
      urlFoto.current = null;
    }
    colaArchivos.current = [];
    archivosFallidos.current = [];
    invitadosRef.current = [];

    const siguienteTipo: TipoInvitado =
      tipoEscaneoRef.current === "Invitado" ? "Proveedor" : "Invitado";
    tipoEscaneoRef.current = siguienteTipo;

    setEstado({
      ...estadoInicial(),
      fase: "escanear",
      nombreEvento: nombre,
      fechaEvento: fecha,
      eventoExistente: true,
      cargandoExistentes: true,
      tipoEscaneo: siguienteTipo,
    });

    void cargarExistentes(nombre, fecha, true);
  }, [cargarExistentes]);

  const editarDatosEvento = useCallback(() => {
    if (guardandoAhora.current) return;
    setEstado((prev) => ({ ...prev, fase: "evento", error: "" }));
  }, []);

  const leerUnaImagen = useCallback(
    async (
      file: File,
      tipo: TipoInvitado,
      id: number,
    ): Promise<
      | { ok: true; invitados: InvitadoEscaneado[] }
      | { ok: false; error: string }
    > => {
      const controller = new AbortController();
      controlador.current = controller;
      let agotado = false;
      const timer = window.setTimeout(() => {
        agotado = true;
        controller.abort();
      }, LECTURA_MAX_MS);

      const esPdf = esArchivoPdf(file);
      const etiquetaPlural = tipo === "Proveedor" ? "proveedores" : "invitados";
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
            error: `Sin conexión. Conéctate para escanear la lista de ${etiquetaPlural}.`,
          };
        }
        const response = await fetch("/api/eventos/escanear", {
          method: "POST",
          headers: {
            "Content-Type": contentType,
            "X-Evento-Tipo": tipo,
          },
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
        const detectados = normalizarInvitadosEscaneados(data, tipo).map(
          (item) => ({
            ...item,
            tipo,
            key: createUuid(),
            reemplazar_id: null,
          }),
        );
        if (!detectados.length) {
          return {
            ok: false,
            error: esPdf
              ? `No encontramos ${etiquetaPlural} en este PDF.`
              : `No encontramos ${etiquetaPlural} en esta imagen. Prueba con una foto más clara.`,
          };
        }
        return { ok: true, invitados: detectados };
      } catch {
        if (controller.signal.aborted && !agotado) return { ok: false, error: "" };
        if (agotado) {
          return {
            ok: false,
            error: "La lectura tardó demasiado. Inténtalo de nuevo.",
          };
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
    async (archivos: ArchivoPendiente[], anexar: boolean, id: number) => {
      const lote = archivos.slice(0, MAX_IMAGENES_POR_LOTE);
      const total = lote.length;
      let acumulados: InvitadoEscaneado[] = anexar
        ? [...invitadosRef.current]
        : [];
      let detectadosEnLote = 0;
      let paginasExitosas = 0;
      let limiteAlcanzado = false;
      const fallidas: ArchivoPendiente[] = [];
      let ultimoError = "";

      for (let index = 0; index < total; index += 1) {
        if (ticket.current !== id) return;
        const { file, tipo } = lote[index];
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
          progreso: { actual: index + 1, total, detectadosEnLote, tipo },
        }));

        const resultado = await leerUnaImagen(file, tipo, id);
        if (ticket.current !== id) return;

        if (resultado.ok) {
          // Conservamos todas las filas extraídas sin descartar duplicados en silencio;
          // detectarDuplicadosInvitados avisa y permite al usuario elegir qué dato dejar.
          const restante = Math.max(
            0,
            EVENTOS_SCAN_MAX_INVITADOS - acumulados.length,
          );
          const agregados = resultado.invitados.slice(0, restante);
          if (agregados.length < resultado.invitados.length) {
            limiteAlcanzado = true;
          }
          acumulados = [...acumulados, ...agregados];
          detectadosEnLote += agregados.length;
          paginasExitosas += 1;
        } else {
          fallidas.push({ file, tipo });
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
      if (archivos.length > MAX_IMAGENES_POR_LOTE) {
        avisos.push(
          `Se procesaron los primeros ${MAX_IMAGENES_POR_LOTE} archivos. Puedes agregar el resto ahora.`,
        );
      }
      if (limiteAlcanzado) {
        avisos.push(
          `Se alcanzó el límite de ${EVENTOS_SCAN_MAX_INVITADOS} registros por carga.`,
        );
      }

      const errorParcial =
        fallidas.length > 0
          ? fallidas.length === 1
            ? `1 página no se pudo leer (${ultimoError || "revisa la nitidez"}). Puedes reintentarla sin perder los demás registros.`
            : `${fallidas.length} páginas no se pudieron leer. Puedes reintentarlas sin perder los demás registros.`
          : "";

      const hayDuplicados =
        detectadosEnLote > 0 &&
        acumulados.length > 0 &&
        detectarDuplicadosInvitados(acumulados, existentesVisiblesRef.current)
          .length > 0;

      setEstado((prev) => ({
        ...prev,
        fase: acumulados.length > 0 ? "revisando" : "error",
        invitados: acumulados,
        paginasEscaneadas:
          (anexar ? prev.paginasEscaneadas : 0) + paginasExitosas,
        error: errorParcial || (acumulados.length === 0 ? ultimoError : ""),
        aviso: avisos.join(" "),
        progreso: null,
        fallidasCount: fallidas.length,
        duplicadosAvisoSeq: hayDuplicados
          ? prev.duplicadosAvisoSeq + 1
          : prev.duplicadosAvisoSeq,
      }));
    },
    [leerUnaImagen],
  );

  const elegirFotos = useCallback(
    (
      files: FileList | File[] | null | undefined,
      anexar = false,
      tipoOverride?: TipoInvitado,
    ) => {
      const lista = files
        ? Array.from(files).filter((file) => file.size > 0)
        : [];
      if (!lista.length) return;
      const tipo = tipoOverride ?? tipoEscaneoRef.current;
      const pendientes: ArchivoPendiente[] = lista.map((file) => ({
        file,
        tipo,
      }));
      controlador.current?.abort();
      const id = ++ticket.current;
      colaArchivos.current = pendientes;
      archivosFallidos.current = [];
      void procesarLote(pendientes, anexar, id);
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

  const cancelarLectura = useCallback(() => {
    controlador.current?.abort();
    controlador.current = null;
    ticket.current += 1;
    if (urlFoto.current) {
      URL.revokeObjectURL(urlFoto.current);
      urlFoto.current = null;
    }
    colaArchivos.current = [];
    archivosFallidos.current = [];
    const tienePrevios = invitadosRef.current.length > 0;
    setEstado((prev) => ({
      ...prev,
      fase: tienePrevios || prev.invitados.length > 0 ? "revisando" : "escanear",
      fotoUrl: null,
      archivoPdfNombre: null,
      error: "",
      aviso: "",
      progreso: null,
      fallidasCount: 0,
    }));
  }, []);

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
      campo: "nombre_invitado" | "id_invitado" | "placa" | "tipo" | "nota",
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
          if (campo === "tipo") {
            return {
              ...item,
              tipo: tipoInvitadoEfectivo(valor),
            };
          }
          if (campo === "nota") {
            const recortada = valor.slice(0, INVITADO_NOTA_MAX);
            return {
              ...item,
              nota: recortada ? recortada : null,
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

  const agregarFilaManual = useCallback((tipoOverride?: TipoInvitado) => {
    const tipo = tipoOverride ?? tipoEscaneoRef.current;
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
          tipo,
          nota: null,
          duda_nombre: false,
          duda_id: false,
          motivo_duda: null,
          reemplazar_id: null,
        },
      ],
    }));
  }, []);

  const resolverDuplicado = useCallback(
    (grupoId: string, elegirUid: string) => {
      const grupo = duplicados.find((g) => g.id === grupoId);
      if (!grupo) return;
      const elegido = grupo.candidatos.find((c) => c.uid === elegirUid);
      if (!elegido) return;

      const keysEnGrupo = new Set(
        grupo.candidatos
          .filter((c) => c.origen === "nuevo" && c.key)
          .map((c) => c.key as string),
      );
      const existentesEnGrupo = grupo.candidatos.filter(
        (c) => c.origen === "existente" && c.existingId,
      );

      setEstado((prev) => {
        if (elegido.origen === "existente") {
          return {
            ...prev,
            error: "",
            invitados: prev.invitados.filter(
              (item) => !keysEnGrupo.has(item.key),
            ),
          };
        }

        const chosenKey = elegido.key;
        if (!chosenKey) return prev;

        const existingFromGroup = existentesEnGrupo[0]?.existingId ?? null;
        const inheritedReplaceId =
          existingFromGroup ??
          prev.invitados.find(
            (item) => keysEnGrupo.has(item.key) && Boolean(item.reemplazar_id),
          )?.reemplazar_id ??
          null;

        const extraExistentesIds = existentesEnGrupo
          .slice(1)
          .map((c) => c.existingId as string);

        const nextInvitados = prev.invitados
          .filter((item) => item.key === chosenKey || !keysEnGrupo.has(item.key))
          .map((item) => {
            if (item.key !== chosenKey) return item;
            return {
              ...item,
              reemplazar_id: inheritedReplaceId ?? item.reemplazar_id ?? null,
            };
          });

        const nextOmitidos =
          extraExistentesIds.length > 0
            ? Array.from(
                new Set([...prev.existentesOmitidosIds, ...extraExistentesIds]),
              )
            : prev.existentesOmitidosIds;

        return {
          ...prev,
          error: "",
          invitados: nextInvitados,
          existentesOmitidosIds: nextOmitidos,
        };
      });
    },
    [duplicados],
  );

  const subir = useCallback(async (): Promise<{
    bloqueadoPorDuplicados?: boolean;
  }> => {
    if (estado.fase !== "revisando" || guardandoAhora.current) return {};
    if (estado.cargandoExistentes) {
      setEstado((prev) => ({
        ...prev,
        error:
          "Espera un momento mientras verificamos los registros actuales del evento.",
      }));
      return {};
    }
    if (duplicados.length > 0) {
      setEstado((prev) => ({
        ...prev,
        error:
          "Hay datos repetidos sin resolver. Elige el dato que deseas dejar antes de subir.",
      }));
      return { bloqueadoPorDuplicados: true };
    }

    const validos = estado.invitados
      .map((item) => ({
        nombre_invitado: item.nombre_invitado.replace(/\s+/g, " ").trim(),
        id_invitado: item.id_invitado?.replace(/\s+/g, " ").trim() || null,
        placa: item.placa?.replace(/\s+/g, " ").trim().toUpperCase() || null,
        tipo: tipoInvitadoEfectivo(item.tipo),
        nota: limpiarNotaInvitado(item.nota),
        reemplazar_id: item.reemplazar_id ?? null,
      }))
      .filter((item) => item.nombre_invitado.length > 0);

    if (!validos.length) {
      setEstado((prev) => ({
        ...prev,
        error: "Agrega o escribe al menos una persona antes de subir.",
      }));
      return {};
    }
    if (!navigator.onLine) {
      setEstado((prev) => ({
        ...prev,
        error: "Sin conexión. Conéctate para subir la lista del evento.",
      }));
      return {};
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
      if (ticket.current !== id) return {};
      if (result.error !== null) {
        setEstado((prev) => ({
          ...prev,
          fase: "revisando",
          error: result.error,
        }));
        return {};
      }
      const clave = claveEvento(estado.nombreEvento, estado.fechaEvento);
      archivosFallidos.current = [];
      setEstado((prev) => ({
        ...prev,
        fase: "guardado",
        guardados: result.guardados,
        actualizados: result.actualizados,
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
      return {};
    } catch {
      if (ticket.current === id) {
        setEstado((prev) => ({
          ...prev,
          fase: "revisando",
          error:
            "No se pudo subir la lista. Revisa tu conexión e inténtalo de nuevo.",
        }));
      }
      return {};
    } finally {
      guardandoAhora.current = false;
    }
  }, [
    duplicados.length,
    estado.cargandoExistentes,
    estado.fase,
    estado.fechaEvento,
    estado.invitados,
    estado.nombreEvento,
  ]);

  const reiniciar = useCallback(() => {
    if (guardandoAhora.current) return;
    controlador.current?.abort();
    ticket.current += 1;
    existentesTicket.current += 1;
    claveCargada.current = null;
    if (urlFoto.current) URL.revokeObjectURL(urlFoto.current);
    urlFoto.current = null;
    colaArchivos.current = [];
    archivosFallidos.current = [];
    invitadosRef.current = [];
    tipoEscaneoRef.current = "Invitado";
    nombreEventoRef.current = "";
    fechaEventoRef.current = todayKey();
    existentesVisiblesRef.current = [];
    setEstado(estadoInicial());
  }, []);

  const wasOfflineRef = useRef(!online);
  useEffect(() => {
    const reconecto = wasOfflineRef.current && online;
    wasOfflineRef.current = !online;
    if (
      !reconecto ||
      !estado.errorExistentes ||
      estado.cargandoExistentes ||
      estado.fase === "evento" ||
      estado.fase === "guardado"
    ) {
      return;
    }
    const nombre = estado.nombreEvento.trim();
    if (!nombre || !fechaEventoValida(estado.fechaEvento)) return;
    const timer = window.setTimeout(() => {
      void cargarExistentes(nombre, estado.fechaEvento, estado.eventoExistente);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    online,
    estado.errorExistentes,
    estado.cargandoExistentes,
    estado.fase,
    estado.nombreEvento,
    estado.fechaEvento,
    estado.eventoExistente,
    cargarExistentes,
  ]);

  useEffect(
    () => () => {
      controlador.current?.abort();
      if (urlFoto.current) URL.revokeObjectURL(urlFoto.current);
    },
    [],
  );

  return {
    ...estado,
    duplicados,
    online,
    setNombreEvento,
    setFechaEvento,
    setTipoEscaneo,
    continuarAEscaneo,
    abrirEventoExistente,
    agregarMasAlEventoActual,
    editarDatosEvento,
    elegirFotos,
    reintentar,
    cancelarLectura,
    volverDeError,
    actualizarInvitado,
    confirmarDuda,
    eliminarInvitado,
    agregarFilaManual,
    resolverDuplicado,
    subir,
    reiniciar,
  };
}
