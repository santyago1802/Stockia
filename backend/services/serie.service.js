
const serieModel = require("../models/serie.model");

// ==========================================
// CONSULTAR SERIES DE UN MATERIAL
// ==========================================

const obtenerSeriesPorMaterial = (id_material) => {
  return serieModel.obtenerSeriesPorMaterial(id_material);
};

// ==========================================
// ACTUALIZAR IDENTIFICADOR DE UNA SERIE
// ==========================================

const actualizarSerie = (datos) => {
  return serieModel.actualizarSerie(datos);
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  obtenerSeriesPorMaterial,
  actualizarSerie,
};
