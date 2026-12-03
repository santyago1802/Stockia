const serieModel = require("../models/serie.model");

// ==========================================
// CONSULTAR SERIES DE UN MATERIAL
// ==========================================

const obtenerSeriesPorMaterial = (id_material) => {
  return serieModel.obtenerSeriesPorMaterial(id_material);
};

// ==========================================
// REGISTRAR NUEVA HERRAMIENTA POR SERIE
// ==========================================

const registrarSerie = (datos) => {
  return serieModel.registrarSerie(datos);
};

// ==========================================
// ACTUALIZAR IDENTIFICADOR DE UNA SERIE
// ==========================================

const actualizarSerie = (datos) => {
  return serieModel.actualizarSerie(datos);
};

// ==========================================
// ACTUALIZAR ESTADO FÍSICO DE UNA SERIE
// ==========================================

const actualizarEstadoFisicoSerie = (datos) => {
  return serieModel.actualizarEstadoFisicoSerie(datos);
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
