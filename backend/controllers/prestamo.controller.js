
const prestamoService = require("../services/prestamo.service");

// ==========================================
// REGISTRAR PRÉSTAMO
// ==========================================

const crearPrestamo = async (req, res) => {
  try {
    const {
      id_material,
      cantidad,
      id_lote,
      id_serie,
      id_detalle_proveedor,
    } = req.body;

    // El usuario se obtiene del JWT.
    const id_usuario = req.usuario.id_usuario;

    // ==========================================
    // VALIDAR MATERIAL
    // ==========================================

    if (!Number.isInteger(Number(id_material)) || Number(id_material) <= 0) {
      return res.status(400).json({
        mensaje: "El material seleccionado no es válido",
      });
    }

    // ==========================================
    // VALIDAR CANTIDAD
    // ==========================================

    if (!Number.isInteger(Number(cantidad)) || Number(cantidad) <= 0) {
      return res.status(400).json({
        mensaje: "La cantidad debe ser un número entero mayor que 0",
      });
    }

    // ==========================================
    // VALIDAR LOTE
    // ==========================================

    let idLoteValidado = null;

    if (id_lote !== undefined && id_lote !== null) {
      if (!Number.isInteger(Number(id_lote)) || Number(id_lote) <= 0) {
        return res.status(400).json({
          mensaje: "El lote seleccionado no es válido",
        });
      }

      idLoteValidado = Number(id_lote);
    }

    // ==========================================
    // VALIDAR NÚMERO DE SERIE
    // ==========================================

    let idSerieValidado = null;

    if (id_serie !== undefined && id_serie !== null) {
      if (!Number.isInteger(Number(id_serie)) || Number(id_serie) <= 0) {
        return res.status(400).json({
          mensaje: "El número de serie seleccionado no es válido",
        });
      }

      idSerieValidado = Number(id_serie);
    }

    // ==========================================
    // VALIDAR PROVEEDOR
    // ==========================================

    let idDetalleProveedorValidado = null;

    if (
      id_detalle_proveedor !== undefined &&
      id_detalle_proveedor !== null
    ) {
      if (
        !Number.isInteger(Number(id_detalle_proveedor)) ||
        Number(id_detalle_proveedor) <= 0
      ) {
        return res.status(400).json({
          mensaje: "El proveedor seleccionado no es válido",
        });
      }

      idDetalleProveedorValidado = Number(id_detalle_proveedor);
    }

    // ==========================================
    // VALIDAR LOTE Y SERIE
    // ==========================================

    if (idLoteValidado !== null && idSerieValidado !== null) {
      return res.status(400).json({
        mensaje:
          "No puedes seleccionar un lote y un número de serie al mismo tiempo",
      });
    }

    // ==========================================
    // REGISTRAR PRÉSTAMO
    // ==========================================

    const id_prestamo = await prestamoService.crearPrestamo(
      id_usuario,
      Number(id_material),
      Number(cantidad),
      idLoteValidado,
      idSerieValidado,
      idDetalleProveedorValidado
    );

    return res.status(201).json({
      mensaje: "Préstamo registrado correctamente",
      id_prestamo,
    });

  } catch (error) {
    console.error("Error al registrar préstamo:", error);

    return res.status(error.status || 500).json({
      mensaje: error.status
        ? error.message
        : "No se pudo registrar el préstamo",
    });
  }
};

// ==========================================
// CONSULTAR PRÉSTAMOS
// ==========================================

const obtenerPrestamos = async (req, res) => {
  try {
    const id_usuario = req.usuario.id_usuario;
    const rol = req.usuario.rol;

    const prestamos = await prestamoService.obtenerPrestamos(
      id_usuario,
      rol
    );

    return res.json(prestamos);

  } catch (error) {
    console.error("Error al obtener préstamos:", error);

    return res.status(error.status || 500).json({
      mensaje: error.status
        ? error.message
        : "No se pudieron consultar los préstamos",
    });
  }
};

// ==========================================
// CONSULTAR HISTORIAL PARA MI PERFIL
// ==========================================

const obtenerHistorialPorUsuario = async (req, res) => {
  try {
    const id_usuario = req.usuario.id_usuario;

    const historial = await prestamoService.obtenerHistorialPorUsuario(
      id_usuario
    );

    return res.json({
      mensaje: "Historial consultado correctamente",
      historial,
    });

  } catch (error) {
    console.error("Error al consultar historial:", error);

    return res.status(error.status || 500).json({
      mensaje: error.status
        ? error.message
        : "No se pudo consultar el historial",
    });
  }
};

// ==========================================
// DEVOLVER PRÉSTAMO
// ==========================================

const devolverPrestamo = async (req, res) => {
  try {
    const { id } = req.params;
    const id_usuario = req.usuario.id_usuario;

    if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
      return res.status(400).json({
        mensaje: "El ID del préstamo no es válido",
      });
    }

    await prestamoService.devolverPrestamo(
      Number(id),
      id_usuario
    );

    return res.json({
      mensaje: "Préstamo devuelto correctamente",
    });

  } catch (error) {
    console.error("Error al devolver préstamo:", error);

    return res.status(error.status || 500).json({
      mensaje: error.status
        ? error.message
        : "Error al devolver el préstamo",
    });
  }
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  crearPrestamo,
  obtenerPrestamos,
  obtenerHistorialPorUsuario,
  devolverPrestamo,
};
