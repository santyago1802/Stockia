const serieService = require("../services/serie.service");

// ==========================================
// ESTADOS FÍSICOS PERMITIDOS
// ==========================================

const ESTADOS_FISICOS = [
  "bueno",
  "regular",
  "danado",
  "inservible",
];

// ==========================================
// CONSULTAR SERIES DE UN MATERIAL
// ==========================================

const obtenerSeriesPorMaterial = async (req, res) => {
  try {
    const { id_material } = req.params;

    if (
      !Number.isInteger(Number(id_material)) ||
      Number(id_material) <= 0
    ) {
      return res.status(400).json({
        mensaje: "El ID del material no es válido",
      });
    }

    const series = await serieService.obtenerSeriesPorMaterial(
      Number(id_material)
    );

    return res.json({
      mensaje: "Series consultadas correctamente",
      series,
    });

  } catch (error) {
    console.error("Error al consultar series:", error);

    return res.status(error.status || 500).json({
      mensaje: error.message || "No se pudieron consultar las series",
    });
  }
};

// ==========================================
// REGISTRAR NUEVA HERRAMIENTA POR SERIE
// ==========================================

const registrarSerie = async (req, res) => {
  try {
    const {
      id_material,
      id_detalle_proveedor,
      numero_serie,
      codigo_producto,
      tipo_codigo,
      observaciones,
    } = req.body;

    // VALIDAR IDs

    if (
      !Number.isInteger(Number(id_material)) ||
      Number(id_material) <= 0
    ) {
      return res.status(400).json({
        mensaje: "El ID del material no es válido",
      });
    }

    if (
      !Number.isInteger(Number(id_detalle_proveedor)) ||
      Number(id_detalle_proveedor) <= 0
    ) {
      return res.status(400).json({
        mensaje: "Debes seleccionar un proveedor válido",
      });
    }

    // VALIDAR NÚMERO DE SERIE

    if (
      typeof numero_serie !== "string" ||
      numero_serie.trim().length === 0 ||
      numero_serie.trim().length > 150
    ) {
      return res.status(400).json({
        mensaje:
          "El número de serie es obligatorio y no puede superar 150 caracteres",
      });
    }

    // VALIDAR CÓDIGO DEL PRODUCTO

    if (
      typeof codigo_producto !== "string" ||
      codigo_producto.trim().length === 0 ||
      codigo_producto.trim().length > 150
    ) {
      return res.status(400).json({
        mensaje:
          "El código del producto es obligatorio y no puede superar 150 caracteres",
      });
    }

    // VALIDAR TIPO DE CÓDIGO

    const tipoRecibido = String(
      tipo_codigo || ""
    ).trim().toLowerCase();

    let tipoValidado;

    if (tipoRecibido === "qr") {
      tipoValidado = "QR";
    } else if (
      tipoRecibido === "barras" ||
      tipoRecibido === "código de barras" ||
      tipoRecibido === "codigo de barras"
    ) {
      tipoValidado = "barras";
    } else {
      return res.status(400).json({
        mensaje: "El tipo de código debe ser QR o barras",
      });
    }

    // VALIDAR OBSERVACIONES

    const observacionesValidadas =
      observaciones === undefined ||
      observaciones === null ||
      String(observaciones).trim() === ""
        ? null
        : String(observaciones).trim();

    // REGISTRAR

    const serie = await serieService.registrarSerie({
      id_material: Number(id_material),
      id_detalle_proveedor: Number(id_detalle_proveedor),
      numero_serie: numero_serie.trim(),
      codigo_producto: codigo_producto.trim(),
      tipo_codigo: tipoValidado,
      observaciones: observacionesValidadas,
    });

    return res.status(201).json({
      mensaje: "Herramienta registrada correctamente",
      serie,
    });

  } catch (error) {
    console.error("Error al registrar herramienta:", error);

    if (error.code === "23505") {
      return res.status(400).json({
        mensaje:
          "Ya existe una herramienta con ese número de serie o código",
      });
    }

    return res.status(error.status || 500).json({
      mensaje: error.message || "No se pudo registrar la herramienta",
    });
  }
};

// ==========================================
// ACTUALIZAR IDENTIFICADOR DE UNA SERIE
// ==========================================

const actualizarSerie = async (req, res) => {
  try {
    const { id_serie } = req.params;

    const {
      numero_serie,
      codigo_producto,
      tipo_codigo,
    } = req.body;

    if (
      !Number.isInteger(Number(id_serie)) ||
      Number(id_serie) <= 0
    ) {
      return res.status(400).json({
        mensaje: "El ID de la serie no es válido",
      });
    }

    if (
      typeof numero_serie !== "string" ||
      numero_serie.trim().length === 0 ||
      numero_serie.trim().length > 150
    ) {
      return res.status(400).json({
        mensaje:
          "El número de serie es obligatorio y no puede superar 150 caracteres",
      });
    }

    const codigoValidado =
      codigo_producto === undefined ||
      codigo_producto === null ||
      String(codigo_producto).trim() === ""
        ? numero_serie.trim()
        : String(codigo_producto).trim();

    if (codigoValidado.length > 150) {
      return res.status(400).json({
        mensaje: "El código no puede superar 150 caracteres",
      });
    }

    const tipoRecibido = String(
      tipo_codigo || "barras"
    ).trim().toLowerCase();

    let tipoValidado;

    if (tipoRecibido === "qr") {
      tipoValidado = "QR";
    } else if (tipoRecibido === "barras") {
      tipoValidado = "barras";
    } else {
      return res.status(400).json({
        mensaje: "El tipo de código debe ser QR o barras",
      });
    }

    const serie = await serieService.actualizarSerie({
      id_serie: Number(id_serie),
      numero_serie: numero_serie.trim(),
      codigo_producto: codigoValidado,
      tipo_codigo: tipoValidado,
    });

    return res.json({
      mensaje: "Identificador actualizado correctamente",
      serie,
    });

  } catch (error) {
    console.error("Error al actualizar serie:", error);

    if (error.code === "23505") {
      return res.status(400).json({
        mensaje:
          "Ya existe otra herramienta de este material con ese número de serie",
      });
    }

    return res.status(error.status || 500).json({
      mensaje: error.message || "No se pudo actualizar el identificador",
    });
  }
};

// ==========================================
// ACTUALIZAR ESTADO FÍSICO DE UNA SERIE
// ==========================================

const actualizarEstadoFisicoSerie = async (req, res) => {
  try {
    const { id_serie } = req.params;
    const { estado_fisico } = req.body;

    if (
      !Number.isInteger(Number(id_serie)) ||
      Number(id_serie) <= 0
    ) {
      return res.status(400).json({
        mensaje: "El ID de la serie no es válido",
      });
    }

    if (
      typeof estado_fisico !== "string" ||
      !ESTADOS_FISICOS.includes(estado_fisico)
    ) {
      return res.status(400).json({
        mensaje:
          "El estado físico debe ser bueno, regular, danado o inservible",
      });
    }

    const serie =
      await serieService.actualizarEstadoFisicoSerie({
        id_serie: Number(id_serie),
        estado_fisico,
      });

    return res.json({
      mensaje: "Estado físico actualizado correctamente",
      serie,
    });

  } catch (error) {
    console.error(
      "Error al actualizar estado físico de la serie:",
      error
    );

    return res.status(error.status || 500).json({
      mensaje:
        error.message ||
        "No se pudo actualizar el estado físico de la herramienta",
    });
  }
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  obtenerSeriesPorMaterial,
  registrarSerie,
  actualizarSerie,
  actualizarEstadoFisicoSerie,
};
