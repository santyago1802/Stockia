
const materialModel = require("../models/material.model");

// ==========================================
// OBTENER MATERIALES
// ==========================================

const obtenerMateriales = () => {
  return materialModel.obtenerMateriales();
};

// ==========================================
// REGISTRAR MATERIAL O ENTRADA
// ==========================================

const crearMaterial = (
  nombre_material,
  descripcion_material,
  id_categoria,
  id_proveedor,
  stock_minimo,
  cantidad,
  controla_vencimiento,
  controla_serie = false
) => {
  return materialModel.crearMaterial(
    nombre_material,
    descripcion_material,
    id_categoria,
    id_proveedor,
    stock_minimo,
    cantidad,
    controla_vencimiento,
    controla_serie
  );
};

// ==========================================
// ACTUALIZAR MATERIAL
// ==========================================

const actualizarMaterial = (
  id,
  nombre_material,
  descripcion_material,
  id_categoria,
  stock_minimo,
  controla_vencimiento,
  controla_serie = false
) => {
  return materialModel.actualizarMaterial(
    id,
    nombre_material,
    descripcion_material,
    id_categoria,
    stock_minimo,
    controla_vencimiento,
    controla_serie
  );
};

// ==========================================
// CONSULTAR PROVEEDORES POR MATERIAL
// ==========================================

const obtenerProveedoresPorMaterial = (id_material) => {
  return materialModel.obtenerProveedoresPorMaterial(id_material);
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  obtenerMateriales,
  crearMaterial,
  actualizarMaterial,
  obtenerProveedoresPorMaterial,
};
