
const prestamoModel = require("../models/prestamo.model");

// ==========================================
// CREAR PRÉSTAMO
// ==========================================

const crearPrestamo = async (
  id_usuario,
  id_material,
  cantidad,
  id_lote = null,
  id_serie = null,
  id_detalle_proveedor = null
) => {
  return await prestamoModel.crearPrestamo(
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

const obtenerPrestamos = async (id_usuario, rol) => {
  return await prestamoModel.obtenerPrestamos(
    id_usuario,
    rol
  );
};

// ==========================================
// REGISTRAR DEVOLUCIÓN PARCIAL
// ==========================================

const devolverPrestamo = async (
  id,
  id_usuario,
  detalles,
  observacion = null
) => {
  return await prestamoModel.devolverPrestamo(
    id,
    id_usuario,
    detalles,
    observacion
  );
};

// ==========================================
// HISTORIAL POR USUARIO
// ==========================================

const obtenerHistorialPorUsuario = async (id_usuario) => {
  return await prestamoModel.obtenerHistorialPorUsuario(
    id_usuario
  );
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  crearPrestamo,
  obtenerPrestamos,
  devolverPrestamo,
  obtenerHistorialPorUsuario,
};
