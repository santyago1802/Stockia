
import { useCallback, useEffect, useRef, useState } from "react";

import Navbar from "../components/layout/Navbar";
import Footer from "../components/layout/Footer";

import "../styles/lotes.css";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:3000"
).replace(/\/$/, "");

const API = `${API_URL}/api`;

interface Material {
  id_material: number;
  nombre_material: string;
  controla_vencimiento: boolean;
  stock_actual: number;
}

interface ProveedorMaterial {
  id_detalle_proveedor: number;
  id_material: number;
  nombre_material: string;
  id_proveedor: number;
  nombre_proveedor: string;
  stock_general: number;
}

interface Lote {
  id_lote: number;
  id_detalle_proveedor: number;
  id_material: number;
  nombre_material: string;
  nombre_proveedor: string;
  codigo_producto: string;
  tipo_codigo: string;
  fecha_vencimiento: string;
  cantidad_disponible: number;
  estado_vencimiento: string;
  estado_revision?: string;
  disponible?: boolean;
}

interface ResultadoCodigo {
  id_lote: number;
  id_material: number;
  nombre_material: string;
  nombre_proveedor: string;
  codigo_producto: string;
  fecha_vencimiento: string;
  cantidad_disponible: number;
  estado_vencimiento: string;
  disponible: boolean;
  estado_revision?: string;
}

interface BarcodeDetectorResult {
  rawValue: string;
  format: string;
}

interface BarcodeDetectorInstance {
  detect(
    source: HTMLVideoElement
  ): Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
  new(options?: { formats: string[] }): BarcodeDetectorInstance;
}

function Lotes() {
  // ==========================================
  // 1. IDENTIFICAR USUARIO
  // ==========================================

  const usuarioGuardado = localStorage.getItem("usuario");

  const rol = (() => {
    try {
      return usuarioGuardado
        ? JSON.parse(usuarioGuardado).rol
        : "";
    } catch {
      return "";
    }
  })();

  const esCoordinador = rol === "Coordinador";
  const esInstructor = rol === "Instructor";

  const token = localStorage.getItem("token");

  // ==========================================
  // 2. ESTADOS
  // ==========================================

  const [materiales, setMateriales] = useState<Material[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorMaterial[]>([]);
  const [lotes, setLotes] = useState<Lote[]>([]);

  const [materialSeleccionado, setMaterialSeleccionado] =
    useState("");

  const [proveedorSeleccionado, setProveedorSeleccionado] =
    useState("");

  const [codigo, setCodigo] = useState("");
  const [tipoCodigo, setTipoCodigo] = useState("QR");

  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [cantidadLote, setCantidadLote] = useState(1);

  const [busquedaCodigo, setBusquedaCodigo] = useState("");

  const [resultadosCodigo, setResultadosCodigo] =
    useState<ResultadoCodigo[]>([]);

  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [buscando, setBuscando] = useState(false);

  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [mostrarCamara, setMostrarCamara] = useState(false);

  const [mensaje, setMensaje] = useState("");
  const [tipoMensaje, setTipoMensaje] =
    useState<"exito" | "error">("exito");

  // ==========================================
  // 3. REFERENCIAS PARA LA CÁMARA
  // ==========================================

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const escaneandoRef = useRef(false);

  // ==========================================
  // 4. FUNCIONES GENERALES
  // ==========================================

  const mostrarMensaje = (
    texto: string,
    tipo: "exito" | "error"
  ) => {
    setMensaje(texto);
    setTipoMensaje(tipo);
  };

  // ==========================================
  // 5. CARGAR MATERIALES
  // ==========================================

  useEffect(() => {
    const obtenerMateriales = async () => {
      try {
        const respuesta = await fetch(`${API}/materiales`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        const datos = await respuesta.json();

        if (!respuesta.ok) {
          throw new Error(
            datos.mensaje || "No se pudieron cargar los materiales"
          );
        }

        const materialesConVencimiento = datos.filter(
          (material: Material) =>
            material.controla_vencimiento === true
        );

        setMateriales(materialesConVencimiento);
      } catch (error) {
        console.error("Error al cargar materiales:", error);

        mostrarMensaje(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar los materiales",
          "error"
        );
      } finally {
        setCargando(false);
      }
    };

    obtenerMateriales();
  }, [token]);

  // ==========================================
  // 6. SELECCIONAR MATERIAL Y PROVEEDORES
  // ==========================================

  const seleccionarMaterial = async (id: string) => {
    setMaterialSeleccionado(id);
    setProveedorSeleccionado("");
    setProveedores([]);
    setLotes([]);

    if (!id) return;

    try {
      const [respuestaProveedores, respuestaLotes] =
        await Promise.all([
          fetch(`${API}/materiales/${id}/proveedores`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),

          fetch(`${API}/lotes/material/${id}`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),
        ]);

      const datosProveedores = await respuestaProveedores.json();
      const datosLotes = await respuestaLotes.json();

      if (!respuestaProveedores.ok) {
        throw new Error(
          datosProveedores.mensaje ||
          "No se pudieron consultar los proveedores"
        );
      }

      if (!respuestaLotes.ok) {
        throw new Error(
          datosLotes.mensaje ||
          "No se pudieron consultar los lotes"
        );
      }

      setProveedores(
        Array.isArray(datosProveedores)
          ? datosProveedores
          : []
      );

      setLotes(
        Array.isArray(datosLotes.lotes)
          ? datosLotes.lotes
          : []
      );
    } catch (error) {
      console.error("Error al seleccionar material:", error);

      mostrarMensaje(
        error instanceof Error
          ? error.message
          : "No se pudo cargar la información del material",
        "error"
      );
    }
  };

  // ==========================================
  // 7. CALCULAR STOCK DISPONIBLE PARA LOTES
  // ==========================================

  const proveedorActual = proveedores.find(
    (proveedor) =>
      String(proveedor.id_detalle_proveedor) ===
      proveedorSeleccionado
  );

  const cantidadAsignada = proveedorActual
    ? lotes
        .filter(
          (lote) =>
            Number(lote.id_detalle_proveedor) ===
            proveedorActual.id_detalle_proveedor
        )
        .reduce(
          (total, lote) =>
            total + Number(lote.cantidad_disponible || 0),
          0
        )
    : 0;

  const stockRestante = proveedorActual
    ? Number(proveedorActual.stock_general) - cantidadAsignada
    : 0;

  // ==========================================
  // 8. REGISTRAR LOTE
  // ==========================================

  const registrarLote = async () => {
    if (!proveedorActual) {
      mostrarMensaje(
        "Selecciona un proveedor para registrar el lote",
        "error"
      );
      return;
    }

    if (!codigo.trim()) {
      mostrarMensaje(
        "Ingresa el código original del fabricante",
        "error"
      );
      return;
    }

    if (!fechaVencimiento) {
      mostrarMensaje(
        "Selecciona la fecha de vencimiento",
        "error"
      );
      return;
    }

    if (
      !Number.isInteger(cantidadLote) ||
      cantidadLote <= 0
    ) {
      mostrarMensaje(
        "La cantidad del lote debe ser un número entero positivo",
        "error"
      );
      return;
    }

    if (cantidadLote > stockRestante) {
      mostrarMensaje(
        `Solo puedes asignar ${stockRestante} unidades a nuevos lotes`,
        "error"
      );
      return;
    }

    setGuardando(true);

    try {
      const respuesta = await fetch(`${API}/lotes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id_detalle_proveedor:
            proveedorActual.id_detalle_proveedor,
          codigo_producto: codigo.trim(),
          tipo_codigo: tipoCodigo,
          fecha_vencimiento: fechaVencimiento,
          cantidad_disponible: cantidadLote,
        }),
      });

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(
          datos.mensaje || "No se pudo registrar el lote"
        );
      }

      mostrarMensaje(
        datos.mensaje || "Lote registrado correctamente",
        "exito"
      );

      setCodigo("");
      setFechaVencimiento("");
      setCantidadLote(1);
      setMostrarFormulario(false);

      await seleccionarMaterial(materialSeleccionado);
    } catch (error) {
      console.error("Error al registrar lote:", error);

      mostrarMensaje(
        error instanceof Error
          ? error.message
          : "No se pudo registrar el lote",
        "error"
      );
    } finally {
      setGuardando(false);
    }
  };

  // ==========================================
  // 9. BUSCAR LOTE POR CÓDIGO
  // ==========================================

  const buscarPorCodigo = async (codigoBuscado?: string) => {
    const valor = (codigoBuscado ?? busquedaCodigo).trim();

    if (!valor) {
      mostrarMensaje(
        "Ingresa o escanea un código para buscar",
        "error"
      );
      return;
    }

    setBuscando(true);
    setResultadosCodigo([]);

    try {
      const respuesta = await fetch(
        `${API}/lotes/codigo/${encodeURIComponent(valor)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(
          datos.mensaje || "No se pudo consultar el código"
        );
      }

      const resultados: ResultadoCodigo[] =
        Array.isArray(datos.lotes)
          ? datos.lotes
          : [];

      setResultadosCodigo(resultados);

      if (resultados.length === 0) {
        mostrarMensaje(
          "No se encontraron lotes asociados a ese código",
          "error"
        );
      }
    } catch (error) {
      console.error("Error al buscar lote:", error);

      mostrarMensaje(
        error instanceof Error
          ? error.message
          : "No se pudo buscar el lote",
        "error"
      );
    } finally {
      setBuscando(false);
    }
  };

  // ==========================================
  // 10. CÁMARA Y ESCÁNER
  // ==========================================

  const detenerCamara = useCallback(() => {
    escaneandoRef.current = false;

    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.stop();
      });

      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setMostrarCamara(false);
  }, []);

  const iniciarCamara = async () => {
    const Detector = (
      window as unknown as {
        BarcodeDetector?: BarcodeDetectorConstructor;
      }
    ).BarcodeDetector;

    if (!Detector) {
      mostrarMensaje(
        "Este navegador no admite escaneo de códigos con cámara. Puedes ingresar el código manualmente.",
        "error"
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
        },
      });

      streamRef.current = stream;
      setMostrarCamara(true);
      escaneandoRef.current = true;

      // Esperar a que el elemento de video se renderice.
      await new Promise((resolve) =>
        setTimeout(resolve, 150)
      );

      if (!videoRef.current) return;

      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      const detector = new Detector({
        formats: [
          "qr_code",
          "code_128",
          "code_39",
          "ean_13",
          "ean_8",
          "upc_a",
          "upc_e",
          "itf",
        ],
      });

      const analizar = async () => {
        if (
          !escaneandoRef.current ||
          !videoRef.current
        ) {
          return;
        }

        try {
          const resultados = await detector.detect(
            videoRef.current
          );

          if (resultados.length > 0) {
            const codigoDetectado =
              resultados[0].rawValue;

            if (codigoDetectado) {
              setBusquedaCodigo(codigoDetectado);
              detenerCamara();

              await buscarPorCodigo(codigoDetectado);
              return;
            }
          }
        } catch (error) {
          console.error(
            "Error al leer el código:",
            error
          );
        }

        if (escaneandoRef.current) {
          frameRef.current =
            requestAnimationFrame(analizar);
        }
      };

      frameRef.current =
        requestAnimationFrame(analizar);
    } catch (error) {
      console.error("Error al iniciar cámara:", error);

      detenerCamara();

      mostrarMensaje(
        "No se pudo acceder a la cámara. Verifica los permisos del navegador.",
        "error"
      );
    }
  };

  useEffect(() => {
    return () => {
      escaneandoRef.current = false;

      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
      }

      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
    };
  }, []);

  // ==========================================
  // 11. FORMATEAR FECHAS
  // ==========================================

  const formatearFecha = (fecha: string) => {
    if (!fecha) return "No disponible";

    const partes = fecha.slice(0, 10).split("-");

    if (partes.length !== 3) return fecha;

    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  };

  const obtenerEstado = (estado: string) => {
    const valor = (estado || "").toLowerCase();

    if (valor === "vencido") return "Vencido";
    if (valor === "por_vencer") return "Por vencer";

    return "Vigente";
  };

  // ==========================================
  // 12. VISTA
  // ==========================================

  if (cargando) {
    return (
      <div className="pagina-con-footer">
        <Navbar />
        <main className="lotes-contenido">
          <p>Cargando gestión de lotes...</p>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="pagina-con-footer lotes-page">
      <Navbar />

      <main className="lotes-contenido">

        {/* ENCABEZADO */}
        <header className="lotes-encabezado">
          <div>
            <span className="lotes-subtitulo">
              Control de inventario
            </span>

            <h1>Gestión de lotes</h1>

            <p>
              Consulta y administra los lotes de materiales
              con control de vencimiento.
            </p>
          </div>
        </header>

        {/* MENSAJES */}
        {mensaje && (
          <div
            className={`lotes-mensaje ${tipoMensaje}`}
            role="alert"
          >
            <span>{mensaje}</span>

            <button
              type="button"
              onClick={() => setMensaje("")}
              aria-label="Cerrar mensaje"
            >
              ×
            </button>
          </div>
        )}

        {/* ==================================
            VISTA COORDINADOR
        ================================== */}

        {esCoordinador && (
          <section className="lotes-panel">

            <div className="lotes-panel-encabezado">
              <div>
                <h2>Administración de lotes</h2>
                <p>
                  Selecciona un material para consultar
                  sus proveedores y lotes.
                </p>
              </div>

              <span className="lotes-contador">
                {materiales.length} materiales
              </span>
            </div>

            {materiales.length === 0 ? (
              <div className="lotes-vacio">
                No hay materiales con control de vencimiento
                activado.
              </div>
            ) : (
              <>
                <div className="lotes-filtros">
                  <div className="lotes-campo">
                    <label htmlFor="lote-material">
                      Material
                    </label>

                    <select
                      id="lote-material"
                      value={materialSeleccionado}
                      onChange={(event) =>
                        seleccionarMaterial(event.target.value)
                      }
                    >
                      <option value="">
                        Seleccionar material
                      </option>

                      {materiales.map((material) => (
                        <option
                          key={material.id_material}
                          value={material.id_material}
                        >
                          {material.nombre_material}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {materialSeleccionado && (
                  <>
                    <div className="lotes-resumen">
                      <div>
                        <span>Stock general</span>
                        <strong>
                          {proveedores.reduce(
                            (total, proveedor) =>
                              total +
                              Number(proveedor.stock_general),
                            0
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>Lotes registrados</span>
                        <strong>{lotes.length}</strong>
                      </div>
                    </div>

                    <div className="lotes-panel-encabezado lotes-proveedores-titulo">
                      <div>
                        <h3>Proveedores asociados</h3>
                        <p>
                          Selecciona el proveedor al que pertenece
                          el lote.
                        </p>
                      </div>
                    </div>

                    {proveedores.length === 0 ? (
                      <div className="lotes-vacio">
                        Este material no tiene proveedores
                        asociados.
                      </div>
                    ) : (
                      <div className="lotes-proveedores">
                        {proveedores.map((proveedor) => {
                          const asignadas = lotes
                            .filter(
                              (lote) =>
                                Number(lote.id_detalle_proveedor) ===
                                proveedor.id_detalle_proveedor
                            )
                            .reduce(
                              (total, lote) =>
                                total +
                                Number(lote.cantidad_disponible || 0),
                              0
                            );

                          const restante =
                            Number(proveedor.stock_general) -
                            asignadas;

                          return (
                            <button
                              type="button"
                              key={proveedor.id_detalle_proveedor}
                              className={`lotes-proveedor-card ${
                                proveedorSeleccionado ===
                                String(proveedor.id_detalle_proveedor)
                                  ? "seleccionado"
                                  : ""
                              }`}
                              onClick={() => {
                                setProveedorSeleccionado(
                                  String(
                                    proveedor.id_detalle_proveedor
                                  )
                                );
                                setMostrarFormulario(false);
                              }}
                            >
                              <strong>
                                {proveedor.nombre_proveedor}
                              </strong>

                              <span>
                                Stock general:{" "}
                                {proveedor.stock_general}
                              </span>

                              <span>
                                Asignado a lotes: {asignadas}
                              </span>

                              <span>
                                Disponible para asignar: {restante}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {proveedorActual && (
                      <div className="lotes-registro">
                        <div className="lotes-panel-encabezado">
                          <div>
                            <h3>
                              {proveedorActual.nombre_proveedor}
                            </h3>

                            <p>
                              Registro de lote asociado al proveedor.
                            </p>
                          </div>

                          <button
                            type="button"
                            className="lotes-btn-principal"
                            onClick={() =>
                              setMostrarFormulario(!mostrarFormulario)
                            }
                            disabled={stockRestante <= 0}
                          >
                            {mostrarFormulario
                              ? "Cerrar formulario"
                              : "+ Registrar lote"}
                          </button>
                        </div>

                        {mostrarFormulario && (
                          <div className="lotes-formulario">

                            <div className="lotes-campo">
                              <label htmlFor="codigo-lote">
                                Código original del fabricante
                              </label>

                              <input
                                id="codigo-lote"
                                type="text"
                                maxLength={150}
                                placeholder="Escanea o escribe el código"
                                value={codigo}
                                onChange={(event) =>
                                  setCodigo(event.target.value)
                                }
                              />

                              <small>
                                No se genera un código nuevo.
                                Registra el código impreso en el producto.
                              </small>
                            </div>

                            <div className="lotes-campo">
                              <label htmlFor="tipo-codigo">
                                Tipo de código
                              </label>

                              <select
                                id="tipo-codigo"
                                value={tipoCodigo}
                                onChange={(event) =>
                                  setTipoCodigo(event.target.value)
                                }
                              >
                                <option value="QR">Código QR</option>
                                <option value="barras">
                                  Código de barras
                                </option>
                              </select>
                            </div>

                            <div className="lotes-campo">
                              <label htmlFor="fecha-vencimiento">
                                Fecha de vencimiento
                              </label>

                              <input
                                id="fecha-vencimiento"
                                type="date"
                                value={fechaVencimiento}
                                onChange={(event) =>
                                  setFechaVencimiento(event.target.value)
                                }
                              />
                            </div>

                            <div className="lotes-campo">
                              <label htmlFor="cantidad-lote">
                                Cantidad del lote
                              </label>

                              <input
                                id="cantidad-lote"
                                type="number"
                                min="1"
                                max={stockRestante}
                                value={cantidadLote}
                                onChange={(event) =>
                                  setCantidadLote(
                                    Number(event.target.value)
                                  )
                                }
                              />
                            </div>

                            <div className="lotes-stock-disponible">
                              <span>
                                Stock disponible para asignar
                              </span>

                              <strong>{stockRestante} unidades</strong>
                            </div>

                            <button
                              type="button"
                              className="lotes-btn-principal lotes-btn-guardar"
                              onClick={registrarLote}
                              disabled={guardando || stockRestante <= 0}
                            >
                              {guardando
                                ? "Registrando..."
                                : "Guardar lote"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* TABLA DE LOTES */}
                    <div className="lotes-listado">
                      <h3>Lotes registrados</h3>

                      {lotes.length === 0 ? (
                        <div className="lotes-vacio">
                          Este material todavía no tiene lotes
                          registrados.
                        </div>
                      ) : (
                        <div className="lotes-tabla-contenedor">
                          <table className="lotes-tabla">
                            <thead>
                              <tr>
                                <th>Código original</th>
                                <th>Proveedor</th>
                                <th>Vencimiento</th>
                                <th>Cantidad</th>
                                <th>Estado</th>
                              </tr>
                            </thead>

                            <tbody>
                              {lotes.map((lote) => (
                                <tr key={lote.id_lote}>
                                  <td>
                                    <strong>
                                      {lote.codigo_producto}
                                    </strong>

                                    <small>
                                      {lote.tipo_codigo}
                                    </small>
                                  </td>

                                  <td>
                                    {lote.nombre_proveedor || "No disponible"}
                                  </td>

                                  <td>
                                    {formatearFecha(
                                      lote.fecha_vencimiento
                                    )}
                                  </td>

                                  <td>
                                    {lote.cantidad_disponible}
                                  </td>

                                  <td>
                                    <span
                                      className={`lotes-estado ${
                                        lote.estado_vencimiento === "vencido"
                                          ? "vencido"
                                          : lote.estado_vencimiento === "por_vencer"
                                            ? "por-vencer"
                                            : "vigente"
                                      }`}
                                    >
                                      {obtenerEstado(
                                        lote.estado_vencimiento
                                      )}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        )}

        {/* ==================================
            VISTA INSTRUCTOR
        ================================== */}

        {esInstructor && (
          <section className="lotes-panel">

            <div className="lotes-panel-encabezado">
              <div>
                <h2>Consultar lote por código</h2>

                <p>
                  Escanea el código original del fabricante
                  para identificar el lote del material.
                </p>
              </div>
            </div>

            <div className="lotes-buscador">
              <label htmlFor="buscar-codigo-lote">
                Código QR o de barras
              </label>

              <div className="lotes-buscador-fila">
                <input
                  id="buscar-codigo-lote"
                  type="text"
                  placeholder="Escribe o escanea el código..."
                  value={busquedaCodigo}
                  onChange={(event) =>
                    setBusquedaCodigo(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      buscarPorCodigo();
                    }
                  }}
                />

                <button
                  type="button"
                  className="lotes-btn-principal"
                  onClick={() => buscarPorCodigo()}
                  disabled={buscando}
                >
                  {buscando ? "Buscando..." : "Buscar"}
                </button>

                <button
                  type="button"
                  className="lotes-btn-secundario"
                  onClick={iniciarCamara}
                >
                  Abrir cámara
                </button>
              </div>
            </div>

            {mostrarCamara && (
              <div className="lotes-camara">
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                />

                <p>
                  Ubica el código original dentro del recuadro
                  de la cámara.
                </p>

                <button
                  type="button"
                  className="lotes-btn-secundario"
                  onClick={detenerCamara}
                >
                  Cerrar cámara
                </button>
              </div>
            )}

            {/* RESULTADOS DE LA BÚSQUEDA */}
            {resultadosCodigo.length > 0 && (
              <div className="lotes-resultados">

                <div className="lotes-panel-encabezado">
                  <div>
                    <h3>Resultados encontrados</h3>

                    <p>
                      Se encontraron {resultadosCodigo.length}{" "}
                      {resultadosCodigo.length === 1
                        ? "coincidencia"
                        : "coincidencias"}.
                    </p>
                  </div>
                </div>

                {resultadosCodigo.length > 1 && (
                  <div className="lotes-aviso">
                    El código está asociado a varios lotes.
                    Revisa cada resultado antes de seleccionar
                    el lote correspondiente.
                  </div>
                )}

                <div className="lotes-resultados-grid">
                  {resultadosCodigo.map((resultado, indice) => (
                    <article
                      className="lotes-resultado-card"
                      key={`${resultado.id_lote}-${indice}`}
                    >
                      <div className="lotes-resultado-encabezado">
                        <span>
                          Lote #{resultado.id_lote}
                        </span>

                        <span
                          className={`lotes-estado ${
                            resultado.estado_vencimiento === "vencido"
                              ? "vencido"
                              : resultado.estado_vencimiento === "por_vencer"
                                ? "por-vencer"
                                : "vigente"
                          }`}
                        >
                          {obtenerEstado(
                            resultado.estado_vencimiento
                          )}
                        </span>
                      </div>

                      <h3>
                        {resultado.nombre_material}
                      </h3>

                      <p>
                        <strong>Proveedor:</strong>{" "}
                        {resultado.nombre_proveedor || "No disponible"}
                      </p>

                      <p>
                        <strong>Código:</strong>{" "}
                        {resultado.codigo_producto}
                      </p>

                      <p>
                        <strong>Vencimiento:</strong>{" "}
                        {formatearFecha(
                          resultado.fecha_vencimiento
                        )}
                      </p>

                      <p>
                        <strong>Disponible:</strong>{" "}
                        {resultado.cantidad_disponible} unidades
                      </p>

                      <div
                        className={`lotes-disponibilidad ${
                          resultado.disponible
                            ? "habilitado"
                            : "bloqueado"
                        }`}
                      >
                        {resultado.disponible
                          ? "Lote disponible para consulta"
                          : "Lote bloqueado. No se puede retirar."}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {!esCoordinador && !esInstructor && (
          <div className="lotes-vacio">
            No tienes permisos para acceder a esta sección.
          </div>
        )}

      </main>

      {/* MODAL DE MENSAJES */}
      {mensaje && (
        <div className="lotes-mensaje-overlay">
          <div className={`lotes-mensaje-modal ${tipoMensaje}`}>
            <div className="lotes-mensaje-icono">
              {tipoMensaje === "exito" ? "✓" : "!"}
            </div>

            <h2>
              {tipoMensaje === "exito"
                ? "¡Operación exitosa!"
                : "Ocurrió un error"}
            </h2>

            <p>{mensaje}</p>

            <button
              type="button"
              className="lotes-btn-principal"
              onClick={() => setMensaje("")}
            >
              Aceptar
            </button>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

export default Lotes;
