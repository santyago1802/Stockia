import { useEffect, useRef, useState } from "react";
import Card from "../components/ui/Card";
import Navbar from "../components/layout/Navbar";
import Footer from "../components/layout/Footer";
import { exportarAExcel } from "../utils/exportacion_excel";
import "../styles/productos.css";
import "../styles/formularios.css";
import "../styles/modales.css";
import "../styles/lotes.css";
import "../styles/series.css";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:3000"
).replace(/\/$/, "");

interface Material {
  id_material: number;
  nombre_material: string;
  descripcion_material: string;
  id_categoria: number;
  nombre_categoria: string;
  stock_actual: number;
  stock_minimo: number;
  stock_maximo: number | null;
  controla_vencimiento: boolean;
  controla_serie: boolean;
  unidad_medida: string;
  estado_producto: "activo" | "inactivo" | "retirado";
  tipo_material: "consumible" | "retornable" | null;
  ficha_tecnica: string | null;
  nivel_obsolescencia: "vigente" | "bajo" | "medio" | "alto" | "obsoleto";
  ubicacion_fisica: string | null;
  pasillo_seccion: string | null;
}

const normalizarMateriales = (datos: unknown): Material[] => {
  if (!Array.isArray(datos)) return [];

  return datos.map((material) => ({
    ...material,
    stock_actual: Number(material.stock_actual ?? 0),
    stock_minimo: Number(material.stock_minimo ?? 0),
    stock_maximo:
      material.stock_maximo === null || material.stock_maximo === undefined
        ? null
        : Number(material.stock_maximo),
  }));
};

const formatearCantidad = (valor: number | string | null | undefined): string => {
  const numero = Number(valor ?? 0);

  if (!Number.isFinite(numero)) return "0";

  return new Intl.NumberFormat("es-CO", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(numero);
};

interface Categoria {
  id_categoria: number;
  nombre_categoria: string;
}

interface Proveedor {
  id_proveedor: number;
  nombre_proveedor: string;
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
  id_material: number;
  nombre_material: string;
  nombre_proveedor: string;
  codigo_producto: string;
  tipo_codigo: string;
  fecha_vencimiento: string;
  cantidad_disponible: number;
  estado_revision: string;
  estado_vencimiento: string;
  disponible_para_solicitud: boolean;
}

interface Serie {
  id_serie: number;
  id_material: number;
  id_detalle_proveedor: number;
  nombre_material?: string;
  nombre_proveedor?: string;
  numero_serie: string;
  codigo_producto: string;
  tipo_codigo: string;
  estado: "disponible" | "prestado" | "mantenimiento" | "baja" | string;
  estado_fisico: "bueno" | "regular" | "danado" | "inservible";
  observaciones: string | null;
  fecha_registro: string;
}

interface BarcodeDetectorResult {
  rawValue: string;
  format: string;
}

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
  new(options?: { formats: string[] }): BarcodeDetectorInstance;
}

const normalizarTipoCodigo = (tipo: unknown): "QR" | "barras" => {
  const valor = String(tipo ?? "").trim().toLowerCase();

  if (valor === "qr" || valor.includes("código qr") || valor.includes("codigo qr")) {
    return "QR";
  }

  if (
    valor === "barras" ||
    valor.includes("barra") ||
    valor.includes("barcode") ||
    valor.includes("bar-code")
  ) {
    return "barras";
  }

  // Si el servidor devuelve un valor inesperado, no asumir QR.
  return "barras";
};

const etiquetaEstadoSerie = (estado: string) => {
  switch (String(estado || "").trim().toLowerCase()) {
    case "disponible":
      return "Disponible";
    case "prestado":
      return "Prestada";
    case "mantenimiento":
      return "En mantenimiento";
    case "baja":
      return "Fuera de servicio";
    default:
      return estado || "Sin estado";
  }
};

function Productos() {
  // ==========================================
  // 1. ESTADOS
  // ==========================================

  const [materiales, setMateriales] = useState<Material[]>([]);
  const [cargando, setCargando] = useState(true);

  // Filtros
  const [busqueda, setBusqueda] = useState("");
  const [categoriaSeleccionada, setCategoriaSeleccionada] =
    useState<number | "todas">("todas");
  const [disponibilidad, setDisponibilidad] = useState("todas");
  const [estadoStock, setEstadoStock] = useState("todos");
  const [ordenamiento, setOrdenamiento] = useState("az");

  // Préstamos
  const [cantidad, setCantidad] = useState(1);
  const [materialSeleccionado, setMaterialSeleccionado] =
    useState<Material | null>(null);
  const [confirmarPrestamo, setConfirmarPrestamo] = useState(false);
  const [codigoEscaneado, setCodigoEscaneado] = useState("");
  const [lotesEncontrados, setLotesEncontrados] = useState<Lote[]>([]);
  const [loteSeleccionado, setLoteSeleccionado] = useState<Lote | null>(null);
  const [buscandoLote, setBuscandoLote] = useState(false);
  const [tipoCodigoSolicitud, setTipoCodigoSolicitud] = useState("QR");
  const [mostrarCamaraCodigo, setMostrarCamaraCodigo] = useState(false);
  const [contextoCamara, setContextoCamara] = useState<"registro" | "solicitud" | "serie" | "nuevaSerie" | null>(null);
  const videoCodigoRef = useRef<HTMLVideoElement>(null);
  const streamCodigoRef = useRef<MediaStream | null>(null);
  const frameCodigoRef = useRef<number | null>(null);
  const escaneandoCodigoRef = useRef(false);

  // Series disponibles para solicitar herramientas
  const [seriesDisponiblesSolicitud, setSeriesDisponiblesSolicitud] = useState<Serie[]>([]);
  const [seriesSeleccionadas, setSeriesSeleccionadas] = useState<Serie[]>([]);
  const [cargandoSeriesSolicitud, setCargandoSeriesSolicitud] = useState(false);

  // Administración de lotes (Coordinador)
  const [materialLotesSeleccionado, setMaterialLotesSeleccionado] =
    useState<Material | null>(null);
  const [lotesMaterial, setLotesMaterial] = useState<Lote[]>([]);
  const [proveedoresMaterial, setProveedoresMaterial] =
    useState<ProveedorMaterial[]>([]);
  const [cargandoLotes, setCargandoLotes] = useState(false);
  const [guardandoLote, setGuardandoLote] = useState(false);
  const [entradaInicialLote, setEntradaInicialLote] = useState(false);
  const [nuevoLote, setNuevoLote] = useState({
    id_detalle_proveedor: "",
    codigo_producto: "",
    tipo_codigo: "QR",
    fecha_vencimiento: "",
    cantidad_disponible: 1,
  });

  // Mensajes
  const [mensaje, setMensaje] = useState("");
  const [tipoMensaje, setTipoMensaje] =
    useState<"exito" | "error">("exito");

  // Registro y edición
  const [mostrarRegistro, setMostrarRegistro] = useState(false);
  const [materialEditando, setMaterialEditando] =
    useState<Material | null>(null);
  // Administración de números de serie dentro del modal de edición
  const [seriesMaterial, setSeriesMaterial] = useState<Serie[]>([]);
  const [cargandoSeries, setCargandoSeries] = useState(false);
  const [guardandoSerieId, setGuardandoSerieId] = useState<number | null>(null);
  const [proveedoresSeries, setProveedoresSeries] = useState<ProveedorMaterial[]>([]);
  const [cargandoProveedoresSeries, setCargandoProveedoresSeries] = useState(false);
  const [mostrarFormularioNuevaSerie, setMostrarFormularioNuevaSerie] = useState(false);
  const [guardandoNuevaSerie, setGuardandoNuevaSerie] = useState(false);
  const [nuevaSerie, setNuevaSerie] = useState({
    id_detalle_proveedor: "",
    numero_serie: "",
    codigo_producto: "",
    tipo_codigo: "QR",
    observaciones: "",
  });

  // Categorías y proveedores
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);

  // Salida directa de consumibles
  const [mostrarSalidaConsumible, setMostrarSalidaConsumible] = useState(false);
  const [materialSalida, setMaterialSalida] = useState<Material | null>(null);
  const [proveedoresSalida, setProveedoresSalida] = useState<ProveedorMaterial[]>([]);
  const [detalleProveedorSalida, setDetalleProveedorSalida] = useState("");
  const [cantidadSalida, setCantidadSalida] = useState("1");
  const [observacionSalida, setObservacionSalida] = useState("");
  const [cargandoProveedoresSalida, setCargandoProveedoresSalida] = useState(false);
  const [guardandoSalida, setGuardandoSalida] = useState(false);

  // Formulario de nuevo material
  const [nuevoMaterial, setNuevoMaterial] = useState({
    nombre_material: "",
    descripcion_material: "",
    id_categoria: "",
    id_proveedor: "",
    stock_minimo: 0,
    stock_maximo: "",
    cantidad: 0,
    controla_vencimiento: false,
    controla_serie: false,
    unidad_medida: "unidad",
    estado_producto: "activo" as "activo" | "inactivo" | "retirado",
    ficha_tecnica: "",
    nivel_obsolescencia: "vigente" as "vigente" | "bajo" | "medio" | "alto" | "obsoleto",
    ubicacion_fisica: "",
    pasillo_seccion: "",
  });

  // ==========================================
  // 2. OBTENER MATERIALES
  // ==========================================

  useEffect(() => {
    const obtenerMateriales = async () => {
      try {
        const token = localStorage.getItem("token");

        const respuesta = await fetch(
          `${API_URL}/api/materiales`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!respuesta.ok) {
          throw new Error("No se pudieron obtener los materiales");
        }

        const datos = await respuesta.json();
        setMateriales(normalizarMateriales(datos));
      } catch (error) {
        console.error("Error al obtener materiales:", error);
      } finally {
        setCargando(false);
      }
    };

    obtenerMateriales();
  }, []);

  // ==========================================
  // 3. OBTENER CATEGORÍAS Y PROVEEDORES
  // ==========================================

  useEffect(() => {
    const obtenerDatosFormulario = async () => {
      try {
        const token = localStorage.getItem("token");

        const respuestaCategorias = await fetch(
          `${API_URL}/api/categorias`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!respuestaCategorias.ok) {
          throw new Error("No se pudieron obtener las categorías");
        }

        const datosCategorias = await respuestaCategorias.json();
        setCategorias(datosCategorias);

        const respuestaProveedores = await fetch(
          `${API_URL}/api/proveedores`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!respuestaProveedores.ok) {
          throw new Error("No se pudieron obtener los proveedores");
        }

        const datosProveedores = await respuestaProveedores.json();
        setProveedores(datosProveedores);
      } catch (error) {
        console.error(
          "Error al obtener categorías y proveedores:",
          error
        );
      }
    };

    obtenerDatosFormulario();
  }, []);

  // ==========================================
  // CONSULTAR SERIES DISPONIBLES PARA PRÉSTAMO
  // ==========================================

  useEffect(() => {
    const obtenerSeriesDisponibles = async () => {
      if (!materialSeleccionado?.controla_serie) {
        setSeriesDisponiblesSolicitud([]);
        setSeriesSeleccionadas([]);
        setCargandoSeriesSolicitud(false);
        return;
      }

      try {
        setCargandoSeriesSolicitud(true);
        setSeriesDisponiblesSolicitud([]);
        setSeriesSeleccionadas([]);

        const token = localStorage.getItem("token");
        const respuesta = await fetch(
          `${API_URL}/api/series/material/${materialSeleccionado.id_material}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const datos = await respuesta.json();
        if (!respuesta.ok) {
          throw new Error(datos.mensaje || "No se pudieron consultar las series");
        }

        const series: Serie[] = Array.isArray(datos.series) ? datos.series : [];
        setSeriesDisponiblesSolicitud(
          series.filter(
            (serie) => String(serie.estado).trim().toLowerCase() === "disponible"
          )
        );
      } catch (error) {
        console.error("Error al consultar series disponibles:", error);
        setMensaje(
          error instanceof Error
            ? error.message
            : "No se pudieron consultar las series disponibles"
        );
        setTipoMensaje("error");
      } finally {
        setCargandoSeriesSolicitud(false);
      }
    };

    void obtenerSeriesDisponibles();
  }, [materialSeleccionado?.id_material, materialSeleccionado?.controla_serie]);

  // ==========================================
  // 4. SOLICITAR MATERIAL
  // ==========================================

  const buscarLotePorCodigo = async () => {
    const codigo = codigoEscaneado.trim();

    if (!codigo || !materialSeleccionado) {
      setMensaje("Escanea o escribe el código original del producto");
      setTipoMensaje("error");
      return;
    }

    try {
      setBuscandoLote(true);
      setLotesEncontrados([]);
      setLoteSeleccionado(null);

      const token = localStorage.getItem("token");
      const respuesta = await fetch(
        `${API_URL}/api/lotes/codigo/${encodeURIComponent(codigo)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudieron consultar los lotes");
      }

      const lotesRecibidos: Lote[] = Array.isArray(datos.lotes)
        ? datos.lotes
        : [];

      const lotesDelMaterial = lotesRecibidos.filter(
        (lote) => Number(lote.id_material) === materialSeleccionado.id_material
      );
      const lotesDisponibles = lotesDelMaterial.filter(
        (lote) => lote.disponible_para_solicitud === true &&
          Number(lote.cantidad_disponible) > 0
      );

      if (lotesDisponibles.length === 0) {
        setMensaje(
          lotesDelMaterial.length > 0
            ? "El código corresponde a lotes vencidos, bloqueados o sin existencias."
            : "No se encontró un lote disponible de este material con ese código."
        );
        setTipoMensaje("error");
        return;
      }

      setLotesEncontrados(lotesDisponibles);
      if (lotesDisponibles.length === 1) {
        setLoteSeleccionado(lotesDisponibles[0]);
      }
    } catch (error) {
      setMensaje(
        error instanceof Error ? error.message : "Error al buscar el lote"
      );
      setTipoMensaje("error");
    } finally {
      setBuscandoLote(false);
    }
  };

  const solicitarMaterial = async () => {
    if (!materialSeleccionado) return;

    if (materialSeleccionado.controla_vencimiento && !loteSeleccionado) {
      setMensaje("Debes identificar y seleccionar un lote disponible");
      setTipoMensaje("error");
      return;
    }

    if (materialSeleccionado.controla_serie && seriesSeleccionadas.length === 0) {
      setMensaje("Debes seleccionar al menos una herramienta");
      setTipoMensaje("error");
      return;
    }

    if (materialSeleccionado.controla_serie && cantidad !== seriesSeleccionadas.length) {
      setMensaje("La cantidad debe coincidir con las herramientas seleccionadas");
      setTipoMensaje("error");
      return;
    }

    if (
      loteSeleccionado &&
      cantidad > Number(loteSeleccionado.cantidad_disponible)
    ) {
      setMensaje("La cantidad supera las unidades disponibles en el lote");
      setTipoMensaje("error");
      return;
    }

    const usuarioGuardado = localStorage.getItem("usuario");

    if (!usuarioGuardado) {
      setMensaje("Debes iniciar sesión");
      setTipoMensaje("error");
      return;
    }

    try {
      const usuario = JSON.parse(usuarioGuardado);
      const token = localStorage.getItem("token");

      const respuesta = await fetch(
        `${API_URL}/api/prestamos`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            id_usuario: usuario.id_usuario,
            id_material: materialSeleccionado.id_material,
            cantidad: cantidad,
            ...(loteSeleccionado ? { id_lote: loteSeleccionado.id_lote } : {}),
            ...(seriesSeleccionadas.length > 0 ? { ids_series: seriesSeleccionadas.map((serie) => serie.id_serie) } : {}),
          }),
        }
      );

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        setMensaje(datos.mensaje || "No se pudo registrar el préstamo");
        setTipoMensaje("error");
        return;
      }

      setMensaje("Préstamo registrado correctamente");
      setTipoMensaje("exito");
      setSeriesSeleccionadas([]);
      setCantidad(1);

      // Actualizar materiales
      const respuestaMateriales = await fetch(
        `${API_URL}/api/materiales`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (respuestaMateriales.ok) {
        const nuevosDatos = await respuestaMateriales.json();
        setMateriales(normalizarMateriales(nuevosDatos));
      }
    } catch (error) {
      console.error("Error al solicitar material:", error);
      setMensaje("No se pudo registrar el préstamo");
      setTipoMensaje("error");
    }
  };

  // ==========================================
  // SALIDA DIRECTA DE CONSUMIBLES
  // ==========================================

  const abrirSalidaConsumible = async () => {
    setMaterialSalida(null);
    setProveedoresSalida([]);
    setDetalleProveedorSalida("");
    setCantidadSalida("1");
    setObservacionSalida("");
    setMostrarSalidaConsumible(true);
  };

  const seleccionarMaterialSalida = async (idMaterial: string) => {
    const material = materiales.find(
      (item) => item.id_material === Number(idMaterial)
    ) || null;

    setMaterialSalida(material);
    setProveedoresSalida([]);
    setDetalleProveedorSalida("");

    if (!material) return;

    try {
      setCargandoProveedoresSalida(true);
      const token = localStorage.getItem("token");
      const respuesta = await fetch(
        `${API_URL}/api/materiales/${material.id_material}/proveedores`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudieron consultar los proveedores");
      }
      const lista: ProveedorMaterial[] = Array.isArray(datos)
        ? datos
        : Array.isArray(datos.proveedores) ? datos.proveedores : [];
      setProveedoresSalida(lista);
      if (lista.length === 1) {
        setDetalleProveedorSalida(String(lista[0].id_detalle_proveedor));
      }
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "Error al cargar proveedores");
      setTipoMensaje("error");
    } finally {
      setCargandoProveedoresSalida(false);
    }
  };

  const registrarSalidaConsumible = async () => {
    if (!materialSalida) {
      setMensaje("Selecciona un material consumible.");
      setTipoMensaje("error");
      return;
    }

    const cantidadNumerica = Number(cantidadSalida);
    if (!/^\d+(?:\.\d{1,3})?$/.test(cantidadSalida.trim()) ||
        !Number.isFinite(cantidadNumerica) || cantidadNumerica <= 0) {
      setMensaje("La cantidad debe ser mayor que cero y tener máximo 3 decimales.");
      setTipoMensaje("error");
      return;
    }

    if (!detalleProveedorSalida) {
      setMensaje("Selecciona el proveedor del inventario.");
      setTipoMensaje("error");
      return;
    }

    const proveedor = proveedoresSalida.find(
      (item) => item.id_detalle_proveedor === Number(detalleProveedorSalida)
    );
    if (!proveedor || cantidadNumerica > Number(proveedor.stock_general)) {
      setMensaje("La cantidad supera las existencias disponibles del proveedor.");
      setTipoMensaje("error");
      return;
    }

    if (!observacionSalida.trim()) {
      setMensaje("Describe el motivo o destino del consumo.");
      setTipoMensaje("error");
      return;
    }

    try {
      setGuardandoSalida(true);
      const token = localStorage.getItem("token");
      const respuesta = await fetch(`${API_URL}/api/movimientos/salida-consumible`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id_material: materialSalida.id_material,
          id_detalle_proveedor: Number(detalleProveedorSalida),
          cantidad: cantidadNumerica,
          observacion: observacionSalida.trim(),
        }),
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo registrar la salida");
      }

      const respuestaMateriales = await fetch(`${API_URL}/api/materiales`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (respuestaMateriales.ok) {
        setMateriales(normalizarMateriales(await respuestaMateriales.json()));
      }

      setMostrarSalidaConsumible(false);
      setMensaje("Salida de consumible registrada correctamente.");
      setTipoMensaje("exito");
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo registrar la salida");
      setTipoMensaje("error");
    } finally {
      setGuardandoSalida(false);
    }
  };

  // ==========================================
  // 5. REGISTRAR MATERIAL
  // ==========================================

  const registrarMaterial = async () => {
    try {
      const token = localStorage.getItem("token");
      const respuesta = await fetch(`${API_URL}/api/materiales`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nombre_material: nuevoMaterial.nombre_material,
          descripcion_material: nuevoMaterial.descripcion_material,
          id_categoria: Number(nuevoMaterial.id_categoria),
          id_proveedor: Number(nuevoMaterial.id_proveedor),
          stock_minimo: nuevoMaterial.stock_minimo,
          stock_maximo: nuevoMaterial.stock_maximo === "" ? null : Number(nuevoMaterial.stock_maximo),
          cantidad: nuevoMaterial.cantidad,
          unidad_medida: nuevoMaterial.unidad_medida,
          controla_vencimiento: nuevoMaterial.controla_vencimiento,
          controla_serie: nuevoMaterial.controla_serie,
          estado_producto: nuevoMaterial.estado_producto,
          ficha_tecnica: nuevoMaterial.ficha_tecnica,
          nivel_obsolescencia: nuevoMaterial.nivel_obsolescencia,
          ubicacion_fisica: nuevoMaterial.ubicacion_fisica,
          pasillo_seccion: nuevoMaterial.pasillo_seccion,
        }),
      });

      const datos = await respuesta.json();
      if (!respuesta.ok) {
        setMensaje(datos.mensaje || "No se pudo registrar el material");
        setTipoMensaje("error");
        return;
      }

      setMensaje("Material registrado correctamente");
      setTipoMensaje("exito");
      setMostrarRegistro(false);

      // Si controla vencimiento, abrir inmediatamente el primer lote.
      // La cantidad inicial del material no se suma aquí: entrará mediante
      // el movimiento vinculado al lote para evitar duplicar existencias.
      if (nuevoMaterial.controla_vencimiento) {
        const materialParaLotes: Material = {
          id_material: Number(datos.id_material),
          nombre_material: nuevoMaterial.nombre_material,
          descripcion_material: nuevoMaterial.descripcion_material || "",
          id_categoria: Number(nuevoMaterial.id_categoria),
          nombre_categoria: "",
          stock_actual: 0,
          stock_minimo: Number(nuevoMaterial.stock_minimo || 0),
          stock_maximo: nuevoMaterial.stock_maximo === "" ? null : Number(nuevoMaterial.stock_maximo),
          controla_vencimiento: true,
          controla_serie: false,
          unidad_medida: nuevoMaterial.unidad_medida,
          estado_producto: nuevoMaterial.estado_producto,
          tipo_material: null,
          ficha_tecnica: nuevoMaterial.ficha_tecnica || null,
          nivel_obsolescencia: nuevoMaterial.nivel_obsolescencia,
          ubicacion_fisica: nuevoMaterial.ubicacion_fisica || null,
          pasillo_seccion: nuevoMaterial.pasillo_seccion || null,
        };

        setEntradaInicialLote(true);
        setMaterialLotesSeleccionado(materialParaLotes);
        setLotesMaterial([]);
        setNuevoLote({
          id_detalle_proveedor: String(datos.id_detalle_proveedor || ""),
          codigo_producto: "",
          tipo_codigo: "QR",
          fecha_vencimiento: "",
          cantidad_disponible: Number(nuevoMaterial.cantidad || 1),
        });
        void cargarDatosLotes(materialParaLotes);
      } else {
        setEntradaInicialLote(false);
      }

      setNuevoMaterial({
        nombre_material: "",
        descripcion_material: "",
        id_categoria: "",
        id_proveedor: "",
        stock_minimo: 0,
        stock_maximo: "",
        cantidad: 0,
        controla_vencimiento: false,
        controla_serie: false,
        unidad_medida: "unidad",
        estado_producto: "activo",
        ficha_tecnica: "",
        nivel_obsolescencia: "vigente",
        ubicacion_fisica: "",
        pasillo_seccion: "",
      });

      const respuestaMateriales = await fetch(`${API_URL}/api/materiales`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (respuestaMateriales.ok) {
        setMateriales(normalizarMateriales(await respuestaMateriales.json()));
      }
    } catch (error) {
      console.error("Error al registrar material:", error);
      setMensaje("No se pudo registrar el material");
      setTipoMensaje("error");
    }
  };

  const editarMaterial = async () => {
    if (!materialEditando) return;

    try {
      const token = localStorage.getItem("token");
      const respuesta = await fetch(
        `${API_URL}/api/materiales/${materialEditando.id_material}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            nombre_material: materialEditando.nombre_material,
            descripcion_material: materialEditando.descripcion_material,
            id_categoria: materialEditando.id_categoria,
            unidad_medida: materialEditando.unidad_medida,
            stock_minimo: materialEditando.stock_minimo,
            stock_maximo: materialEditando.stock_maximo == null ? null : Number(materialEditando.stock_maximo),
            controla_vencimiento: materialEditando.controla_vencimiento,
            controla_serie: materialEditando.controla_serie ?? false,
            estado_producto: materialEditando.estado_producto ?? "activo",
            ficha_tecnica: materialEditando.ficha_tecnica ?? "",
            nivel_obsolescencia: materialEditando.nivel_obsolescencia ?? "vigente",
            ubicacion_fisica: materialEditando.ubicacion_fisica ?? "",
            pasillo_seccion: materialEditando.pasillo_seccion ?? "",
          }),
        }
      );

      const datos = await respuesta.json();
      if (!respuesta.ok) {
        setMensaje(datos.mensaje || "No se pudo actualizar el material");
        setTipoMensaje("error");
        return;
      }

      setMensaje("Material actualizado correctamente");
      setTipoMensaje("exito");
      setMaterialEditando(null);

      const respuestaMateriales = await fetch(`${API_URL}/api/materiales`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (respuestaMateriales.ok) {
        setMateriales(normalizarMateriales(await respuestaMateriales.json()));
      }
    } catch (error) {
      console.error("Error al editar material:", error);
      setMensaje("No se pudo actualizar el material");
      setTipoMensaje("error");
    }
  };

  // ADMINISTRAR SERIES DESDE EDICIÓN DE MATERIAL
  // ==========================================

  useEffect(() => {
    const cargarSeries = async () => {
      if (!materialEditando?.controla_serie) {
        setSeriesMaterial([]);
        return;
      }

      try {
        setCargandoSeries(true);
        const token = localStorage.getItem("token");
        const respuesta = await fetch(
          `${API_URL}/api/series/material/${materialEditando.id_material}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const datos = await respuesta.json();
        if (!respuesta.ok) {
          throw new Error(datos.mensaje || "No se pudieron consultar las series");
        }

        const seriesRecibidas: Serie[] = Array.isArray(datos.series)
          ? datos.series
          : [];

        setSeriesMaterial(
          seriesRecibidas.map((serie) => ({
            ...serie,
            tipo_codigo: normalizarTipoCodigo(serie.tipo_codigo),
          }))
        );
      } catch (error) {
        console.error("Error al consultar series:", error);
        setMensaje(
          error instanceof Error ? error.message : "No se pudieron consultar las series"
        );
        setTipoMensaje("error");
        setSeriesMaterial([]);
      } finally {
        setCargandoSeries(false);
      }
    };

    void cargarSeries();
  }, [materialEditando?.id_material, materialEditando?.controla_serie]);

  // ==========================================
  // CONSULTAR PROVEEDORES DEL MATERIAL PARA SERIES
  // ==========================================

  useEffect(() => {
    const cargarProveedoresSeries = async () => {
      if (!materialEditando?.controla_serie) {
        setProveedoresSeries([]);
        return;
      }

      try {
        setCargandoProveedoresSeries(true);
        const token = localStorage.getItem("token");
        const respuesta = await fetch(
          `${API_URL}/api/materiales/${materialEditando.id_material}/proveedores`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const datos = await respuesta.json();

        if (!respuesta.ok) {
          throw new Error(
            datos.mensaje || "No se pudieron consultar los proveedores del material"
          );
        }

        const proveedoresRecibidos = Array.isArray(datos)
          ? datos
          : Array.isArray(datos.proveedores)
            ? datos.proveedores
            : [];

        setProveedoresSeries(proveedoresRecibidos);
      } catch (error) {
        console.error("Error al consultar proveedores para series:", error);
        setProveedoresSeries([]);
        setMensaje(
          error instanceof Error
            ? error.message
            : "No se pudieron consultar los proveedores del material"
        );
        setTipoMensaje("error");
      } finally {
        setCargandoProveedoresSeries(false);
      }
    };

    void cargarProveedoresSeries();
  }, [materialEditando?.id_material, materialEditando?.controla_serie]);

  const cambiarDatoSerie = (
    id_serie: number,
    campo: "numero_serie" | "codigo_producto" | "tipo_codigo" | "estado_fisico",
    valor: string
  ) => {
    setSeriesMaterial((actuales) =>
      actuales.map((serie) =>
        serie.id_serie === id_serie
          ? { ...serie, [campo]: valor }
          : serie
      )
    );
  };

  const guardarIdentificadorSerie = async (serie: Serie) => {
    if (!serie.numero_serie.trim()) {
      setMensaje("El número de serie es obligatorio");
      setTipoMensaje("error");
      return;
    }

    if (!serie.codigo_producto.trim()) {
      setMensaje("El código del producto es obligatorio");
      setTipoMensaje("error");
      return;
    }

    try {
      setGuardandoSerieId(serie.id_serie);
      const token = localStorage.getItem("token");
      const respuesta = await fetch(`${API_URL}/api/series/${serie.id_serie}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          numero_serie: serie.numero_serie.trim(),
          codigo_producto: serie.codigo_producto.trim(),
          tipo_codigo: serie.tipo_codigo,
        }),
      });

      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo actualizar el identificador");
      }

      setSeriesMaterial((actuales) =>
        actuales.map((item) =>
          item.id_serie === serie.id_serie
            ? {
                ...datos.serie,
                tipo_codigo: normalizarTipoCodigo(datos.serie.tipo_codigo),
              }
            : item
        )
      );
      setMensaje("Identificador actualizado correctamente");
      setTipoMensaje("exito");
    } catch (error) {
      setMensaje(
        error instanceof Error ? error.message : "No se pudo actualizar el identificador"
      );
      setTipoMensaje("error");
    } finally {
      setGuardandoSerieId(null);
    }
  };

  const guardarEstadoFisicoSerie = async (serie: Serie) => {
    if (!serie.estado_fisico) {
      setMensaje("Selecciona el estado físico de la herramienta");
      setTipoMensaje("error");
      return;
    }

    try {
      setGuardandoSerieId(serie.id_serie);
      const token = localStorage.getItem("token");
      const respuesta = await fetch(
        `${API_URL}/api/series/${serie.id_serie}/estado-fisico`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ estado_fisico: serie.estado_fisico }),
        }
      );

      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo actualizar el estado físico");
      }

      setSeriesMaterial((actuales) =>
        actuales.map((item) =>
          item.id_serie === serie.id_serie
            ? { ...item, ...(datos.serie || {}), estado_fisico: datos.serie?.estado_fisico || serie.estado_fisico }
            : item
        )
      );
      setMensaje("Estado físico actualizado correctamente");
      setTipoMensaje("exito");
    } catch (error) {
      setMensaje(
        error instanceof Error ? error.message : "No se pudo actualizar el estado físico"
      );
      setTipoMensaje("error");
    } finally {
      setGuardandoSerieId(null);
    }
  };

  // ==========================================
  // REGISTRAR NUEVA HERRAMIENTA POR SERIE
  // ==========================================

  const registrarSerie = async () => {
    if (!materialEditando?.controla_serie) return;

    if (!nuevaSerie.id_detalle_proveedor) {
      setMensaje("Debes seleccionar el proveedor de la herramienta");
      setTipoMensaje("error");
      return;
    }

    if (!nuevaSerie.numero_serie.trim()) {
      setMensaje("El número de serie es obligatorio");
      setTipoMensaje("error");
      return;
    }

    if (!nuevaSerie.codigo_producto.trim()) {
      setMensaje("El código del producto es obligatorio");
      setTipoMensaje("error");
      return;
    }

    try {
      setGuardandoNuevaSerie(true);
      const token = localStorage.getItem("token");

      const respuesta = await fetch(`${API_URL}/api/series`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id_material: materialEditando.id_material,
          id_detalle_proveedor: Number(nuevaSerie.id_detalle_proveedor),
          numero_serie: nuevaSerie.numero_serie.trim(),
          codigo_producto: nuevaSerie.codigo_producto.trim(),
          tipo_codigo: nuevaSerie.tipo_codigo,
          observaciones: nuevaSerie.observaciones.trim() || null,
        }),
      });

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo registrar la herramienta");
      }

      const proveedorSeleccionado = proveedoresSeries.find(
        (proveedor) =>
          proveedor.id_detalle_proveedor === Number(nuevaSerie.id_detalle_proveedor)
      );

      const serieRegistrada: Serie = {
        ...datos.serie,
        nombre_material: materialEditando.nombre_material,
        nombre_proveedor: proveedorSeleccionado?.nombre_proveedor || "",
        tipo_codigo: normalizarTipoCodigo(datos.serie.tipo_codigo),
      };

      setSeriesMaterial((actuales) => [...actuales, serieRegistrada]);
      setNuevaSerie({
        id_detalle_proveedor: "",
        numero_serie: "",
        codigo_producto: "",
        tipo_codigo: "QR",
        observaciones: "",
      });
      setMostrarFormularioNuevaSerie(false);
      setMensaje("Herramienta registrada correctamente");
      setTipoMensaje("exito");
    } catch (error) {
      console.error("Error al registrar herramienta:", error);
      setMensaje(
        error instanceof Error
          ? error.message
          : "No se pudo registrar la herramienta"
      );
      setTipoMensaje("error");
    } finally {
      setGuardandoNuevaSerie(false);
    }
  };

  // ==========================================
  // 7. ADMINISTRAR LOTES (COORDINADOR)
  // ==========================================

  const cargarDatosLotes = async (material: Material) => {
    try {
      setCargandoLotes(true);

      const token = localStorage.getItem("token");
      const headers = {
        Authorization: `Bearer ${token}`,
      };

      const [respuestaLotes, respuestaProveedores] = await Promise.all([
        fetch(`${API_URL}/api/lotes/material/${material.id_material}`, {
          headers,
        }),
        fetch(
          `${API_URL}/api/materiales/${material.id_material}/proveedores`,
          { headers }
        ),
      ]);

      const datosLotes = await respuestaLotes.json();
      const datosProveedores = await respuestaProveedores.json();

      if (!respuestaLotes.ok) {
        throw new Error(
          datosLotes.mensaje || "No se pudieron consultar los lotes"
        );
      }

      if (!respuestaProveedores.ok) {
        throw new Error(
          datosProveedores.mensaje ||
            "No se pudieron consultar los proveedores del material"
        );
      }

      setLotesMaterial(
        Array.isArray(datosLotes.lotes) ? datosLotes.lotes : []
      );

      const proveedoresRecibidos = Array.isArray(datosProveedores)
        ? datosProveedores
        : Array.isArray(datosProveedores.proveedores)
          ? datosProveedores.proveedores
          : [];

      setProveedoresMaterial(proveedoresRecibidos);
    } catch (error) {
      setMensaje(
        error instanceof Error
          ? error.message
          : "Error al cargar la información de lotes"
      );
      setTipoMensaje("error");
    } finally {
      setCargandoLotes(false);
    }
  };

  const abrirGestionLotes = async (material: Material) => {
    setEntradaInicialLote(false);
    setMaterialLotesSeleccionado(material);
    setLotesMaterial([]);
    setProveedoresMaterial([]);
    setNuevoLote({
      id_detalle_proveedor: "",
      codigo_producto: "",
      tipo_codigo: "QR",
      fecha_vencimiento: "",
      cantidad_disponible: 1,
    });

    await cargarDatosLotes(material);
  };

  // ==========================================
  // ESCÁNER QR Y CÓDIGO DE BARRAS
  // ==========================================

  const detenerCamaraCodigo = () => {
    escaneandoCodigoRef.current = false;

    if (frameCodigoRef.current !== null) {
      cancelAnimationFrame(frameCodigoRef.current);
      frameCodigoRef.current = null;
    }

    streamCodigoRef.current?.getTracks().forEach((track) => track.stop());
    streamCodigoRef.current = null;

    if (videoCodigoRef.current) {
      videoCodigoRef.current.srcObject = null;
    }

    setMostrarCamaraCodigo(false);
    setContextoCamara(null);
  };

  const iniciarCamaraCodigo = async (
    contexto: "registro" | "solicitud" | "serie" | "nuevaSerie",
    tipoCodigoSerie?: string,
    idSerie?: number
  ) => {
    const Detector = (window as unknown as {
      BarcodeDetector?: BarcodeDetectorConstructor;
    }).BarcodeDetector;

    if (!Detector) {
      setMensaje("Este navegador no permite escanear códigos con cámara. Puedes escribir el código manualmente.");
      setTipoMensaje("error");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMensaje("No se puede acceder a la cámara. Verifica que estés usando HTTPS o localhost.");
      setTipoMensaje("error");
      return;
    }

    try {
      setContextoCamara(contexto);
      setMostrarCamaraCodigo(true);
      escaneandoCodigoRef.current = true;

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      streamCodigoRef.current = stream;

      await new Promise((resolve) => requestAnimationFrame(() => resolve(true)));
      if (!videoCodigoRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      videoCodigoRef.current.srcObject = stream;
      await videoCodigoRef.current.play();

      const tipoElegido = contexto === "registro"
        ? nuevoLote.tipo_codigo
        : contexto === "solicitud"
          ? tipoCodigoSolicitud
          : contexto === "nuevaSerie"
            ? nuevaSerie.tipo_codigo
            : (tipoCodigoSerie || "QR");
      const formatos = tipoElegido === "QR"
        ? ["qr_code"]
        : ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "itf"];
      const detector = new Detector({ formats: formatos });

      const analizar = async () => {
        if (!escaneandoCodigoRef.current || !videoCodigoRef.current) return;

        try {
          const resultados = await detector.detect(videoCodigoRef.current);
          const valor = resultados[0]?.rawValue?.trim();

          if (valor) {
            if (contexto === "registro") {
              setNuevoLote((actual) => ({ ...actual, codigo_producto: valor }));
            } else if (contexto === "solicitud") {
              setCodigoEscaneado(valor);
              setLotesEncontrados([]);
              setLoteSeleccionado(null);
            } else if (contexto === "nuevaSerie") {
              setNuevaSerie((actual) => ({
                ...actual,
                codigo_producto: valor,
                tipo_codigo: tipoElegido,
              }));
            } else if (idSerie !== undefined) {
              cambiarDatoSerie(idSerie, "codigo_producto", valor);
              cambiarDatoSerie(idSerie, "tipo_codigo", tipoElegido);
              setMensaje("Código leído correctamente. Guarda los cambios de la herramienta para conservarlo.");
              setTipoMensaje("exito");
            }
            detenerCamaraCodigo();
            return;
          }
        } catch (error) {
          console.error("Error al leer el código:", error);
        }

        if (escaneandoCodigoRef.current) {
          frameCodigoRef.current = requestAnimationFrame(analizar);
        }
      };

      frameCodigoRef.current = requestAnimationFrame(analizar);
    } catch (error) {
      console.error("Error al iniciar cámara:", error);
      detenerCamaraCodigo();
      setMensaje("No se pudo abrir la cámara. Revisa los permisos del navegador o escribe el código manualmente.");
      setTipoMensaje("error");
    }
  };

  useEffect(() => {
    return () => {
      escaneandoCodigoRef.current = false;
      if (frameCodigoRef.current !== null) cancelAnimationFrame(frameCodigoRef.current);
      streamCodigoRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const registrarLote = async () => {
    if (!materialLotesSeleccionado) return;

    if (
      !nuevoLote.id_detalle_proveedor ||
      !nuevoLote.codigo_producto.trim() ||
      !nuevoLote.fecha_vencimiento ||
      !Number.isFinite(Number(nuevoLote.cantidad_disponible)) ||
      nuevoLote.cantidad_disponible <= 0 ||
      !/^\d+(\.\d{1,3})?$/.test(String(nuevoLote.cantidad_disponible))
    ) {
      setMensaje("Completa todos los campos del lote con valores válidos");
      setTipoMensaje("error");
      return;
    }

    try {
      setGuardandoLote(true);
      const token = localStorage.getItem("token");

      const respuesta = await fetch(`${API_URL}/api/lotes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id_detalle_proveedor: Number(nuevoLote.id_detalle_proveedor),
          codigo_producto: nuevoLote.codigo_producto.trim(),
          tipo_codigo: nuevoLote.tipo_codigo,
          fecha_vencimiento: nuevoLote.fecha_vencimiento,
          cantidad_disponible: Number(nuevoLote.cantidad_disponible),
          registrar_entrada: entradaInicialLote,
        }),
      });

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo registrar el lote");
      }

      setMensaje("Lote registrado correctamente");
      setTipoMensaje("exito");
      setEntradaInicialLote(false);

      setNuevoLote({
        id_detalle_proveedor: "",
        codigo_producto: "",
        tipo_codigo: "QR",
        fecha_vencimiento: "",
        cantidad_disponible: 1,
      });

      await cargarDatosLotes(materialLotesSeleccionado);

      const respuestaMateriales = await fetch(`${API_URL}/api/materiales`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (respuestaMateriales.ok) {
        setMateriales(normalizarMateriales(await respuestaMateriales.json()));
      }
    } catch (error) {
      setMensaje(
        error instanceof Error ? error.message : "Error al registrar el lote"
      );
      setTipoMensaje("error");
    } finally {
      setGuardandoLote(false);
    }
  };

  // ==========================================
  // 8. CARGA Y FILTROS
  // ==========================================

  if (cargando) {
    return <p>Cargando materiales...</p>;
  }

  const materialesFiltrados = materiales
    .filter((material) => {
      const coincideBusqueda = material.nombre_material
        .toLowerCase()
        .includes(busqueda.toLowerCase());

      const coincideCategoria =
        categoriaSeleccionada === "todas" ||
        material.id_categoria === categoriaSeleccionada;

      const coincideDisponibilidad =
        disponibilidad === "todas" ||
        (disponibilidad === "disponible" &&
          material.stock_actual > 0) ||
        (disponibilidad === "agotado" &&
          material.stock_actual === 0);

      const coincideStock =
        estadoStock === "todos" ||
        (estadoStock === "bajo" &&
          material.stock_actual > 0 &&
          material.stock_actual <= material.stock_minimo) ||
        (estadoStock === "normal" &&
          material.stock_actual > material.stock_minimo) ||
        (estadoStock === "agotado" &&
          material.stock_actual === 0);

      return (
        coincideBusqueda &&
        coincideCategoria &&
        coincideDisponibilidad &&
        coincideStock
      );
    })
    .sort((a, b) => {
      switch (ordenamiento) {
        case "az":
          return a.nombre_material.localeCompare(b.nombre_material);

        case "za":
          return b.nombre_material.localeCompare(a.nombre_material);

        case "mayor":
          return b.stock_actual - a.stock_actual;

        case "menor":
          return a.stock_actual - b.stock_actual;

        default:
          return 0;
      }
    });

  // Exportar materiales filtrados a Excel
  const handleExportarExcel = () => {
    if (materialesFiltrados.length === 0) {
      setMensaje("No hay materiales para exportar con los filtros actuales.");
      setTipoMensaje("error");
      return;
    }

    const filasExcel = materialesFiltrados.map((material) => {
      let estado = "Stock normal";

      if (material.stock_actual === 0) {
        estado = "Agotado";
      } else if (material.stock_actual <= material.stock_minimo) {
        estado = "Stock bajo";
      }

      return {
        ID: material.id_material,
        Material: material.nombre_material,
        Descripción: material.descripcion_material,
        Categoría: material.nombre_categoria,
        "Stock actual": material.stock_actual,
        "Stock mínimo": material.stock_minimo,
        Estado: estado,
      };
    });

    exportarAExcel(filasExcel, "stockia_materiales", "Materiales");
  };

  // Agrupar materiales por categoría
  const materialesPorCategoria = materialesFiltrados.reduce(
    (resultado, material) => {
      if (!resultado[material.nombre_categoria]) {
        resultado[material.nombre_categoria] = [];
      }

      resultado[material.nombre_categoria].push(material);
      return resultado;
    },
    {} as Record<string, Material[]>
  );

  // Identificar al Coordinador
  const usuarioGuardado = localStorage.getItem("usuario");

  const esCoordinador = usuarioGuardado
    ? JSON.parse(usuarioGuardado).rol === "Coordinador"
    : false;

  // ==========================================
  // 8. INTERFAZ
  // ==========================================

  return (
    <div className="pagina-con-footer">
      <Navbar />

      <div className="products-section">

        {/* Confirmación del préstamo */}
        {confirmarPrestamo && materialSeleccionado && (
          <div className="confirmacion-overlay">
            <div
              className="confirmacion-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="titulo-confirmacion"
            >
              <button
                type="button"
                className="confirmacion-cerrar"
                onClick={() => setConfirmarPrestamo(false)}
                aria-label="Cerrar ventana"
              >
                ×
              </button>

              <div className="confirmacion-encabezado">
                <span>Materiales de mantenimiento</span>
                <h2 id="titulo-confirmacion">Confirmar préstamo</h2>
              </div>

              <p className="confirmacion-pregunta">
                ¿Estás seguro de que quieres solicitar{" "}
                <strong>{cantidad}</strong>{" "}
                {cantidad === 1 ? "unidad" : "unidades"} de{" "}
                <strong>{materialSeleccionado.nombre_material}</strong>?
              </p>

              <div className="confirmacion-resumen">
                <div>
                  <span>Material</span>
                  <strong>{materialSeleccionado.nombre_material}</strong>
                </div>

                <div>
                  <span>Cantidad</span>
                  <strong>
                    {cantidad} {cantidad === 1 ? "unidad" : "unidades"}
                  </strong>
                </div>
              </div>

              <div className="confirmacion-acciones">
                <button
                  type="button"
                  className="confirmacion-btn-cancelar"
                  onClick={() => setConfirmarPrestamo(false)}
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  className="confirmacion-btn-confirmar"
                  onClick={async () => {
                    setConfirmarPrestamo(false);
                    await solicitarMaterial();
                  }}
                >
                  Confirmar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mensaje de resultado */}
        {mensaje && (
          <div className="mensaje-overlay">
            <div className={`mensaje-box ${tipoMensaje}`}>
              <div className="mensaje-icono">
                {tipoMensaje === "exito" ? "✓" : "!"}
              </div>

              <h2>
                {tipoMensaje === "exito" ? "¡Listo!" : "Ocurrió un error"}
              </h2>

              <p>{mensaje}</p>

              {tipoMensaje === "exito" &&
                mensaje === "Préstamo registrado correctamente" &&
                materialSeleccionado && (
                  <div className="mensaje-resumen">
                    <div>
                      <span>Material solicitado</span>
                      <strong>
                        {materialSeleccionado.nombre_material}
                      </strong>
                    </div>

                    <span className="mensaje-cantidad">
                      {cantidad}{" "}
                      {cantidad === 1 ? "unidad" : "unidades"}
                    </span>
                  </div>
                )}

              <button
                onClick={() => {
                  setMensaje("");
                  setMaterialSeleccionado(null);
                  setCantidad(1);
                  setCodigoEscaneado("");
                  setLotesEncontrados([]);
                  setLoteSeleccionado(null);
                  setSeriesDisponiblesSolicitud([]);
                  setSeriesSeleccionadas([]);
                }}
                className="btn-mensaje"
              >
                Aceptar
              </button>
            </div>
          </div>
        )}

        {/* Modal para registrar salida directa de consumibles */}
        {mostrarSalidaConsumible && (
          <div className="salida-consumible-overlay">
            <div className="salida-consumible-modal" role="dialog" aria-modal="true" aria-labelledby="titulo-salida-consumible">
              <button
                type="button"
                className="salida-consumible-cerrar"
                onClick={() => setMostrarSalidaConsumible(false)}
                aria-label="Cerrar ventana"
              >×</button>
              <div className="salida-consumible-encabezado">
                <span>Control de inventario</span>
                <h2 id="titulo-salida-consumible">Salida directa de consumible</h2>
                <p>Esta operación descuenta existencias sin generar un préstamo.</p>
              </div>

              <div className="salida-consumible-campo">
                <label htmlFor="material-salida">Material consumible</label>
                <select
                  id="material-salida"
                  value={materialSalida?.id_material ?? ""}
                  onChange={(event) => void seleccionarMaterialSalida(event.target.value)}
                >
                  <option value="">Selecciona un material</option>
                  {materiales
                    .filter((material) => material.tipo_material === "consumible" && !material.controla_vencimiento && !material.controla_serie)
                    .map((material) => (
                      <option key={material.id_material} value={material.id_material}>
                        {material.nombre_material} — Stock: {formatearCantidad(material.stock_actual)} {material.unidad_medida || "unidad"}
                      </option>
                    ))}
                </select>
              </div>

              {materialSalida && (
                <>
                  <div className="salida-consumible-stock">
                    <span>Existencias generales</span>
                    <strong>{formatearCantidad(materialSalida.stock_actual)} {materialSalida.unidad_medida || "unidad"}</strong>
                  </div>

                  <div className="salida-consumible-campo">
                    <label htmlFor="proveedor-salida">Proveedor / inventario</label>
                    <select
                      id="proveedor-salida"
                      value={detalleProveedorSalida}
                      onChange={(event) => setDetalleProveedorSalida(event.target.value)}
                      disabled={cargandoProveedoresSalida || proveedoresSalida.length === 0}
                    >
                      <option value="">{cargandoProveedoresSalida ? "Cargando proveedores..." : "Selecciona un proveedor"}</option>
                      {proveedoresSalida.map((proveedor) => (
                        <option key={proveedor.id_detalle_proveedor} value={proveedor.id_detalle_proveedor}>
                          {proveedor.nombre_proveedor} — {formatearCantidad(proveedor.stock_general)} disponibles
                        </option>
                      ))}
                    </select>
                    {!cargandoProveedoresSalida && proveedoresSalida.length === 0 && (
                      <small>No hay registros de proveedor para este material.</small>
                    )}
                  </div>

                  <div className="salida-consumible-campo">
                    <label htmlFor="cantidad-salida">Cantidad a retirar</label>
                    <input
                      id="cantidad-salida"
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={cantidadSalida}
                      onChange={(event) => setCantidadSalida(event.target.value)}
                      placeholder="Ej. 2.500"
                    />
                  </div>

                  <div className="salida-consumible-campo">
                    <label htmlFor="observacion-salida">Motivo o destino</label>
                    <textarea
                      id="observacion-salida"
                      rows={3}
                      maxLength={500}
                      value={observacionSalida}
                      onChange={(event) => setObservacionSalida(event.target.value)}
                      placeholder="Describe para qué se utilizará el consumible..."
                    />
                  </div>
                </>
              )}

              <div className="salida-consumible-acciones">
                <button type="button" className="salida-consumible-cancelar" onClick={() => setMostrarSalidaConsumible(false)} disabled={guardandoSalida}>Cancelar</button>
                <button
                  type="button"
                  className="salida-consumible-confirmar"
                  onClick={() => void registrarSalidaConsumible()}
                  disabled={guardandoSalida || cargandoProveedoresSalida || !materialSalida || proveedoresSalida.length === 0}
                >
                  {guardandoSalida ? "Registrando..." : "Registrar salida"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Acciones superiores */}
        <div className="acciones-catalogo">
          {materiales.some((material) => material.tipo_material === "consumible" && !material.controla_vencimiento && !material.controla_serie) && (
            <button
              type="button"
              className="btn btn-salida-consumible"
              onClick={abrirSalidaConsumible}
            >
              − Registrar salida de consumible
            </button>
          )}
          {esCoordinador && (
            <>
              <button
                className="btn btn-primary btn-registrar-material"
                onClick={() => setMostrarRegistro(true)}
              >
                + Registrar material
              </button>

              <button
                type="button"
                className="btn btn-exportar-excel"
                onClick={handleExportarExcel}
              >
                Exportar a Excel
              </button>
            </>
          )}
        </div>

        {/* ==========================================
            MODAL PARA REGISTRAR MATERIAL
        ========================================== */}

        {mostrarRegistro && (
          <div className="editar-material-overlay">
            <div
              className="editar-material-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="titulo-registrar-material"
            >
              <button
                type="button"
                className="editar-material-cerrar"
                onClick={() => setMostrarRegistro(false)}
                aria-label="Cerrar ventana"
              >
                ×
              </button>

              <div className="editar-material-encabezado">
                <span>Materiales de mantenimiento</span>
                <h2 id="titulo-registrar-material">
                  Registrar material
                </h2>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-nombre">Nombre</label>
                <input
                  id="registrar-nombre"
                  type="text"
                  value={nuevoMaterial.nombre_material}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      nombre_material: event.target.value,
                    })
                  }
                />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-descripcion">
                  Descripción
                </label>
                <input
                  id="registrar-descripcion"
                  type="text"
                  value={nuevoMaterial.descripcion_material}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      descripcion_material: event.target.value,
                    })
                  }
                />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-categoria">Categoría</label>
                <select
                  id="registrar-categoria"
                  value={nuevoMaterial.id_categoria}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      id_categoria: event.target.value,
                    })
                  }
                >
                  <option value="">Seleccionar categoría</option>

                  {categorias.map((categoria) => (
                    <option
                      key={categoria.id_categoria}
                      value={categoria.id_categoria}
                    >
                      {categoria.nombre_categoria}
                    </option>
                  ))}
                </select>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-proveedor">Proveedor</label>
                <select
                  id="registrar-proveedor"
                  value={nuevoMaterial.id_proveedor}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      id_proveedor: event.target.value,
                    })
                  }
                >
                  <option value="">Seleccionar proveedor</option>

                  {proveedores.map((proveedor) => (
                    <option
                      key={proveedor.id_proveedor}
                      value={proveedor.id_proveedor}
                    >
                      {proveedor.nombre_proveedor}
                    </option>
                  ))}
                </select>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-unidad-medida">Unidad de medida</label>
                <select
                  id="registrar-unidad-medida"
                  value={nuevoMaterial.unidad_medida}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      unidad_medida: event.target.value,
                    })
                  }
                >
                  <option value="unidad">Unidad</option>
                  <option value="kilogramo">Kilogramo (kg)</option>
                  <option value="gramo">Gramo (g)</option>
                  <option value="litro">Litro (L)</option>
                  <option value="mililitro">Mililitro (mL)</option>
                  <option value="metro">Metro (m)</option>
                  <option value="centímetro">Centímetro (cm)</option>
                  <option value="rollo">Rollo</option>
                  <option value="caja">Caja</option>
                  <option value="paquete">Paquete</option>
                </select>
              </div>

              {/* Datos complementarios de gestión */}
              <div className="editar-material-campo">
                <label htmlFor="registrar-estado-producto">Estado del producto</label>
                <select id="registrar-estado-producto" value={nuevoMaterial.estado_producto}
                  onChange={(event) => setNuevoMaterial({ ...nuevoMaterial, estado_producto: event.target.value as typeof nuevoMaterial.estado_producto })}>
                  <option value="activo">Activo</option>
                  <option value="inactivo">Inactivo</option>
                  <option value="retirado">Retirado</option>
                </select>
              </div>
              <div className="editar-material-campo">
                <label htmlFor="registrar-ficha-tecnica">Ficha técnica</label>
                <textarea id="registrar-ficha-tecnica" rows={3} maxLength={3000}
                  value={nuevoMaterial.ficha_tecnica}
                  onChange={(event) => setNuevoMaterial({ ...nuevoMaterial, ficha_tecnica: event.target.value })}
                  placeholder="Características o especificaciones técnicas" />
              </div>
              <div className="editar-material-campo">
                <label htmlFor="registrar-obsolescencia">Nivel de obsolescencia</label>
                <select id="registrar-obsolescencia" value={nuevoMaterial.nivel_obsolescencia}
                  onChange={(event) => setNuevoMaterial({ ...nuevoMaterial, nivel_obsolescencia: event.target.value as typeof nuevoMaterial.nivel_obsolescencia })}>
                  <option value="vigente">Vigente</option>
                  <option value="bajo">Bajo</option>
                  <option value="medio">Medio</option>
                  <option value="alto">Alto</option>
                  <option value="obsoleto">Obsoleto</option>
                </select>
              </div>
              <div className="editar-material-campo">
                <label htmlFor="registrar-stock-maximo">Stock máximo</label>
                <input id="registrar-stock-maximo" type="number" min="0" step="0.001"
                  value={nuevoMaterial.stock_maximo}
                  onChange={(event) => setNuevoMaterial({ ...nuevoMaterial, stock_maximo: event.target.value })}
                  placeholder="Opcional" />
                <small>Máximo de existencias que se desea mantener.</small>
              </div>
              <div className="editar-material-campo">
                <label htmlFor="registrar-ubicacion">Ubicación física</label>
                <input id="registrar-ubicacion" type="text" maxLength={150}
                  value={nuevoMaterial.ubicacion_fisica}
                  onChange={(event) => setNuevoMaterial({ ...nuevoMaterial, ubicacion_fisica: event.target.value })}
                  placeholder="Ej. Estantería de herramientas" />
              </div>
              <div className="editar-material-campo">
                <label htmlFor="registrar-pasillo">Pasillo o sección</label>
                <input id="registrar-pasillo" type="text" maxLength={100}
                  value={nuevoMaterial.pasillo_seccion}
                  onChange={(event) => setNuevoMaterial({ ...nuevoMaterial, pasillo_seccion: event.target.value })}
                  placeholder="Ej. Pasillo 2 - Sección B" />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-stock-inicial">
                  Stock inicial
                </label>
                <input
                  id="registrar-stock-inicial"
                  type="number"
                  min="0"
                  value={nuevoMaterial.cantidad}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      cantidad: Number(event.target.value),
                    })
                  }
                />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-stock-minimo">
                  Stock mínimo
                </label>
                <input
                  id="registrar-stock-minimo"
                  type="number"
                  min="0"
                  value={nuevoMaterial.stock_minimo}
                  onChange={(event) =>
                    setNuevoMaterial({
                      ...nuevoMaterial,
                      stock_minimo: Number(event.target.value),
                    })
                  }
                />
                <small>Umbral de alerta para reposición</small>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-controla-vencimiento">
                  Control de vencimiento
                </label>
                <label>
                  <input
                    id="registrar-controla-vencimiento"
                    type="checkbox"
                    checked={nuevoMaterial.controla_vencimiento}
                    onChange={(event) =>
                      setNuevoMaterial({
                        ...nuevoMaterial,
                        controla_vencimiento: event.target.checked,
                        controla_serie: event.target.checked
                          ? false
                          : nuevoMaterial.controla_serie,
                      })
                    }
                  />
                  Este material maneja fechas de vencimiento y lotes
                </label>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="registrar-controla-serie">
                  Control por número de serie
                </label>
                <label>
                  <input
                    id="registrar-controla-serie"
                    type="checkbox"
                    checked={nuevoMaterial.controla_serie}
                    onChange={(event) =>
                      setNuevoMaterial({
                        ...nuevoMaterial,
                        controla_serie: event.target.checked,
                        controla_vencimiento: event.target.checked
                          ? false
                          : nuevoMaterial.controla_vencimiento,
                      })
                    }
                  />
                  Este material se identifica individualmente mediante un número de serie
                </label>
              </div>

              <div className="editar-material-acciones">
                <button
                  type="button"
                  className="editar-material-btn-guardar"
                  onClick={registrarMaterial}
                >
                  Registrar material
                </button>

                <button
                  type="button"
                  className="editar-material-btn-cancelar"
                  onClick={() => setMostrarRegistro(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==========================================
            MODAL PARA EDITAR MATERIAL
        ========================================== */}

        {materialEditando && (
          <div className="editar-material-overlay">
            <div
              className="editar-material-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="titulo-editar-material"
            >
              <button
                type="button"
                className="editar-material-cerrar"
                onClick={() => setMaterialEditando(null)}
                aria-label="Cerrar ventana"
              >
                ×
              </button>

              <div className="editar-material-encabezado">
                <span>Materiales de mantenimiento</span>
                <h2 id="titulo-editar-material">Editar material</h2>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="editar-nombre">Nombre</label>
                <input
                  id="editar-nombre"
                  type="text"
                  value={materialEditando.nombre_material}
                  onChange={(event) =>
                    setMaterialEditando({
                      ...materialEditando,
                      nombre_material: event.target.value,
                    })
                  }
                />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="editar-descripcion">Descripción</label>
                <input
                  id="editar-descripcion"
                  type="text"
                  value={materialEditando.descripcion_material}
                  onChange={(event) =>
                    setMaterialEditando({
                      ...materialEditando,
                      descripcion_material: event.target.value,
                    })
                  }
                />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="editar-categoria">Categoría</label>
                <select
                  id="editar-categoria"
                  value={materialEditando.id_categoria}
                  onChange={(event) =>
                    setMaterialEditando({
                      ...materialEditando,
                      id_categoria: Number(event.target.value),
                    })
                  }
                >
                  <option value="">Seleccionar categoría</option>

                  {categorias.map((categoria) => (
                    <option
                      key={categoria.id_categoria}
                      value={categoria.id_categoria}
                    >
                      {categoria.nombre_categoria}
                    </option>
                  ))}
                </select>
              </div>

              <div className="editar-material-campo">
                <label htmlFor="editar-unidad-medida">Unidad de medida</label>
                <select
                  id="editar-unidad-medida"
                  value={materialEditando.unidad_medida || "unidad"}
                  onChange={(event) =>
                    setMaterialEditando({
                      ...materialEditando,
                      unidad_medida: event.target.value,
                    })
                  }
                >
                  <option value="unidad">Unidad</option>
                  <option value="kilogramo">Kilogramo (kg)</option>
                  <option value="gramo">Gramo (g)</option>
                  <option value="litro">Litro (L)</option>
                  <option value="mililitro">Mililitro (mL)</option>
                  <option value="metro">Metro (m)</option>
                  <option value="centímetro">Centímetro (cm)</option>
                  <option value="rollo">Rollo</option>
                  <option value="caja">Caja</option>
                  <option value="paquete">Paquete</option>
                </select>
              </div>

              {/* Datos complementarios de gestión */}
              <div className="editar-material-campo">
                <label htmlFor="editar-estado-producto">Estado del producto</label>
                <select id="editar-estado-producto" value={materialEditando.estado_producto ?? "activo"}
                  onChange={(event) => setMaterialEditando({ ...materialEditando, estado_producto: event.target.value as Material["estado_producto"] })}>
                  <option value="activo">Activo</option>
                  <option value="inactivo">Inactivo</option>
                  <option value="retirado">Retirado</option>
                </select>
              </div>
              <div className="editar-material-campo">
                <label htmlFor="editar-ficha-tecnica">Ficha técnica</label>
                <textarea id="editar-ficha-tecnica" rows={3} maxLength={3000}
                  value={materialEditando.ficha_tecnica ?? ""}
                  onChange={(event) => setMaterialEditando({ ...materialEditando, ficha_tecnica: event.target.value })}
                  placeholder="Características o especificaciones técnicas" />
              </div>
              <div className="editar-material-campo">
                <label htmlFor="editar-obsolescencia">Nivel de obsolescencia</label>
                <select id="editar-obsolescencia" value={materialEditando.nivel_obsolescencia ?? "vigente"}
                  onChange={(event) => setMaterialEditando({ ...materialEditando, nivel_obsolescencia: event.target.value as Material["nivel_obsolescencia"] })}>
                  <option value="vigente">Vigente</option>
                  <option value="bajo">Bajo</option>
                  <option value="medio">Medio</option>
                  <option value="alto">Alto</option>
                  <option value="obsoleto">Obsoleto</option>
                </select>
              </div>
              <div className="editar-material-campo">
                <label htmlFor="editar-stock-maximo">Stock máximo</label>
                <input id="editar-stock-maximo" type="number" min="0" step="0.001"
                  value={materialEditando.stock_maximo ?? ""}
                  onChange={(event) => setMaterialEditando({ ...materialEditando, stock_maximo: event.target.value === "" ? null : Number(event.target.value) })}
                  placeholder="Opcional" />
                <small>Máximo de existencias que se desea mantener.</small>
              </div>
              <div className="editar-material-campo">
                <label htmlFor="editar-ubicacion">Ubicación física</label>
                <input id="editar-ubicacion" type="text" maxLength={150}
                  value={materialEditando.ubicacion_fisica ?? ""}
                  onChange={(event) => setMaterialEditando({ ...materialEditando, ubicacion_fisica: event.target.value })}
                  placeholder="Ej. Estantería de herramientas" />
              </div>
              <div className="editar-material-campo">
                <label htmlFor="editar-pasillo">Pasillo o sección</label>
                <input id="editar-pasillo" type="text" maxLength={100}
                  value={materialEditando.pasillo_seccion ?? ""}
                  onChange={(event) => setMaterialEditando({ ...materialEditando, pasillo_seccion: event.target.value })}
                  placeholder="Ej. Pasillo 2 - Sección B" />
              </div>

              <div className="editar-material-campo">
                <label htmlFor="editar-stock-minimo">Stock mínimo</label>
                <input
                  id="editar-stock-minimo"
                  type="number"
                  min="0"
                  value={materialEditando.stock_minimo}
                  onChange={(event) =>
                    setMaterialEditando({
                      ...materialEditando,
                      stock_minimo: Number(event.target.value),
                    })
                  }
                />
                <small>Umbral de alerta para reposición</small>
              </div>

              <div className="editar-material-controles">
                <label
                  className={`editar-material-control-card ${materialEditando.controla_vencimiento ? "activo" : ""}`}
                  htmlFor="editar-controla-vencimiento"
                >
                  <span className="editar-material-control-texto">
                    <strong>Control de vencimiento</strong>
                    <small>Este material maneja fechas de vencimiento y lotes.</small>
                  </span>
                  <input
                    id="editar-controla-vencimiento"
                    type="checkbox"
                    checked={materialEditando.controla_vencimiento ?? false}
                    onChange={(event) =>
                      setMaterialEditando({
                        ...materialEditando,
                        controla_vencimiento: event.target.checked,
                        controla_serie: event.target.checked ? false : materialEditando.controla_serie,
                      })
                    }
                  />
                </label>

                <label
                  className={`editar-material-control-card ${materialEditando.controla_serie ? "activo" : ""}`}
                  htmlFor="editar-controla-serie"
                >
                  <span className="editar-material-control-texto">
                    <strong>Control por número de serie</strong>
                    <small>Este material se identifica individualmente mediante un número de serie.</small>
                  </span>
                  <input
                    id="editar-controla-serie"
                    type="checkbox"
                    checked={materialEditando.controla_serie ?? false}
                    onChange={(event) =>
                      setMaterialEditando({
                        ...materialEditando,
                        controla_serie: event.target.checked,
                        controla_vencimiento: event.target.checked ? false : materialEditando.controla_vencimiento,
                      })
                    }
                  />
                </label>
              </div>

              {materialEditando.controla_serie && (
                <section className="gestion-series-seccion">
                  <div className="gestion-series-encabezado">
                    <div className="gestion-series-titulo">
                      <h3>Identificadores de las herramientas</h3>
                      <span>{seriesMaterial.length}</span>
                    </div>
                    <p>Administra los datos de identificación de cada herramienta. Los cambios no modifican el inventario.</p>
                    <button
                      type="button"
                      className="gestion-series-btn-guardar"
                      onClick={() => {
                        setNuevaSerie({
                          id_detalle_proveedor: "",
                          numero_serie: "",
                          codigo_producto: "",
                          tipo_codigo: "QR",
                          observaciones: "",
                        });
                        setMostrarFormularioNuevaSerie((actual) => !actual);
                      }}
                    >
                      {mostrarFormularioNuevaSerie ? "Cancelar registro" : "+ Registrar herramienta"}
                    </button>
                  </div>

                  {mostrarFormularioNuevaSerie && (
                    <div className="gestion-series-item gestion-series-formulario-nuevo">
                      <h4>Registrar herramienta</h4>

                      <div className="gestion-series-campos">
                        <div className="gestion-series-campo">
                          <label htmlFor="nueva-serie-proveedor">Proveedor</label>
                          <select
                            id="nueva-serie-proveedor"
                            value={nuevaSerie.id_detalle_proveedor}
                            disabled={cargandoProveedoresSeries || guardandoNuevaSerie}
                            onChange={(event) =>
                              setNuevaSerie((actual) => ({
                                ...actual,
                                id_detalle_proveedor: event.target.value,
                              }))
                            }
                          >
                            <option value="">
                              {cargandoProveedoresSeries ? "Cargando proveedores..." : "Seleccionar proveedor"}
                            </option>
                            {proveedoresSeries.map((proveedor) => (
                              <option
                                key={proveedor.id_detalle_proveedor}
                                value={proveedor.id_detalle_proveedor}
                              >
                                {proveedor.nombre_proveedor} · Stock general: {formatearCantidad(proveedor.stock_general)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="gestion-series-campo">
                          <label htmlFor="nueva-serie-numero">Número de serie</label>
                          <input
                            id="nueva-serie-numero"
                            type="text"
                            maxLength={150}
                            value={nuevaSerie.numero_serie}
                            disabled={guardandoNuevaSerie}
                            onChange={(event) =>
                              setNuevaSerie((actual) => ({
                                ...actual,
                                numero_serie: event.target.value,
                              }))
                            }
                            placeholder="Ingresa el número de serie"
                          />
                        </div>

                        <div className="gestion-series-campo">
                          <label htmlFor="nueva-serie-tipo">Tipo de código</label>
                          <select
                            id="nueva-serie-tipo"
                            value={nuevaSerie.tipo_codigo}
                            disabled={guardandoNuevaSerie}
                            onChange={(event) =>
                              setNuevaSerie((actual) => ({
                                ...actual,
                                tipo_codigo: event.target.value,
                                codigo_producto: "",
                              }))
                            }
                          >
                            <option value="QR">Código QR</option>
                            <option value="barras">Código de barras</option>
                          </select>
                        </div>

                        <div className="gestion-series-campo">
                          <label htmlFor="nueva-serie-codigo">Código del producto</label>
                          <div className="gestion-series-codigo-fila">
                            <input
                              id="nueva-serie-codigo"
                              type="text"
                              maxLength={150}
                              value={nuevaSerie.codigo_producto}
                              disabled={guardandoNuevaSerie}
                              onChange={(event) =>
                                setNuevaSerie((actual) => ({
                                  ...actual,
                                  codigo_producto: event.target.value,
                                }))
                              }
                              placeholder="Escanea o escribe el código"
                            />
                            <button
                              type="button"
                              className="gestion-series-btn-escanear"
                              disabled={guardandoNuevaSerie}
                              onClick={() => void iniciarCamaraCodigo("nuevaSerie")}
                            >
                              Escanear {nuevaSerie.tipo_codigo === "QR" ? "QR" : "barras"}
                            </button>
                          </div>
                        </div>

                        <div className="gestion-series-campo">
                          <label htmlFor="nueva-serie-observaciones">Observaciones</label>
                          <textarea
                            id="nueva-serie-observaciones"
                            maxLength={1000}
                            rows={2}
                            value={nuevaSerie.observaciones}
                            disabled={guardandoNuevaSerie}
                            onChange={(event) =>
                              setNuevaSerie((actual) => ({
                                ...actual,
                                observaciones: event.target.value,
                              }))
                            }
                            placeholder="Opcional"
                          />
                        </div>
                      </div>

                      <div className="gestion-series-item-pie">
                        <small>La herramienta se registrará como disponible. El stock general no se modificará.</small>
                        <button
                          type="button"
                          className="gestion-series-btn-guardar"
                          disabled={
                            guardandoNuevaSerie ||
                            cargandoProveedoresSeries ||
                            !nuevaSerie.id_detalle_proveedor ||
                            !nuevaSerie.numero_serie.trim() ||
                            !nuevaSerie.codigo_producto.trim()
                          }
                          onClick={() => void registrarSerie()}
                        >
                          {guardandoNuevaSerie ? "Registrando..." : "Guardar herramienta"}
                        </button>
                      </div>
                    </div>
                  )}

                  {cargandoSeries ? (
                    <p className="gestion-series-mensaje">Cargando herramientas...</p>
                  ) : seriesMaterial.length === 0 ? (
                    <p className="gestion-series-mensaje">No hay herramientas registradas por número de serie para este material.</p>
                  ) : (
                    <div className="gestion-series-lista">
                      {seriesMaterial.map((serie) => {
                        const bloqueada = serie.estado === "prestado";
                        const guardando = guardandoSerieId === serie.id_serie;
                        const estadoClase =
                          serie.estado === "disponible"
                            ? "disponible"
                            : serie.estado === "prestado"
                              ? "prestado"
                              : "no-disponible";

                        return (
                          <details className="gestion-series-desplegable" key={serie.id_serie}>
                            <summary className="gestion-series-resumen">
                              <div className="gestion-series-resumen-info">
                                <strong>{serie.numero_serie || "Serie sin identificar"}</strong>
                                <span className={`gestion-series-estado ${estadoClase}`}>
                                  {etiquetaEstadoSerie(serie.estado)}
                                </span>
                              </div>
                              <span className="gestion-series-flecha" aria-hidden="true">⌄</span>
                            </summary>

                            <div className="gestion-series-desplegable-contenido">
                              <div className="gestion-series-campos">
                                <div className="gestion-series-campo">
                                  <label htmlFor={`serie-numero-${serie.id_serie}`}>Número de serie</label>
                                  <input
                                    id={`serie-numero-${serie.id_serie}`}
                                    type="text"
                                    maxLength={150}
                                    value={serie.numero_serie}
                                    disabled={bloqueada || guardando}
                                    onChange={(event) => cambiarDatoSerie(serie.id_serie, "numero_serie", event.target.value)}
                                  />
                                </div>

                                <div className="gestion-series-campo">
                                  <label htmlFor={`serie-codigo-${serie.id_serie}`}>Código QR o de barras</label>
                                  <div className="gestion-series-codigo-fila">
                                    <input
                                      id={`serie-codigo-${serie.id_serie}`}
                                      type="text"
                                      maxLength={150}
                                      value={serie.codigo_producto}
                                      disabled={bloqueada || guardando}
                                      onChange={(event) => cambiarDatoSerie(serie.id_serie, "codigo_producto", event.target.value)}
                                    />
                                    <button
                                      type="button"
                                      className="gestion-series-btn-escanear"
                                      disabled={bloqueada || guardando}
                                      onClick={() => void iniciarCamaraCodigo("serie", normalizarTipoCodigo(serie.tipo_codigo), serie.id_serie)}
                                      title="Leer el código con la cámara"
                                    >
                                      Escanear {normalizarTipoCodigo(serie.tipo_codigo) === "QR" ? "QR" : "barras"}
                                    </button>
                                  </div>
                                </div>

                                <div className="gestion-series-campo">
                                  <label htmlFor={`serie-tipo-${serie.id_serie}`}>Tipo de código</label>
                                  <select
                                    id={`serie-tipo-${serie.id_serie}`}
                                    value={normalizarTipoCodigo(serie.tipo_codigo)}
                                    disabled={bloqueada || guardando}
                                    onChange={(event) => cambiarDatoSerie(serie.id_serie, "tipo_codigo", event.target.value)}
                                  >
                                    <option value="QR">Código QR</option>
                                    <option value="barras">Código de barras</option>
                                  </select>
                                </div>

                                <div className="gestion-series-campo">
                                  <label htmlFor={`serie-fisico-${serie.id_serie}`}>Estado físico</label>
                                  <select
                                    id={`serie-fisico-${serie.id_serie}`}
                                    value={serie.estado_fisico || "bueno"}
                                    disabled={bloqueada || guardando}
                                    onChange={(event) => cambiarDatoSerie(serie.id_serie, "estado_fisico", event.target.value)}
                                  >
                                    <option value="bueno">Bueno</option>
                                    <option value="regular">Regular</option>
                                    <option value="danado">Dañado</option>
                                    <option value="inservible">Inservible</option>
                                  </select>
                                </div>
                              </div>

                              <div className="gestion-series-item-pie">
                                <small className={bloqueada ? "bloqueada" : ""}>
                                  {bloqueada
                                    ? "No se puede cambiar el identificador mientras la herramienta esté prestada."
                                    : `Proveedor: ${serie.nombre_proveedor || "No especificado"} · Estado: ${etiquetaEstadoSerie(serie.estado)}`}
                                </small>
                                <button
                                  type="button"
                                  className="gestion-series-btn-guardar"
                                  disabled={bloqueada || guardando || !serie.numero_serie.trim() || !serie.codigo_producto.trim()}
                                  onClick={() => void guardarIdentificadorSerie(serie)}
                                >
                                  {guardando ? "Guardando..." : "Guardar identificador"}
                                </button>
                                <button
                                  type="button"
                                  className="gestion-series-btn-guardar"
                                  disabled={bloqueada || guardando}
                                  onClick={() => void guardarEstadoFisicoSerie(serie)}
                                >
                                  {guardando ? "Guardando..." : "Guardar estado físico"}
                                </button>
                              </div>
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              <div className="editar-material-acciones">
                <button
                  type="button"
                  className="editar-material-btn-guardar"
                  onClick={editarMaterial}
                >
                  Guardar cambios
                </button>

                <button
                  type="button"
                  className="editar-material-btn-cancelar"
                  onClick={() => setMaterialEditando(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==========================================
            MODAL PARA ADMINISTRAR LOTES
        ========================================== */}

        {materialLotesSeleccionado && (
          <div className="gestion-lotes-overlay">
            <div
              className="gestion-lotes-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="titulo-gestion-lotes"
            >
              <button
                type="button"
                className="gestion-lotes-cerrar"
                onClick={() => setMaterialLotesSeleccionado(null)}
                aria-label="Cerrar ventana"
              >
                ×
              </button>

              <div className="gestion-lotes-encabezado">
                <span>GESTIÓN DE LOTES</span>
                <h2 id="titulo-gestion-lotes">Registrar lote</h2>
                {entradaInicialLote && (
                  <p className="gestion-lotes-ayuda">
                    Registra la primera entrada de inventario de este material. El stock se actualizará mediante el movimiento del lote.
                  </p>
                )}
              </div>

              <div className="gestion-lotes-formulario">
                <div className="gestion-lotes-campo">
                  <label htmlFor="lote-proveedor">Proveedor y stock general</label>
                  <select
                    id="lote-proveedor"
                    value={nuevoLote.id_detalle_proveedor}
                    onChange={(event) =>
                      setNuevoLote({
                        ...nuevoLote,
                        id_detalle_proveedor: event.target.value,
                      })
                    }
                  >
                    <option value="">Seleccionar proveedor</option>
                    {proveedoresMaterial.map((proveedor) => (
                      <option
                        key={proveedor.id_detalle_proveedor}
                        value={proveedor.id_detalle_proveedor}
                      >
                        {proveedor.nombre_proveedor} · Stock general: {formatearCantidad(proveedor.stock_general)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="gestion-lotes-campo">
                  <label htmlFor="lote-tipo-codigo">Tipo de código</label>
                  <select
                    id="lote-tipo-codigo"
                    value={nuevoLote.tipo_codigo}
                    onChange={(event) =>
                      setNuevoLote({
                        ...nuevoLote,
                        tipo_codigo: event.target.value,
                        codigo_producto: "",
                      })
                    }
                  >
                    <option value="QR">Código QR</option>
                    <option value="barras">Código de barras</option>
                  </select>
                </div>

                <div className="gestion-lotes-campo gestion-lotes-codigo">
                  <label htmlFor="lote-codigo">Código original del fabricante</label>
                  <div className="gestion-lotes-codigo-fila">
                    <input
                      id="lote-codigo"
                      type="text"
                      value={nuevoLote.codigo_producto}
                      onChange={(event) =>
                        setNuevoLote({
                          ...nuevoLote,
                          codigo_producto: event.target.value,
                        })
                      }
                      placeholder="Escanea con la cámara o escribe el código"
                    />
                    <button
                      type="button"
                      className="gestion-lotes-btn-camara"
                      onClick={() => void iniciarCamaraCodigo("registro")}
                    >
                      <span aria-hidden="true">▣</span> Abrir cámara para escanear
                    </button>
                  </div>
                </div>

                <div className="gestion-lotes-campo">
                  <label htmlFor="lote-vencimiento">Fecha de vencimiento</label>
                  <input
                    id="lote-vencimiento"
                    type="date"
                    value={nuevoLote.fecha_vencimiento}
                    onChange={(event) =>
                      setNuevoLote({
                        ...nuevoLote,
                        fecha_vencimiento: event.target.value,
                      })
                    }
                  />
                </div>

                <div className="gestion-lotes-campo">
                  <label htmlFor="lote-cantidad">Cantidad que pertenece a este lote</label>
                  <input
                    id="lote-cantidad"
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={nuevoLote.cantidad_disponible}
                    onChange={(event) =>
                      setNuevoLote({
                        ...nuevoLote,
                        cantidad_disponible:
                          event.target.value === "" ? 0 : Number(event.target.value),
                      })
                    }
                  />
                </div>
              </div>

              <div className="gestion-lotes-acciones">
                <button
                  type="button"
                  className="gestion-lotes-btn-cancelar"
                  onClick={() => setMaterialLotesSeleccionado(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="gestion-lotes-btn-guardar"
                  onClick={registrarLote}
                  disabled={guardandoLote || cargandoLotes}
                >
                  {guardandoLote ? "Registrando..." : "Registrar lote"}
                </button>
              </div>

              <div className="gestion-lotes-separador" />

              <div className="gestion-lotes-lista-encabezado">
                <h3>Lotes registrados</h3>
                <span>{lotesMaterial.length}</span>
              </div>

              {cargandoLotes ? (
                <p className="gestion-lotes-vacio">Cargando lotes...</p>
              ) : lotesMaterial.length === 0 ? (
                <p className="gestion-lotes-vacio">
                  No hay lotes registrados para este material.
                </p>
              ) : (
                <div className="gestion-lotes-lista">
                  {lotesMaterial.map((lote) => (
                    <div key={lote.id_lote} className="gestion-lotes-item">
                      <div className="gestion-lotes-item-superior">
                        <div className="gestion-lotes-identificacion">
                          <strong>{lote.codigo_producto}</strong>
                          <span>{lote.tipo_codigo === "QR" ? "QR" : "Barras"}</span>
                        </div>
                        <div className="gestion-lotes-estados">
                          <span className={`gestion-lotes-estado ${lote.estado_vencimiento === "vencido" ? "vencido" : lote.estado_vencimiento === "por_vencer" ? "por-vencer" : "vigente"}`}>
                            {lote.estado_vencimiento === "por_vencer"
                              ? "Por vencer"
                              : lote.estado_vencimiento === "vencido"
                                ? "Vencido"
                                : "Vigente"}
                          </span>
                          <span className={`gestion-lotes-revision ${lote.estado_revision === "activo" ? "activo" : "bloqueado"}`}>
                            {lote.estado_revision === "activo" ? "Activo" : "Bloqueado"}
                          </span>
                        </div>
                      </div>

                      <div className="gestion-lotes-item-datos">
                        <div>
                          <span>Proveedor</span>
                          <strong>{lote.nombre_proveedor}</strong>
                        </div>
                        <div>
                          <span>Vencimiento</span>
                          <strong>{String(lote.fecha_vencimiento).slice(0, 10)}</strong>
                        </div>
                        <div>
                          <span>Disponibles</span>
                          <strong>{formatearCantidad(lote.cantidad_disponible)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================================
            BARRA ÚNICA DE FILTROS
        ================================== */}

        <div className="barra-filtros">
          <div className="filtro-grupo">
            <label>Buscar material</label>

            <input
              type="text"
              placeholder="Buscar por nombre..."
              value={busqueda}
              onChange={(event) => setBusqueda(event.target.value)}
            />
          </div>

          <div className="filtro-grupo">
            <label>Categoría</label>

            <select
              value={categoriaSeleccionada}
              onChange={(event) =>
                setCategoriaSeleccionada(
                  event.target.value === "todas"
                    ? "todas"
                    : Number(event.target.value)
                )
              }
            >
              <option value="todas">Todas las categorías</option>

              {categorias.map((categoria) => (
                <option
                  key={categoria.id_categoria}
                  value={categoria.id_categoria}
                >
                  {categoria.nombre_categoria}
                </option>
              ))}
            </select>
          </div>

          <div className="filtro-grupo">
            <label>Disponibilidad</label>

            <select
              value={disponibilidad}
              onChange={(event) =>
                setDisponibilidad(event.target.value)
              }
            >
              <option value="todas">Todas</option>
              <option value="disponible">Disponible</option>
              <option value="agotado">Sin existencias</option>
            </select>
          </div>

          <div className="filtro-grupo">
            <label>Estado del stock</label>

            <select
              value={estadoStock}
              onChange={(event) =>
                setEstadoStock(event.target.value)
              }
            >
              <option value="todos">Todos</option>
              <option value="bajo">Stock bajo</option>
              <option value="normal">Stock normal</option>
              <option value="agotado">Agotado</option>
            </select>
          </div>

          <div className="filtro-grupo">
            <label>Ordenar por</label>

            <select
              value={ordenamiento}
              onChange={(event) =>
                setOrdenamiento(event.target.value)
              }
            >
              <option value="az">Nombre A-Z</option>
              <option value="za">Nombre Z-A</option>
              <option value="mayor">Mayor stock</option>
              <option value="menor">Menor stock</option>
            </select>
          </div>

          <div className="filtros-footer">
            <div className="resultado-filtros">
              Se encontraron {materialesFiltrados.length} materiales
            </div>

            <button
              type="button"
              className="btn-limpiar-filtros"
              onClick={() => {
                setBusqueda("");
                setCategoriaSeleccionada("todas");
                setDisponibilidad("todas");
                setEstadoStock("todos");
                setOrdenamiento("az");
              }}
            >
              Limpiar filtros
            </button>
          </div>
        </div>

        {/* Modal para solicitar material */}
        {materialSeleccionado && (
          <div className="solicitud-overlay">
            <div
              className="solicitud-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="titulo-solicitud"
            >
              <button
                type="button"
                className="solicitud-cerrar"
                onClick={() => {
                  setMaterialSeleccionado(null);
                  setCantidad(1);
                  setCodigoEscaneado("");
                  setLotesEncontrados([]);
                  setLoteSeleccionado(null);
                  setSeriesSeleccionadas([]);
                  setSeriesDisponiblesSolicitud([]);
                }}
                aria-label="Cerrar ventana"
              >
                ×
              </button>

              <div className="solicitud-encabezado">
                <span>Materiales de mantenimiento</span>
                <h2 id="titulo-solicitud">Solicitar</h2>
              </div>

              <div className="solicitud-material-info">
                <div>
                  <h3>{materialSeleccionado.nombre_material}</h3>
                  <p>
                    Stock disponible:{" "}
                    <strong>{formatearCantidad(materialSeleccionado.stock_actual)} {materialSeleccionado.unidad_medida || "unidad"}</strong>
                  </p>
                </div>

                <span className="solicitud-disponibilidad">
                  Disponible
                </span>
              </div>

              {materialSeleccionado.controla_vencimiento && (
                <div className="solicitud-cantidad">
                  <label htmlFor="tipo-codigo-solicitud">Tipo de código</label>
                  <select
                    id="tipo-codigo-solicitud"
                    value={tipoCodigoSolicitud}
                    onChange={(event) => {
                      setTipoCodigoSolicitud(event.target.value);
                      setCodigoEscaneado("");
                      setLotesEncontrados([]);
                      setLoteSeleccionado(null);
                    }}
                  >
                    <option value="QR">Código QR</option>
                    <option value="barras">Código de barras</option>
                  </select>

                  <label htmlFor="codigo-lote">Código original del fabricante</label>
                  <input
                    id="codigo-lote"
                    type="text"
                    value={codigoEscaneado}
                    placeholder="Escanea o escribe el código del fabricante"
                    onChange={(event) => {
                      setCodigoEscaneado(event.target.value);
                      setLotesEncontrados([]);
                      setLoteSeleccionado(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void buscarLotePorCodigo();
                      }
                    }}
                    autoComplete="off"
                  />

                  <div className="solicitud-botones-codigo">
                    <button
                      type="button"
                      className="solicitud-btn-camara"
                      onClick={() => void iniciarCamaraCodigo("solicitud")}
                    >
                      <span aria-hidden="true">▣</span> Abrir cámara
                    </button>

                    <button
                      type="button"
                      className="solicitud-btn-buscar"
                      onClick={buscarLotePorCodigo}
                      disabled={buscandoLote || !codigoEscaneado.trim()}
                    >
                      {buscandoLote ? "Buscando..." : "Buscar lote"}
                    </button>
                  </div>

                  {lotesEncontrados.length > 1 && (
                    <div>
                      <label htmlFor="seleccionar-lote">Selecciona el lote</label>
                      <select
                        id="seleccionar-lote"
                        value={loteSeleccionado?.id_lote ?? ""}
                        onChange={(event) => {
                          const lote = lotesEncontrados.find(
                            (item) => item.id_lote === Number(event.target.value)
                          );
                          setLoteSeleccionado(lote || null);
                        }}
                      >
                        <option value="">Seleccionar lote</option>
                        {lotesEncontrados.map((lote) => (
                          <option key={lote.id_lote} value={lote.id_lote}>
                            Lote #{lote.id_lote} · {lote.nombre_proveedor} ·
                            Vence: {String(lote.fecha_vencimiento).slice(0, 10)} ·
                            Disponibles: {lote.cantidad_disponible}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {loteSeleccionado && (
                    <small>
                      Lote #{loteSeleccionado.id_lote} seleccionado. Vence el {String(loteSeleccionado.fecha_vencimiento).slice(0, 10)}.
                      Disponibles: {loteSeleccionado.cantidad_disponible}.
                    </small>
                  )}
                </div>
              )}

              {materialSeleccionado.controla_serie && (
                <div className="solicitud-cantidad">
                  <label>Selecciona las herramientas que necesitas</label>
                  {cargandoSeriesSolicitud ? (
                    <p>Consultando herramientas disponibles...</p>
                  ) : seriesDisponiblesSolicitud.length === 0 ? (
                    <p className="solicitud-series-sin-disponibles">
                      No hay herramientas disponibles para préstamo en este momento.
                      Comunícate con el Coordinador si necesitas solicitar una.
                    </p>
                  ) : (
                    <div
                      className="solicitud-series-lista"
                      style={{ display: "grid", gridTemplateColumns: "1fr", gap: "10px", width: "100%" }}
                    >
                      {seriesDisponiblesSolicitud.map((serie) => {
                        const seleccionada = seriesSeleccionadas.some(
                          (item) => item.id_serie === serie.id_serie
                        );
                        return (
                          <label
                            key={serie.id_serie}
                            className="solicitud-serie-item"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                              width: "100%",
                              boxSizing: "border-box",
                              padding: "11px 13px",
                              border: seleccionada ? "1px solid #00634a" : "1px solid #d9e3dd",
                              borderRadius: "9px",
                              background: seleccionada ? "#edf7f1" : "#ffffff",
                              cursor: "pointer",
                              margin: 0,
                            }}
                          >
                            <input
                              type="checkbox"
                              style={{
                                appearance: "none",
                                WebkitAppearance: "none",
                                width: "18px",
                                height: "18px",
                                minWidth: "18px",
                                margin: 0,
                                border: seleccionada ? "1.5px solid #00634a" : "1.5px solid #9aa9a0",
                                borderRadius: "5px",
                                backgroundColor: seleccionada ? "#00634a" : "#ffffff",
                                backgroundImage: seleccionada
                                  ? 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 16 16%27%3E%3Cpath d=%27M3 8.2 6.4 11.5 13 4.8%27 fill=%27none%27 stroke=%27white%27 stroke-width=%272%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E")'
                                  : "none",
                                backgroundPosition: "center",
                                backgroundRepeat: "no-repeat",
                                backgroundSize: "13px 13px",
                                boxShadow: "none",
                                outline: "none",
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                              checked={seleccionada}
                              onChange={(event) => {
                                const nuevas = event.target.checked
                                  ? [...seriesSeleccionadas, serie]
                                  : seriesSeleccionadas.filter(
                                      (item) => item.id_serie !== serie.id_serie
                                    );
                                setSeriesSeleccionadas(nuevas);
                                setCantidad(nuevas.length);
                              }}
                            />
                            <span style={{ display: "flex", alignItems: "center", gap: "9px", flexWrap: "wrap" }}>
                              <strong style={{ color: "#24352b", fontSize: "14px" }}>{serie.numero_serie}</strong>
                              <small style={{ color: "#247443", background: "#e8f5ec", padding: "3px 8px", borderRadius: "20px", fontSize: "11px" }}>Disponible</small>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <small>
                    {seriesDisponiblesSolicitud.length} herramientas disponibles · {seriesSeleccionadas.length} seleccionadas
                  </small>
                </div>
              )}

              {(!materialSeleccionado.controla_vencimiento || loteSeleccionado) &&
                (!materialSeleccionado.controla_serie || seriesSeleccionadas.length > 0) && (
                <div className="solicitud-cantidad">
                  <label htmlFor="cantidad-solicitada">Cantidad</label>
                  <input
                    id="cantidad-solicitada"
                    type="number"
                    min="1"
                    max={materialSeleccionado.controla_serie ? seriesDisponiblesSolicitud.length : loteSeleccionado ? loteSeleccionado.cantidad_disponible : materialSeleccionado.stock_actual}
                    value={cantidad}
                    readOnly={materialSeleccionado.controla_serie}
                    onChange={(event) =>
                      setCantidad(event.target.value === "" ? 0 : Number(event.target.value))
                    }
                  />
                  <small>{materialSeleccionado.controla_serie ? "Se calcula según las herramientas seleccionadas" : `Ingresa la cantidad en ${materialSeleccionado.unidad_medida || "unidad"}(es)`}</small>
                </div>
              )}

              <div className="solicitud-acciones">
                <button
                  type="button"
                  className="solicitud-btn-confirmar"
                  disabled={
                    cargandoSeriesSolicitud ||
                    (materialSeleccionado.controla_serie &&
                      (seriesDisponiblesSolicitud.length === 0 || seriesSeleccionadas.length === 0 || cantidad !== seriesSeleccionadas.length)) ||
                    (materialSeleccionado.controla_vencimiento && !loteSeleccionado) ||
                    !Number.isInteger(cantidad) ||
                    cantidad < 1 ||
                    (materialSeleccionado.controla_serie && cantidad !== seriesSeleccionadas.length) ||
                    (!materialSeleccionado.controla_serie && cantidad > (loteSeleccionado
                      ? loteSeleccionado.cantidad_disponible
                      : materialSeleccionado.stock_actual))
                  }
                  onClick={() => {
                    if (
                      !Number.isInteger(cantidad) ||
                      cantidad < 1 ||
                      (!materialSeleccionado.controla_serie && cantidad > (loteSeleccionado
                        ? loteSeleccionado.cantidad_disponible
                        : materialSeleccionado.stock_actual)) ||
                      (materialSeleccionado.controla_vencimiento && !loteSeleccionado) ||
                      (materialSeleccionado.controla_serie && seriesSeleccionadas.length === 0) ||
                      (materialSeleccionado.controla_serie && cantidad !== seriesSeleccionadas.length)
                    ) {
                      setMensaje(
                        materialSeleccionado.controla_vencimiento && !loteSeleccionado
                          ? "Debes buscar y seleccionar un lote disponible"
                          : materialSeleccionado.controla_serie && seriesSeleccionadas.length === 0
                            ? "Debes seleccionar al menos una herramienta disponible"
                            : materialSeleccionado.controla_serie && cantidad !== seriesSeleccionadas.length
                              ? "La cantidad debe coincidir con las herramientas seleccionadas"
                              : "La cantidad solicitada no es válida"
                      );
                      setTipoMensaje("error");
                      return;
                    }

                    setConfirmarPrestamo(true);
                  }}
                >
                  Confirmar préstamo
                </button>

                <button
                  type="button"
                  className="solicitud-btn-cancelar"
                  onClick={() => {
                    setMaterialSeleccionado(null);
                    setCantidad(1);
                    setCodigoEscaneado("");
                    setLotesEncontrados([]);
                    setLoteSeleccionado(null);
                    setSeriesSeleccionadas([]);
                    setSeriesDisponiblesSolicitud([]);
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {mostrarCamaraCodigo && (
          <div className="solicitud-overlay" style={{ zIndex: 3000 }}>
            <div className="solicitud-modal" role="dialog" aria-modal="true" aria-label="Escanear código">
              <div className="solicitud-encabezado">
                <span>Escáner de códigos</span>
                <h2>{contextoCamara === "registro" ? "Registrar lote" : contextoCamara === "solicitud" ? "Buscar lote" : contextoCamara === "nuevaSerie" ? "Registrar herramienta" : "Identificar herramienta"}</h2>
              </div>
              <video
                ref={videoCodigoRef}
                autoPlay
                muted
                playsInline
                style={{ width: "100%", maxHeight: "320px", borderRadius: "12px", background: "#111" }}
              />
              <p>Ubica el código QR o de barras dentro de la cámara. Al detectarlo, el contenido se copiará automáticamente al campo de código.</p>
              <button
                type="button"
                className="solicitud-btn-cancelar"
                onClick={detenerCamaraCodigo}
              >
                Cerrar cámara
              </button>
            </div>
          </div>
        )}

        {/* ==================================
            CATÁLOGO AGRUPADO POR CATEGORÍA
        ================================== */}

        <div>
          {materialesFiltrados.length === 0 ? (
            <p className="catalogo-sin-resultados">
              No se encontraron materiales para los filtros seleccionados.
            </p>
          ) : (
            Object.entries(materialesPorCategoria).map(
              ([categoria, materialesCategoria]) => (
                <section
                  key={categoria}
                  className="categoria-section"
                >
                  <h2 className="categoria-titulo">
                    {categoria}
                  </h2>

                  <div className="card-grid">
                    {materialesCategoria.map((material) => (
                      <Card
                        key={material.id_material}
                        title={material.nombre_material}
                      >
                        <div className="card-body">
                          <p className="card-text">
                            {material.descripcion_material}
                          </p>

                          <p className="card-text">
                            <strong>Stock actual:</strong>{" "}
                            {formatearCantidad(material.stock_actual)} {material.unidad_medida || "unidad"}
                          </p>

                          <p className="card-text">
                            <strong>Stock mínimo:</strong>{" "}
                            {formatearCantidad(material.stock_minimo)} {material.unidad_medida || "unidad"}
                          </p>

                          {material.stock_actual === 0 && (
                            <p className="card-text">
                              Sin existencias
                            </p>
                          )}

                          {material.stock_actual > 0 &&
                            material.stock_actual <= material.stock_minimo && (
                              <p className="card-text">
                                Stock bajo
                              </p>
                            )}

                          <div
                            className="acciones-material"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "flex-end",
                              flexWrap: "wrap",
                              gap: "7px",
                              width: "100%",
                              gridColumn: "1 / -1",
                              marginTop: "10px",
                            }}
                          >
                            {esCoordinador && material.controla_vencimiento && (
                              <button
                                type="button"
                                className="btn btn-editar"
                                style={{
                                  minHeight: "32px",
                                  margin: 0,
                                  padding: "7px 11px",
                                  whiteSpace: "nowrap",
                                  flex: "0 1 auto",
                                }}
                                onClick={() => void abrirGestionLotes(material)}
                              >
                                Gestionar lotes
                              </button>
                            )}

                            {esCoordinador && (
                              <button
                                type="button"
                                className="btn btn-editar"
                                style={{
                                  minHeight: "32px",
                                  margin: 0,
                                  padding: "7px 13px",
                                  whiteSpace: "nowrap",
                                  flex: "0 0 auto",
                                }}
                                onClick={() =>
                                  setMaterialEditando({ ...material })
                                }
                              >
                                Editar
                              </button>
                            )}

                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{
                                minHeight: "32px",
                                margin: 0,
                                padding: "7px 14px",
                                whiteSpace: "nowrap",
                                flex: "0 0 auto",
                              }}
                              disabled={material.stock_actual <= 0}
                              onClick={() => {
                                setMaterialSeleccionado(material);
                                setCantidad(1);
                                setCodigoEscaneado("");
                                setTipoCodigoSolicitud("QR");
                                setLotesEncontrados([]);
                                setLoteSeleccionado(null);
                                setSeriesSeleccionadas([]);
                                setSeriesDisponiblesSolicitud([]);
                              }}
                            >
                              Solicitar
                            </button>
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>
                </section>
              )
            )
          )}
        </div>
      </div>

      <Footer />
    </div>
  );
}

export default Productos;