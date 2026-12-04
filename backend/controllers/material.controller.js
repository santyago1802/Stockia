
const materialService = require("../services/material.service");

// ==========================================
// OBTENER TODOS LOS MATERIALES
// ==========================================

const obtenerMateriales = async (req, res) => {
  try {
    const materiales =
      await materialService.obtenerMateriales();

    return res.json(materiales);
  } catch (error) {
    console.error(
      "Error al obtener materiales:",
      error
    );

    return res.status(500).json({
      mensaje: "No se pudieron obtener los materiales",
    });
  }
};

// ==========================================
// REGISTRAR MATERIAL O NUEVA ENTRADA
// ==========================================

const crearMaterial = async (req, res) => {
  try {
    const {
      nombre_material,
      descripcion_material,
      id_categoria,
      id_proveedor,
      stock_minimo,
      cantidad,
      controla_vencimiento,
      controla_serie,
      unidad_medida,

      // Gestión de materiales
      estado_producto,
      ficha_tecnica,
      nivel_obsolescencia,
      stock_maximo,
      ubicacion_fisica,
      pasillo_seccion,
    } = req.body;

    // ==========================================
    // VALIDAR CAMPOS OBLIGATORIOS
    // ==========================================

    if (
      !nombre_material ||
      !id_categoria ||
      !id_proveedor ||
      stock_minimo === undefined ||
      cantidad === undefined
    ) {
      return res.status(400).json({
        mensaje:
          "Todos los campos obligatorios deben estar completos",
      });
    }

    // ==========================================
    // VALIDAR UNIDAD DE MEDIDA
    // ==========================================

    if (
      unidad_medida !== undefined &&
      (
        typeof unidad_medida !== "string" ||
        unidad_medida.trim().length === 0 ||
        unidad_medida.trim().length > 30
      )
    ) {
      return res.status(400).json({
        mensaje:
          "La unidad de medida debe ser un texto válido de máximo 30 caracteres",
      });
    }

    // ==========================================
    // VALIDAR CONTROLES
    // ==========================================

    if (
      controla_vencimiento !== undefined &&
      typeof controla_vencimiento !== "boolean"
    ) {
      return res.status(400).json({
        mensaje:
          "El campo controla_vencimiento debe ser verdadero o falso",
      });
    }

    if (
      controla_serie !== undefined &&
      typeof controla_serie !== "boolean"
    ) {
      return res.status(400).json({
        mensaje:
          "El campo controla_serie debe ser verdadero o falso",
      });
    }

    const controlaVencimientoFinal =
      controla_vencimiento ?? false;

    const controlaSerieFinal =
      controla_serie ?? false;

    const unidadMedidaFinal =
      unidad_medida?.trim() || "unidad";

    if (
      controlaVencimientoFinal &&
      controlaSerieFinal
    ) {
      return res.status(400).json({
        mensaje:
          "Un material no puede tener simultáneamente control de vencimiento y control por número de serie.",
      });
    }

    // ==========================================
    // CAMPOS DE GESTIÓN DE MATERIALES
    // ==========================================

    const gestionMaterial = {
      estado_producto,
      ficha_tecnica,
      nivel_obsolescencia,
      stock_maximo,
      ubicacion_fisica,
      pasillo_seccion,
    };

    // ==========================================
    // REGISTRAR MATERIAL
    // ==========================================

    const resultado =
      await materialService.crearMaterial(
        nombre_material,
        descripcion_material,
        id_categoria,
        id_proveedor,
        stock_minimo,
        cantidad,
        controlaVencimientoFinal,
        controlaSerieFinal,
        unidadMedidaFinal,
        gestionMaterial,
        req.usuario?.id_usuario
      );

    return res.status(201).json({
      mensaje: resultado.material_creado
        ? "Material creado y entrada de inventario registrada correctamente"
        : "Material existente: nueva entrada de inventario registrada correctamente",

      id_material: resultado.id_material,

      id_detalle_proveedor:
        resultado.id_detalle_proveedor,

      material_creado:
        resultado.material_creado,
    });
  } catch (error) {
    console.error(
      "Error al registrar material:",
      error
    );

    const status = error.status || 500;

    return res.status(status).json({
      mensaje:
        status >= 400 && status < 500
          ? error.message
          : "No se pudo registrar el material",
    });
  }
};

// ==========================================
// ACTUALIZAR MATERIAL
// ==========================================

const actualizarMaterial = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      nombre_material,
      descripcion_material,
      id_categoria,
      stock_minimo,
      controla_vencimiento,
      controla_serie,
      unidad_medida,

      // Gestión de materiales
      estado_producto,
      ficha_tecnica,
      nivel_obsolescencia,
      stock_maximo,
      ubicacion_fisica,
      pasillo_seccion,
    } = req.body;

    // ==========================================
    // VALIDAR CAMPOS OBLIGATORIOS
    // ==========================================

    if (
      !nombre_material ||
      !id_categoria ||
      stock_minimo === undefined
    ) {
      return res.status(400).json({
        mensaje:
          "Los campos obligatorios deben estar completos",
      });
    }

    // ==========================================
    // VALIDAR UNIDAD DE MEDIDA
    // ==========================================

    if (
      unidad_medida !== undefined &&
      unidad_medida !== null &&
      unidad_medida !== "" &&
      (
        typeof unidad_medida !== "string" ||
        unidad_medida.trim().length > 30
      )
    ) {
      return res.status(400).json({
        mensaje:
          "La unidad de medida debe ser un texto válido de máximo 30 caracteres",
      });
    }

    // ==========================================
    // VALIDAR CONTROLES
    // ==========================================

    if (
      controla_vencimiento !== undefined &&
      typeof controla_vencimiento !== "boolean"
    ) {
      return res.status(400).json({
        mensaje:
          "El campo controla_vencimiento debe ser verdadero o falso",
      });
    }

    if (
      controla_serie !== undefined &&
      typeof controla_serie !== "boolean"
    ) {
      return res.status(400).json({
        mensaje:
          "El campo controla_serie debe ser verdadero o falso",
      });
    }

    // ==========================================
    // CAMPOS DE GESTIÓN DE MATERIALES
    // ==========================================

    const gestionMaterial = {
      estado_producto,
      ficha_tecnica,
      nivel_obsolescencia,
      stock_maximo,
      ubicacion_fisica,
      pasillo_seccion,
    };

    // ==========================================
    // ACTUALIZAR MATERIAL
    // ==========================================

    const materialActualizado =
      await materialService.actualizarMaterial(
        id,
        nombre_material,
        descripcion_material,
        id_categoria,
        stock_minimo,
        controla_vencimiento,
        controla_serie,
        unidad_medida,
        gestionMaterial
      );

    return res.json({
      mensaje:
        "Material actualizado correctamente",

      material: materialActualizado,
    });
  } catch (error) {
    console.error(
      "Error al actualizar material:",
      error
    );

    const status = error.status || 500;

    return res.status(status).json({
      mensaje:
        status >= 400 && status < 500
          ? error.message
          : "No se pudo actualizar el material",
    });
  }
};

// ==========================================
// OBTENER PROVEEDORES POR MATERIAL
// ==========================================

const obtenerProveedoresPorMaterial = async (
  req,
  res
) => {
  try {
    const { id_material } = req.params;

    if (
      !Number.isInteger(Number(id_material)) ||
      Number(id_material) <= 0
    ) {
      return res.status(400).json({
        mensaje:
          "El ID del material no es válido",
      });
    }

    const proveedores =
      await materialService.obtenerProveedoresPorMaterial(
        Number(id_material)
      );

    return res.json(proveedores);
  } catch (error) {
    console.error(
      "Error al consultar proveedores del material:",
      error
    );

    const status = error.status || 500;

    return res.status(status).json({
      mensaje:
        status >= 400 && status < 500
          ? error.message
          : "No se pudieron consultar los proveedores",
    });
  }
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
