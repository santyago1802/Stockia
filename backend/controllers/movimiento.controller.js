const movimientoService = require("../services/movimiento.service");

// ==========================================
// VALIDAR CANTIDAD DECIMAL
// ==========================================

const validarCantidadDecimal = (valor) => {
  if (
    valor === null ||
    valor === undefined ||
    typeof valor === "boolean"
  ) {
    return null;
  }

  const texto = String(valor).trim();

  // Permite números positivos con máximo 3 decimales.
  if (!/^\d+(?:\.\d{1,3})?$/.test(texto)) {
    return null;
  }

  const cantidad = Number(texto);

  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    return null;
  }

  // NUMERIC(14,3): máximo 11 dígitos enteros.
  const parteEntera = texto.split(".")[0].replace(/^0+/, "");

  if (parteEntera.length > 11) {
    return null;
  }

  return cantidad;
};

// ==========================================
// VALIDAR IDENTIFICADORES
// ==========================================

const validarId = (valor, opcional = false) => {
  if (
    opcional &&
    (valor === undefined || valor === null || valor === "")
  ) {
    return null;
  }

  const id = Number(valor);

  if (!Number.isInteger(id) || id <= 0) {
    return undefined;
  }

  return id;
};

// ==========================================
// CONSULTAR MOVIMIENTOS Y RESUMEN
// ==========================================

const obtenerMovimientos = async (req, res) => {
  try {
    const { mes, anio, tipo } = req.query;

    if (mes !== undefined) {
      const numeroMes = Number(mes);

      if (!Number.isInteger(numeroMes) || numeroMes < 1 || numeroMes > 12) {
        return res.status(400).json({
          mensaje: "El mes debe ser un número entre 1 y 12",
        });
      }
    }

    if (anio !== undefined) {
      const numeroAnio = Number(anio);

      if (
        !Number.isInteger(numeroAnio) ||
        numeroAnio < 2000 ||
        numeroAnio > 2100
      ) {
        return res.status(400).json({
          mensaje: "El año no es válido",
        });
      }
    }

    if (
      tipo !== undefined &&
      !["entrada", "salida"].includes(String(tipo).toLowerCase())
    ) {
      return res.status(400).json({
        mensaje: "El tipo debe ser entrada o salida",
      });
    }

    const filtros = {
      mes: mes ? Number(mes) : null,
      anio: anio ? Number(anio) : null,
      tipo: tipo ? String(tipo).toLowerCase() : null,
    };

    const movimientos =
      await movimientoService.obtenerMovimientos(filtros);

    const resumen =
      await movimientoService.obtenerResumenMovimientos(filtros);

    return res.json({
      movimientos,
      resumen,
    });
  } catch (error) {
    console.error("Error al consultar movimientos:", error);

    return res.status(500).json({
      mensaje: "Error al consultar los movimientos",
    });
  }
};

// ==========================================
// REGISTRAR ENTRADA DE INVENTARIO
// ==========================================

const registrarEntrada = async (req, res) => {
  try {
    const {
      id_material,
      id_detalle_proveedor,
      id_lote,
      id_serie,
      cantidad,
      observacion,
    } = req.body;

    const idMaterial = validarId(id_material);
    const idDetalleProveedor = validarId(id_detalle_proveedor);
    const idLote = validarId(id_lote, true);
    const idSerie = validarId(id_serie, true);
    const cantidadEntrada = validarCantidadDecimal(cantidad);

    if (idMaterial === undefined) {
      return res.status(400).json({
        mensaje: "Debes seleccionar un material válido",
      });
    }

    if (idDetalleProveedor === undefined || idDetalleProveedor === null) {
      return res.status(400).json({
        mensaje: "Debes seleccionar el detalle de proveedor del material",
      });
    }

    if (idLote === undefined) {
      return res.status(400).json({
        mensaje: "El lote seleccionado no es válido",
      });
    }

    if (idSerie === undefined) {
      return res.status(400).json({
        mensaje: "La serie seleccionada no es válida",
      });
    }

    if (idLote !== null && idSerie !== null) {
      return res.status(400).json({
        mensaje: "No puedes registrar un movimiento con lote y serie al mismo tiempo",
      });
    }

    if (cantidadEntrada === null) {
      return res.status(400).json({
        mensaje: "La cantidad debe ser mayor que cero y tener máximo 3 decimales",
      });
    }

    if (
      observacion !== undefined &&
      (typeof observacion !== "string" || observacion.length > 500)
    ) {
      return res.status(400).json({
        mensaje: "La observación no puede superar los 500 caracteres",
      });
    }

    const idUsuario = validarId(req.usuario?.id_usuario);

    if (idUsuario === undefined || idUsuario === null) {
      return res.status(401).json({
        mensaje: "No se pudo identificar al usuario de la sesión",
      });
    }

    const movimiento = await movimientoService.registrarEntrada({
      id_material: idMaterial,
      id_detalle_proveedor: idDetalleProveedor,
      id_lote: idLote,
      id_serie: idSerie,
      cantidad: cantidadEntrada,
      observacion: observacion?.trim() || "Reposición de inventario",
      id_usuario: idUsuario,
    });

    return res.status(201).json({
      mensaje: "Entrada de inventario registrada correctamente",
      movimiento,
    });
  } catch (error) {
    console.error("Error al registrar entrada:", error);

    if (error.code === "23503") {
      return res.status(400).json({
        mensaje: "El material, proveedor, lote, serie o usuario seleccionado no existe o no corresponde",
      });
    }

    // Errores de validación lanzados por los triggers de PostgreSQL.
    if (error.code === "P0001") {
      return res.status(400).json({
        mensaje: error.message || "La entrada no cumple las reglas del inventario",
      });
    }

    if (error.code === "23514") {
      return res.status(400).json({
        mensaje: "La entrada no cumple las restricciones del inventario",
      });
    }

    return res.status(500).json({
      mensaje: "No se pudo registrar la entrada de inventario",
    });
  }
};

// ==========================================
// REGISTRAR SALIDA DIRECTA DE CONSUMIBLE
// ==========================================

const registrarSalidaConsumible = async (req, res) => {
  try {
    const { id_material, id_detalle_proveedor, cantidad, observacion } = req.body;

    const idMaterial = validarId(id_material);
    const idDetalleProveedor = validarId(id_detalle_proveedor);
    const cantidadSalida = validarCantidadDecimal(cantidad);
    const idUsuario = validarId(req.usuario?.id_usuario);

    if (idMaterial === undefined) {
      return res.status(400).json({ mensaje: "Debes seleccionar un material válido" });
    }
    if (idDetalleProveedor === undefined) {
      return res.status(400).json({ mensaje: "Debes seleccionar un proveedor válido" });
    }
    if (cantidadSalida === null) {
      return res.status(400).json({
        mensaje: "La cantidad debe ser mayor que cero y tener máximo 3 decimales",
      });
    }
    if (typeof observacion !== "string" || !observacion.trim() || observacion.trim().length > 500) {
      return res.status(400).json({
        mensaje: "La observación es obligatoria y no puede superar los 500 caracteres",
      });
    }
    if (idUsuario === undefined) {
      return res.status(401).json({ mensaje: "No se pudo identificar al usuario de la sesión" });
    }

    const movimiento = await movimientoService.registrarSalidaConsumible({
      id_material: idMaterial,
      id_detalle_proveedor: idDetalleProveedor,
      cantidad: cantidadSalida,
      observacion: observacion.trim(),
      id_usuario: idUsuario,
    });

    return res.status(201).json({
      mensaje: "Salida de consumible registrada correctamente",
      movimiento,
    });
  } catch (error) {
    console.error("Error al registrar salida de consumible:", error);

    if (error.status === 400) {
      return res.status(400).json({ mensaje: error.message });
    }
    if (error.code === "P0001") {
      return res.status(400).json({
        mensaje: error.message || "No hay existencias suficientes para registrar la salida",
      });
    }
    if (error.code === "23503" || error.code === "23514") {
      return res.status(400).json({
        mensaje: "La salida no cumple las reglas del inventario",
      });
    }

    return res.status(500).json({ mensaje: "No se pudo registrar la salida del consumible" });
  }
};

// ==========================================
// MOVIMIENTOS RECIENTES PARA MI PERFIL
// ==========================================

const obtenerMovimientosPorUsuario = async (req, res) => {
  try {
    const idUsuario = validarId(req.usuario?.id_usuario);

    if (idUsuario === undefined || idUsuario === null) {
      return res.status(401).json({
        mensaje: "No se pudo identificar al usuario de la sesión",
      });
    }

    const movimientos =
      await movimientoService.obtenerMovimientosPorUsuario(idUsuario);

    return res.json({
      mensaje: "Movimientos recientes consultados correctamente",
      movimientos,
    });
  } catch (error) {
    console.error("Error al consultar movimientos recientes:", error);

    return res.status(500).json({
      mensaje: "No se pudieron consultar los movimientos recientes",
    });
  }
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  obtenerMovimientos,
  registrarEntrada,
  registrarSalidaConsumible,
  obtenerMovimientosPorUsuario,
};