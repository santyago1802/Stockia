
const serieService = require("../services/serie.service");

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

    // ==========================================
    // VALIDAR ID
    // ==========================================

    if (
      !Number.isInteger(Number(id_serie)) ||
      Number(id_serie) <= 0
    ) {
      return res.status(400).json({
        mensaje: "El ID de la serie no es válido",
      });
    }

    // ==========================================
    // VALIDAR NÚMERO DE SERIE
    // ==========================================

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

    // ==========================================
    // VALIDAR CÓDIGO DEL PRODUCTO
    // ==========================================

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

    // ==========================================
    // VALIDAR TIPO DE CÓDIGO
    // ==========================================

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

    // ==========================================
    // ACTUALIZAR SERIE
    // ==========================================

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
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  obtenerSeriesPorMaterial,
  actualizarSerie,
};
