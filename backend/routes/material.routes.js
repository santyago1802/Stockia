
const express = require("express");

const verificarToken = require("../middleware/auth.middleware");
const verificarRol = require("../middleware/rol.middleware");

const {
  obtenerMateriales,
  crearMaterial,
  actualizarMaterial,
  obtenerProveedoresPorMaterial,
} = require("../controllers/material.controller");

const router = express.Router();

// ==========================================
// CONSULTAR MATERIALES
// ==========================================

router.get("/", verificarToken, obtenerMateriales);

// ==========================================
// CONSULTAR PROVEEDORES DE UN MATERIAL
// ==========================================

router.get(
  "/:id_material/proveedores",
  verificarToken,
  obtenerProveedoresPorMaterial
);

// ==========================================
// CREAR MATERIAL
// ==========================================

router.post(
  "/",
  verificarToken,
  verificarRol("Coordinador"),
  crearMaterial
);

// ==========================================
// ACTUALIZAR MATERIAL
// ==========================================

router.put(
  "/:id",
  verificarToken,
  verificarRol("Coordinador"),
  actualizarMaterial
);

module.exports = router;
