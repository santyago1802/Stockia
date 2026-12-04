
const pool = require("../db/pool");

// ==========================================
// VALIDACIONES Y NORMALIZACIÓN
// ==========================================

const ESTADOS_PRODUCTO = ["activo", "inactivo", "retirado"];

const NIVELES_OBSOLESCENCIA = [
  "vigente",
  "bajo",
  "medio",
  "alto",
  "obsoleto",
];

const normalizarTextoOpcional = (valor) => {
  if (valor === undefined || valor === null) {
    return null;
  }

  const texto = String(valor).trim();
  return texto === "" ? null : texto;
};

const validarValorLista = (valor, lista, nombreCampo) => {
  if (valor === undefined || valor === null || valor === "") {
    return null;
  }

  const valorNormalizado = String(valor).trim().toLowerCase();

  if (!lista.includes(valorNormalizado)) {
    const error = new Error(
      `El valor de ${nombreCampo} no es válido.`
    );

    error.status = 400;
    throw error;
  }

  return valorNormalizado;
};

const validarStockMaximo = (valor) => {
  if (
    valor === undefined ||
    valor === null ||
    valor === ""
  ) {
    return null;
  }

  const numero = Number(valor);

  if (!Number.isFinite(numero) || numero < 0) {
    const error = new Error(
      "El stock máximo debe ser un número mayor o igual a cero."
    );

    error.status = 400;
    throw error;
  }

  if (Number(numero.toFixed(3)) !== numero) {
    const error = new Error(
      "El stock máximo solo permite hasta 3 decimales."
    );

    error.status = 400;
    throw error;
  }

  return numero;
};

const validarGestionMaterial = (gestion = {}) => {
  const datos = gestion && typeof gestion === "object"
    ? gestion
    : {};

  return {
    estado_producto: validarValorLista(
      datos.estado_producto,
      ESTADOS_PRODUCTO,
      "estado del producto"
    ),

    ficha_tecnica: normalizarTextoOpcional(
      datos.ficha_tecnica
    ),

    nivel_obsolescencia: validarValorLista(
      datos.nivel_obsolescencia,
      NIVELES_OBSOLESCENCIA,
      "nivel de obsolescencia"
    ),

    stock_maximo: validarStockMaximo(
      datos.stock_maximo
    ),

    ubicacion_fisica: normalizarTextoOpcional(
      datos.ubicacion_fisica
    ),

    pasillo_seccion: normalizarTextoOpcional(
      datos.pasillo_seccion
    ),
  };
};

// ==========================================
// CONSULTAR MATERIALES E INVENTARIO
// ==========================================

const obtenerMateriales = async () => {
  const resultado = await pool.query(`
    SELECT
      m.id_material,
      m.nombre_material,
      m.descripcion_material,
      m.id_categoria,
      m.controla_vencimiento,
      m.controla_serie,
      m.unidad_medida,

      m.estado_producto,
      m.ficha_tecnica,
      m.nivel_obsolescencia,
      m.stock_maximo,
      m.ubicacion_fisica,
      m.pasillo_seccion,

      c.nombre_categoria,

      COALESCE(SUM(dp.cantidad), 0) AS stock_actual,
      COALESCE(MAX(dp.stock_minimo), 0) AS stock_minimo

    FROM material m

    INNER JOIN categoria c
      ON m.id_categoria = c.id_categoria

    LEFT JOIN detalle_proveedor dp
      ON m.id_material = dp.id_material

    GROUP BY
      m.id_material,
      m.nombre_material,
      m.descripcion_material,
      m.id_categoria,
      m.controla_vencimiento,
      m.controla_serie,
      m.unidad_medida,

      m.estado_producto,
      m.ficha_tecnica,
      m.nivel_obsolescencia,
      m.stock_maximo,
      m.ubicacion_fisica,
      m.pasillo_seccion,

      c.nombre_categoria

    ORDER BY
      c.nombre_categoria,
      m.nombre_material
  `);

  return resultado.rows;
};

// ==========================================
// REGISTRAR MATERIAL O NUEVA ENTRADA
// ==========================================

const crearMaterial = async (
  nombre_material,
  descripcion_material,
  id_categoria,
  id_proveedor,
  stock_minimo,
  cantidad,
  controla_vencimiento = false,
  controla_serie = false,
  unidad_medida,
  gestion = {},
  id_usuario
) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const nombreNormalizado = String(
      nombre_material
    ).trim();

    const unidadNormalizada =
      unidad_medida === undefined ||
      unidad_medida === null ||
      String(unidad_medida).trim() === ""
        ? null
        : String(unidad_medida).trim();

    if (
      unidadNormalizada &&
      unidadNormalizada.length > 30
    ) {
      const error = new Error(
        "La unidad de medida no puede superar 30 caracteres."
      );

      error.status = 400;
      throw error;
    }

    if (!nombreNormalizado) {
      const error = new Error(
        "El nombre del material es obligatorio."
      );

      error.status = 400;
      throw error;
    }

    if (
      controla_vencimiento &&
      controla_serie
    ) {
      const error = new Error(
        "Un material no puede tener simultáneamente control de vencimiento y control por número de serie."
      );

      error.status = 400;
      throw error;
    }

    const gestionValidada =
      validarGestionMaterial(gestion);

    // ==========================================
    // EVITAR REGISTROS DUPLICADOS SIMULTÁNEOS
    // ==========================================

    const claveMaterial =
      nombreNormalizado.toLocaleLowerCase("es");

    await cliente.query(
      `
        SELECT pg_advisory_xact_lock(hashtext($1))
      `,
      [claveMaterial]
    );

    // ==========================================
    // BUSCAR SI EL MATERIAL YA EXISTE
    // ==========================================

    const materialExistente = await cliente.query(
      `
        SELECT
          id_material,
          id_categoria,
          controla_vencimiento,
          controla_serie,
          unidad_medida
        FROM material
        WHERE LOWER(TRIM(nombre_material)) =
              LOWER(TRIM($1))
        LIMIT 1
        FOR UPDATE
      `,
      [nombreNormalizado]
    );

    let id_material;
    let materialCreado = false;

    if (materialExistente.rows.length > 0) {
      // ==========================================
      // MATERIAL EXISTENTE
      // ==========================================

      const material =
        materialExistente.rows[0];

      if (
        Number(material.id_categoria) !==
        Number(id_categoria)
      ) {
        const error = new Error(
          "Ya existe un material con ese nombre en otra categoría. Verifica el catálogo antes de registrar la entrada."
        );

        error.status = 409;
        throw error;
      }

      // ==========================================
      // VALIDAR CONTROLES EXISTENTES
      // ==========================================

      if (
        material.controla_vencimiento !==
          Boolean(controla_vencimiento) ||
        material.controla_serie !==
          Boolean(controla_serie)
      ) {
        const error = new Error(
          "El material ya existe, pero sus controles de vencimiento o series son diferentes. Revisa la configuración del material existente."
        );

        error.status = 409;
        throw error;
      }

      // ==========================================
      // VALIDAR UNIDAD DE MEDIDA
      // ==========================================

      if (
        unidadNormalizada &&
        material.unidad_medida &&
        material.unidad_medida !==
          unidadNormalizada
      ) {
        const error = new Error(
          `El material existente se maneja en "${material.unidad_medida}". No puedes registrar esta entrada en "${unidadNormalizada}". Edita primero la unidad del material si corresponde.`
        );

        error.status = 409;
        throw error;
      }

      // Reutilizar el ID del material existente.
      // No modificar sus características de catálogo
      // al registrar una nueva entrada de inventario.

      id_material = material.id_material;
    } else {
      // ==========================================
      // MATERIAL NUEVO
      // ==========================================

      const resultadoMaterial = await cliente.query(
        `
          INSERT INTO material (
            nombre_material,
            descripcion_material,
            id_categoria,
            controla_vencimiento,
            controla_serie,
            unidad_medida,

            estado_producto,
            ficha_tecnica,
            nivel_obsolescencia,
            stock_maximo,
            ubicacion_fisica,
            pasillo_seccion
          )
          VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11, $12
          )
          RETURNING id_material
        `,
        [
          nombreNormalizado,
          descripcion_material,
          id_categoria,
          controla_vencimiento,
          controla_serie,
          unidadNormalizada || "unidad",

          gestionValidada.estado_producto ||
            "activo",

          gestionValidada.ficha_tecnica,

          gestionValidada.nivel_obsolescencia ||
            "vigente",

          gestionValidada.stock_maximo,

          gestionValidada.ubicacion_fisica,

          gestionValidada.pasillo_seccion,
        ]
      );

      id_material =
        resultadoMaterial.rows[0].id_material;

      materialCreado = true;
    }

    // ==========================================
    // REGISTRAR DETALLE DEL PROVEEDOR Y ENTRADA
    // ==========================================

    let resultadoDetalle;

    if (!controla_vencimiento && !controla_serie) {
      // El trigger de movimiento es el único responsable de sumar stock.
      // Creamos el detalle en cero para evitar duplicar la cantidad.
      resultadoDetalle = await cliente.query(
        `
          INSERT INTO detalle_proveedor (
            id_material,
            id_proveedor,
            stock_minimo,
            cantidad
          )
          VALUES ($1, $2, $3, 0)

          ON CONFLICT (
            id_material,
            id_proveedor
          )
          DO UPDATE SET
            stock_minimo = EXCLUDED.stock_minimo

          RETURNING
            id_detalle_proveedor,
            cantidad
        `,
        [
          id_material,
          id_proveedor,
          stock_minimo,
        ]
      );

      const idDetalleProveedor =
        resultadoDetalle.rows[0].id_detalle_proveedor;

      const entrada = await cliente.query(
        `
          INSERT INTO movimiento (
            id_prestamo,
            id_material,
            cantidad,
            observacion,
            fecha_movimiento,
            id_usuario,
            id_tipo_movimiento,
            id_detalle_proveedor,
            id_lote,
            id_serie
          )
          SELECT
            NULL,
            $1,
            $2,
            $3,
            CURRENT_TIMESTAMP,
            $4,
            tm.id_tipo_movimiento,
            $5,
            NULL,
            NULL
          FROM tipo_movimiento tm
          WHERE LOWER(tm.tipo_movimiento) = 'entrada'
          RETURNING id_movimiento
        `,
        [
          id_material,
          cantidad,
          materialCreado
            ? "Entrada inicial de inventario"
            : "Nueva entrada de inventario",
          id_usuario,
          idDetalleProveedor,
        ]
      );

      if (entrada.rowCount !== 1) {
        const error = new Error(
          "No se encontró el tipo de movimiento Entrada."
        );
        error.status = 500;
        throw error;
      }

      // El trigger ya actualizó el stock; solo consultamos el resultado.
      resultadoDetalle = await cliente.query(
        `
          SELECT
            id_detalle_proveedor,
            cantidad
          FROM detalle_proveedor
          WHERE id_detalle_proveedor = $1
        `,
        [idDetalleProveedor]
      );
    } else if (controla_vencimiento) {
      // Los materiales con vencimiento comienzan sin stock.
      // La existencia ingresará al registrar el primer lote mediante
      // un movimiento vinculado a id_lote. El trigger actualizará
      // detalle_proveedor y lote_material una sola vez.
      resultadoDetalle = await cliente.query(
        `
          INSERT INTO detalle_proveedor (
            id_material,
            id_proveedor,
            stock_minimo,
            cantidad
          )
          VALUES ($1, $2, $3, 0)

          ON CONFLICT (
            id_material,
            id_proveedor
          )
          DO UPDATE SET
            stock_minimo = EXCLUDED.stock_minimo

          RETURNING
            id_detalle_proveedor,
            cantidad
        `,
        [
          id_material,
          id_proveedor,
          stock_minimo,
        ]
      );
    } else {
      // Se conserva el flujo especializado de materiales seriados.
      resultadoDetalle = await cliente.query(
        `
          INSERT INTO detalle_proveedor (
            id_material,
            id_proveedor,
            stock_minimo,
            cantidad
          )
          VALUES ($1, $2, $3, $4)

          ON CONFLICT (
            id_material,
            id_proveedor
          )
          DO UPDATE SET
            cantidad =
              detalle_proveedor.cantidad +
              EXCLUDED.cantidad,
            stock_minimo = EXCLUDED.stock_minimo

          RETURNING
            id_detalle_proveedor,
            cantidad
        `,
        [
          id_material,
          id_proveedor,
          stock_minimo,
          cantidad,
        ]
      );
    }

    await cliente.query("COMMIT");

    return {
      id_material,

      id_detalle_proveedor:
        resultadoDetalle.rows[0]
          .id_detalle_proveedor,

      material_creado: materialCreado,

      stock_proveedor_actualizado:
        resultadoDetalle.rows[0].cantidad,
    };
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
};

// ==========================================
// EDITAR MATERIAL
// ==========================================

const actualizarMaterial = async (
  id,
  nombre_material,
  descripcion_material,
  id_categoria,
  stock_minimo,
  controla_vencimiento,
  controla_serie,
  unidad_medida,
  gestion = {}
) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const materialActual = await cliente.query(
      `
        SELECT
          id_material,
          controla_vencimiento,
          controla_serie,
          unidad_medida,

          estado_producto,
          ficha_tecnica,
          nivel_obsolescencia,
          stock_maximo,
          ubicacion_fisica,
          pasillo_seccion

        FROM material
        WHERE id_material = $1
        FOR UPDATE
      `,
      [id]
    );

    if (materialActual.rows.length === 0) {
      const error = new Error(
        "Material no encontrado"
      );

      error.status = 404;
      throw error;
    }

    const material =
      materialActual.rows[0];

    // ==========================================
    // CONSERVAR UNIDAD ACTUAL SI NO SE ENVÍA
    // ==========================================

    const unidadMedidaActual =
      material.unidad_medida || "unidad";

    const unidadMedidaFinal =
      unidad_medida === undefined ||
      unidad_medida === null ||
      String(unidad_medida).trim() === ""
        ? unidadMedidaActual
        : String(unidad_medida).trim();

    if (unidadMedidaFinal.length > 30) {
      const error = new Error(
        "La unidad de medida no puede superar 30 caracteres."
      );

      error.status = 400;
      throw error;
    }

    // ==========================================
    // CONSERVAR CONTROLES ACTUALES
    // ==========================================

    const controlaVencimientoFinal =
      typeof controla_vencimiento === "boolean"
        ? controla_vencimiento
        : material.controla_vencimiento;

    const controlaSerieFinal =
      typeof controla_serie === "boolean"
        ? controla_serie
        : material.controla_serie;

    if (
      controlaVencimientoFinal &&
      controlaSerieFinal
    ) {
      const error = new Error(
        "Un material no puede tener simultáneamente control de vencimiento y control por número de serie."
      );

      error.status = 400;
      throw error;
    }

    // ==========================================
    // VALIDAR DESACTIVACIÓN DE VENCIMIENTOS
    // ==========================================

    if (
      material.controla_vencimiento === true &&
      controlaVencimientoFinal === false
    ) {
      const lotes = await cliente.query(
        `
          SELECT COUNT(*)::INTEGER AS total
          FROM lote_material l
          INNER JOIN detalle_proveedor dp
            ON l.id_detalle_proveedor =
               dp.id_detalle_proveedor
          WHERE dp.id_material = $1
        `,
        [id]
      );

      if (lotes.rows[0].total > 0) {
        const error = new Error(
          "No puedes desactivar el control de vencimiento porque este material tiene lotes registrados."
        );

        error.status = 400;
        throw error;
      }
    }

    // ==========================================
    // VALIDAR DESACTIVACIÓN DE SERIES
    // ==========================================

    if (
      material.controla_serie === true &&
      controlaSerieFinal === false
    ) {
      const series = await cliente.query(
        `
          SELECT COUNT(*)::INTEGER AS total
          FROM serie_material
          WHERE id_material = $1
        `,
        [id]
      );

      if (series.rows[0].total > 0) {
        const error = new Error(
          "No puedes desactivar el control por número de serie porque este material tiene series registradas."
        );

        error.status = 400;
        throw error;
      }
    }

    // ==========================================
    // CONSERVAR Y VALIDAR GESTIÓN DE MATERIAL
    // ==========================================

    const gestionValidada =
      validarGestionMaterial(gestion);

    const estadoProductoFinal =
      gestionValidada.estado_producto ??
      material.estado_producto ??
      "activo";

    const fichaTecnicaFinal =
      gestionValidada.ficha_tecnica !== null
        ? gestionValidada.ficha_tecnica
        : material.ficha_tecnica;

    const nivelObsolescenciaFinal =
      gestionValidada.nivel_obsolescencia ??
      material.nivel_obsolescencia ??
      "vigente";

    const stockMaximoFinal =
      gestionValidada.stock_maximo !== null
        ? gestionValidada.stock_maximo
        : material.stock_maximo;

    const ubicacionFisicaFinal =
      gestionValidada.ubicacion_fisica !== null
        ? gestionValidada.ubicacion_fisica
        : material.ubicacion_fisica;

    const pasilloSeccionFinal =
      gestionValidada.pasillo_seccion !== null
        ? gestionValidada.pasillo_seccion
        : material.pasillo_seccion;

    // ==========================================
    // ACTUALIZAR MATERIAL
    // ==========================================

    await cliente.query(
      `
        UPDATE material
        SET
          nombre_material = $1,
          descripcion_material = $2,
          id_categoria = $3,
          controla_vencimiento = $4,
          controla_serie = $5,
          unidad_medida = $6,

          estado_producto = $7,
          ficha_tecnica = $8,
          nivel_obsolescencia = $9,
          stock_maximo = $10,
          ubicacion_fisica = $11,
          pasillo_seccion = $12

        WHERE id_material = $13
      `,
      [
        nombre_material,
        descripcion_material,
        id_categoria,
        controlaVencimientoFinal,
        controlaSerieFinal,
        unidadMedidaFinal,

        estadoProductoFinal,
        fichaTecnicaFinal,
        nivelObsolescenciaFinal,
        stockMaximoFinal,
        ubicacionFisicaFinal,
        pasilloSeccionFinal,

        id,
      ]
    );

    // ==========================================
    // ACTUALIZAR STOCK MÍNIMO
    // ==========================================

    await cliente.query(
      `
        UPDATE detalle_proveedor
        SET stock_minimo = $1
        WHERE id_material = $2
      `,
      [
        stock_minimo,
        id,
      ]
    );

    await cliente.query("COMMIT");

    return {
      id_material: Number(id),

      controla_vencimiento:
        controlaVencimientoFinal,

      controla_serie:
        controlaSerieFinal,

      unidad_medida:
        unidadMedidaFinal,

      estado_producto:
        estadoProductoFinal,

      ficha_tecnica:
        fichaTecnicaFinal,

      nivel_obsolescencia:
        nivelObsolescenciaFinal,

      stock_maximo:
        stockMaximoFinal,

      ubicacion_fisica:
        ubicacionFisicaFinal,

      pasillo_seccion:
        pasilloSeccionFinal,
    };
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
};

// ==========================================
// CONSULTAR PROVEEDORES POR MATERIAL
// ==========================================

const obtenerProveedoresPorMaterial = async (
  id_material
) => {
  const resultado = await pool.query(
    `
      SELECT
        dp.id_detalle_proveedor,
        dp.id_material,
        m.nombre_material,
        dp.id_proveedor,
        p.nombre_proveedor,
        dp.cantidad AS stock_general

      FROM detalle_proveedor dp

      INNER JOIN material m
        ON dp.id_material = m.id_material

      INNER JOIN proveedor p
        ON dp.id_proveedor = p.id_proveedor

      WHERE
        dp.id_material = $1
        AND (
          m.controla_vencimiento = TRUE
          OR m.controla_serie = TRUE
        )

      ORDER BY
        p.nombre_proveedor
    `,
    [id_material]
  );

  return resultado.rows;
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
