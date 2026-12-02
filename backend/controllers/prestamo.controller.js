
const prestamoService = require("../services/prestamo.service");

// ==========================================
// VALIDAR CANTIDADES DECIMALES
// ==========================================

const validarCantidad = (valor, permitirCero = false) => {
  if (
    valor === undefined ||
    valor === null ||
    String(valor).trim() === ""
  ) {
    return false;
  }

  const texto = String(valor).trim();

  if (!/^\d+(\.\d{1,3})?$/.test(texto)) {
    return false;
  }

  const numero = Number(texto);

  if (!Number.isFinite(numero)) {
    return false;
  }

  return permitirCero ? numero >= 0 : numero > 0;
};

// ==========================================
// CONVERTIR CANTIDADES A MILÉSIMAS
// ==========================================

const convertirAMilesimas = (valor) => {
  const texto = String(valor).trim();
  const partes = texto.split(".");

  const enteros = Number(partes[0]);
  const decimales = Number(
    (partes[1] || "").padEnd(3, "0")
  );

  return enteros * 1000 + decimales;
};

// ==========================================
// VALIDAR IDENTIFICADORES
// ==========================================

const validarId = (valor) => {
  return (
    valor !== undefined &&
    valor !== null &&
    /^\d+$/.test(String(valor)) &&
    Number.isSafeInteger(Number(valor)) &&
    Number(valor) > 0
  );
};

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
      ids_series,
      id_detalle_proveedor,
    } = req.body || {};

    const id_usuario = req.usuario.id_usuario;

    if (!validarId(id_material)) {
      return res.status(400).json({
        mensaje: "El material seleccionado no es válido",
      });
    }

    if (!validarCantidad(cantidad)) {
      return res.status(400).json({
        mensaje:
          "La cantidad debe ser mayor que cero y tener máximo 3 decimales",
      });
    }

    let idLoteValidado = null;
    if (id_lote !== undefined && id_lote !== null) {
      if (!validarId(id_lote)) {
        return res.status(400).json({
          mensaje: "El lote seleccionado no es válido",
        });
      }
      idLoteValidado = Number(id_lote);
    }

    let idsSeriesValidados = [];
    if (Array.isArray(ids_series)) {
      if (
        ids_series.length === 0 ||
        !ids_series.every(validarId)
      ) {
        return res.status(400).json({
          mensaje: "Debes seleccionar series válidas",
        });
      }
      idsSeriesValidados = ids_series.map(Number);
    } else if (id_serie !== undefined && id_serie !== null) {
      // Compatibilidad con llamadas antiguas de una sola serie.
      if (!validarId(id_serie)) {
        return res.status(400).json({
          mensaje: "El número de serie seleccionado no es válido",
        });
      }
      idsSeriesValidados = [Number(id_serie)];
    }

    if (new Set(idsSeriesValidados).size !== idsSeriesValidados.length) {
      return res.status(400).json({
        mensaje: "No puedes seleccionar una serie más de una vez",
      });
    }

    let idDetalleProveedorValidado = null;
    if (
      id_detalle_proveedor !== undefined &&
      id_detalle_proveedor !== null
    ) {
      if (!validarId(id_detalle_proveedor)) {
        return res.status(400).json({
          mensaje: "El proveedor seleccionado no es válido",
        });
      }
      idDetalleProveedorValidado = Number(id_detalle_proveedor);
    }

    if (idLoteValidado !== null && idsSeriesValidados.length > 0) {
      return res.status(400).json({
        mensaje:
          "No puedes seleccionar un lote y herramientas serializadas al mismo tiempo",
      });
    }

    if (idsSeriesValidados.length > 0) {
      if (
        convertirAMilesimas(cantidad) !==
        idsSeriesValidados.length * 1000
      ) {
        return res.status(400).json({
          mensaje:
            "La cantidad debe coincidir con las herramientas seleccionadas",
        });
      }
    }

    const resultadoPrestamo = await prestamoService.crearPrestamo(
      id_usuario,
      Number(id_material),
      cantidad,
      idLoteValidado,
      idsSeriesValidados,
      idDetalleProveedorValidado
    );

    const respuesta = Array.isArray(resultadoPrestamo)
      ? {
          id_prestamo: resultadoPrestamo[0] ?? null,
          ids_prestamos: resultadoPrestamo,
        }
      : {
          id_prestamo: resultadoPrestamo,
        };

    return res.status(201).json({
      mensaje: "Préstamo registrado correctamente",
      ...respuesta,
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

    const historial =
      await prestamoService.obtenerHistorialPorUsuario(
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
// REGISTRAR DEVOLUCIÓN PARCIAL O TOTAL
// ==========================================

const devolverPrestamo = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      detalles,
      observacion,
    } = req.body || {};

    const id_usuario = req.usuario.id_usuario;
    const rol = req.usuario.rol;

    // 1. VALIDAR ROL

    if (rol !== "Instructor") {
      return res.status(403).json({
        mensaje:
          "Solo los instructores pueden registrar devoluciones",
      });
    }

    // 2. VALIDAR ID DEL PRÉSTAMO

    if (!validarId(id)) {
      return res.status(400).json({
        mensaje: "El ID del préstamo no es válido",
      });
    }

    // 3. VALIDAR DETALLES

    if (!Array.isArray(detalles) || detalles.length === 0) {
      return res.status(400).json({
        mensaje:
          "Debes enviar al menos un material para devolver",
      });
    }

    if (
      observacion !== undefined &&
      observacion !== null &&
      typeof observacion !== "string"
    ) {
      return res.status(400).json({
        mensaje: "La observación general no es válida",
      });
    }

    if (
      typeof observacion === "string" &&
      observacion.trim().length > 1000
    ) {
      return res.status(400).json({
        mensaje:
          "La observación general no puede superar los 1000 caracteres",
      });
    }

    const materialesIncluidos = new Set();
    const detallesValidados = [];

    // 4. VALIDAR CADA MATERIAL

    for (const detalle of detalles) {
      if (
        !detalle ||
        typeof detalle !== "object" ||
        Array.isArray(detalle)
      ) {
        return res.status(400).json({
          mensaje: "Uno de los detalles de devolución no es válido",
        });
      }

      const {
        id_material,
        cantidad_buena = "0",
        cantidad_danada = "0",
        cantidad_bloqueada_vencimiento = "0",
        observacion_dano = null,
      } = detalle;

      if (!validarId(id_material)) {
        return res.status(400).json({
          mensaje:
            "Uno de los materiales enviados no es válido",
        });
      }

      const idMaterial = Number(id_material);

      if (materialesIncluidos.has(idMaterial)) {
        return res.status(400).json({
          mensaje:
            "No puedes enviar dos veces el mismo material",
        });
      }

      materialesIncluidos.add(idMaterial);

      // 5. VALIDAR CANTIDADES

      if (
        !validarCantidad(cantidad_buena, true) ||
        !validarCantidad(cantidad_danada, true) ||
        !validarCantidad(
          cantidad_bloqueada_vencimiento,
          true
        )
      ) {
        return res.status(400).json({
          mensaje:
            "Las cantidades deben ser iguales o mayores que cero y tener máximo 3 decimales",
        });
      }

      const buenaMil = convertirAMilesimas(cantidad_buena);
      const danadaMil = convertirAMilesimas(cantidad_danada);

      const bloqueadaMil = convertirAMilesimas(
        cantidad_bloqueada_vencimiento
      );

      const totalMil =
        buenaMil + danadaMil + bloqueadaMil;

      if (totalMil <= 0) {
        return res.status(400).json({
          mensaje:
            "Cada material debe tener al menos una cantidad clasificada",
        });
      }

      // 6. VALIDAR DESCRIPCIÓN DEL DAÑO

      if (
        observacion_dano !== undefined &&
        observacion_dano !== null &&
        typeof observacion_dano !== "string"
      ) {
        return res.status(400).json({
          mensaje:
            "La observación del daño no es válida",
        });
      }

      if (
        typeof observacion_dano === "string" &&
        observacion_dano.trim().length > 1000
      ) {
        return res.status(400).json({
          mensaje:
            "La descripción del daño no puede superar los 1000 caracteres",
        });
      }

      if (
        danadaMil > 0 &&
        (
          typeof observacion_dano !== "string" ||
          observacion_dano.trim() === ""
        )
      ) {
        return res.status(400).json({
          mensaje:
            "Debes describir el daño de los materiales que devuelves",
        });
      }

      // 7. PREPARAR DETALLE VALIDADO

      detallesValidados.push({
        id_material: idMaterial,

        cantidad_buena: String(cantidad_buena),
        cantidad_danada: String(cantidad_danada),

        cantidad_bloqueada_vencimiento: String(
          cantidad_bloqueada_vencimiento
        ),

        observacion_dano:
          observacion_dano?.trim() || null,
      });
    }

    // 8. REGISTRAR DEVOLUCIÓN

    const resultado =
      await prestamoService.devolverPrestamo(
        Number(id),
        id_usuario,
        detallesValidados,
        observacion?.trim() || null
      );

    return res.status(200).json({
      mensaje: "Devolución registrada correctamente",
      resultado,
    });

  } catch (error) {
    console.error("Error al devolver préstamo:", error);

    return res.status(error.status || 500).json({
      mensaje: error.status
        ? error.message
        : "Error al registrar la devolución",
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
