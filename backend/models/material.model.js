const pool = require("../db/pool");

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
  controla_serie = false
) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const nombreNormalizado = String(nombre_material).trim();

    if (!nombreNormalizado) {
      const error = new Error("El nombre del material es obligatorio.");
      error.status = 400;
      throw error;
    }

    // ==========================================
    // VALIDAR CONTROLES
    // ==========================================

    if (controla_vencimiento && controla_serie) {
      const error = new Error(
        "Un material no puede tener simultáneamente control de vencimiento y control por número de serie."
      );

      error.status = 400;
      throw error;
    }

    // ==========================================
    // EVITAR REGISTROS DUPLICADOS SIMULTÁNEOS
    // ==========================================

    // Bloquea temporalmente los registros del mismo nombre.
    // Evita que dos solicitudes simultáneas creen el mismo material.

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
        controla_serie
      FROM material
      WHERE LOWER(TRIM(nombre_material)) = LOWER(TRIM($1))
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

      const material = materialExistente.rows[0];

      // No crear otro material si pertenece
      // a una categoría diferente.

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

      // Verificar que los controles coincidan
      // con la configuración del material existente.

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
          controla_serie
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id_material
        `,
        [
          nombreNormalizado,
          descripcion_material,
          id_categoria,
          controla_vencimiento,
          controla_serie,
        ]
      );

      id_material =
        resultadoMaterial.rows[0].id_material;

      materialCreado = true;
    }

    // ==========================================
    // REGISTRAR ENTRADA DE INVENTARIO
    // ==========================================

    // Si ya existe la relación material-proveedor,
    // suma la cantidad a su stock actual.
    //
    // Si el proveedor es nuevo para el material,
    // crea una nueva relación.

    const resultadoDetalle = await cliente.query(
      `
      INSERT INTO detalle_proveedor (
        id_material,
        id_proveedor,
        stock_minimo,
        cantidad
      )
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (id_material, id_proveedor)
      DO UPDATE SET
        cantidad =
          detalle_proveedor.cantidad + EXCLUDED.cantidad,
        stock_minimo = EXCLUDED.stock_minimo
      RETURNING id_detalle_proveedor, cantidad
      `,
      [
        id_material,
        id_proveedor,
        stock_minimo,
        cantidad,
      ]
    );

    await cliente.query("COMMIT");

    return {
      id_material,
      id_detalle_proveedor:
        resultadoDetalle.rows[0].id_detalle_proveedor,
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
  controla_serie
) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const materialActual = await cliente.query(
      `
      SELECT
        id_material,
        controla_vencimiento,
        controla_serie
      FROM material
      WHERE id_material = $1
      FOR UPDATE
      `,
      [id]
    );

    if (materialActual.rows.length === 0) {
      const error = new Error("Material no encontrado");
      error.status = 404;
      throw error;
    }

    const controlaVencimientoActual =
      materialActual.rows[0].controla_vencimiento;

    const controlaSerieActual =
      materialActual.rows[0].controla_serie;

    const controlaVencimientoFinal =
      typeof controla_vencimiento === "boolean"
        ? controla_vencimiento
        : controlaVencimientoActual;

    const controlaSerieFinal =
      typeof controla_serie === "boolean"
        ? controla_serie
        : controlaSerieActual;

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
      controlaVencimientoActual === true &&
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
      controlaSerieActual === true &&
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
        controla_serie = $5
      WHERE id_material = $6
      `,
      [
        nombre_material,
        descripcion_material,
        id_categoria,
        controlaVencimientoFinal,
        controlaSerieFinal,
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
      controla_serie: controlaSerieFinal,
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