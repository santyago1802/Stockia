
const express = require("express");

const verificarToken = require("../middleware/auth.middleware");
const verificarRol = require("../middleware/rol.middleware");

const serieController = require("../controllers/serie.controller");

const router = express.Router();

// ==========================================
// CONSULTAR SERIES DE UN MATERIAL
// Coordinador e Instructor
// ==========================================

router.get(
  "/material/:id_material",
  verificarToken,
  serieController.obtenerSeriesPorMaterial
);

// ==========================================
// ACTUALIZAR IDENTIFICADOR
// Solo Coordinador
// ==========================================

router.put(
  "/:id_serie",
  verificarToken,
  verificarRol("Coordinador"),
  serieController.actualizarSerie
);

module.exports = router;
