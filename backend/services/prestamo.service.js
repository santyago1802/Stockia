
const prestamoModel = require("../models/prestamo.model");

// ==========================================
// REGISTRAR PRÉSTAMO
// ==========================================

const crearPrestamo = (
  id_usuario,
  id_material,
  cantidad,
  id_lote = null,
  id_serie = null,
  id_detalle_proveedor = null
) => {
  return prestamoModel.crearPrestamo(
    id_usuario,
    id_material,
    cantidad,
    id_lote,
    id_serie,
    id_detalle_proveedor
  );
};

// ==========================================
// CONSULTAR PRÉSTAMOS
// ==========================================

const obtenerPrestamos = (id_usuario, rol) => {
  return prestamoModel.obtenerPrestamos(
    id_usuario,
    rol
  );
};

// ==========================================
// CONSULTAR HISTORIAL
// ==========================================

const obtenerHistorialPorUsuario = (id_usuario) => {
  return prestamoModel.obtenerHistorialPorUsuario(
    id_usuario
  );
};

// ==========================================
// DEVOLVER PRÉSTAMO
// ==========================================

const devolverPrestamo = (id, id_usuario) => {
  return prestamoModel.devolverPrestamo(
    id,
    id_usuario
  );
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
