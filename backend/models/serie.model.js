
const pool = require("../db/pool");

// ==========================================
// CONSULTAR SERIES DE UN MATERIAL
// ==========================================

const obtenerSeriesPorMaterial = async (id_material) => {
  const resultado = await pool.query(
    `
    SELECT
      s.id_serie,
      s.id_material,
      s.id_detalle_proveedor,
      m.nombre_material,
      p.nombre_proveedor,
      s.numero_serie,
      s.codigo_producto,
      s.tipo_codigo,
      s.estado,
      s.observaciones,
      s.es_temporal,
      s.fecha_registro

    FROM serie_material s

    INNER JOIN material m
      ON s.id_material = m.id_material

    INNER JOIN detalle_proveedor dp
      ON s.id_detalle_proveedor = dp.id_detalle_proveedor

    INNER JOIN proveedor p
      ON dp.id_proveedor = p.id_proveedor

    WHERE s.id_material = $1

    ORDER BY
      s.es_temporal DESC,
      s.id_serie ASC
    `,
    [id_material]
  );

  return resultado.rows;
};

// ==========================================
// ACTUALIZAR IDENTIFICADOR DE UNA SERIE
// ==========================================

const actualizarSerie = async ({
  id_serie,
  numero_serie,
  codigo_producto,
  tipo_codigo,
}) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    // ==========================================
    // 1. CONSULTAR Y BLOQUEAR LA SERIE
    // ==========================================

    const consulta = await cliente.query(
      `
      SELECT
        id_serie,
        id_material,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        estado,
        es_temporal

      FROM serie_material

      WHERE id_serie = $1

      FOR UPDATE
      `,
      [id_serie]
    );

    if (consulta.rows.length === 0) {
      const error = new Error(
        "No se encontró la herramienta seleccionada"
      );
      error.status = 404;
      throw error;
    }

    const serie = consulta.rows[0];

    // ==========================================
    // 2. VALIDAR ESTADO
    // ==========================================

    if (serie.estado === "prestado") {
      const error = new Error(
        "No puedes modificar el identificador de una herramienta que está prestada"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 3. VALIDAR CONTROL DE SERIES DEL MATERIAL
    // ==========================================

    const material = await cliente.query(
      `
      SELECT controla_serie
      FROM material
      WHERE id_material = $1
      `,
      [serie.id_material]
    );

    if (
      material.rows.length === 0 ||
      !material.rows[0].controla_serie
    ) {
      const error = new Error(
        "El material no tiene activado el control por número de serie"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 4. VALIDAR QUE EL NÚMERO NO ESTÉ REPETIDO
    // ==========================================

    const duplicado = await cliente.query(
      `
      SELECT id_serie
      FROM serie_material
      WHERE id_material = $1
        AND UPPER(numero_serie) = UPPER($2)
        AND id_serie <> $3
      LIMIT 1
      `,
      [
        serie.id_material,
        numero_serie,
        id_serie,
      ]
    );

    if (duplicado.rows.length > 0) {
      const error = new Error(
        "Ya existe otra herramienta de este material con ese número de serie"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 5. ACTUALIZAR IDENTIFICADOR
    // ==========================================

    const resultado = await cliente.query(
      `
      UPDATE serie_material
      SET
        numero_serie = $1,
        codigo_producto = $2,
        tipo_codigo = $3,
        es_temporal = FALSE

      WHERE id_serie = $4

      RETURNING
        id_serie,
        id_material,
        id_detalle_proveedor,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        estado,
        observaciones,
        es_temporal,
        fecha_registro
      `,
      [
        numero_serie,
        codigo_producto,
        tipo_codigo,
        id_serie,
      ]
    );

    await cliente.query("COMMIT");

    return resultado.rows[0];

  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;

  } finally {
    cliente.release();
  }
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  obtenerSeriesPorMaterial,
  actualizarSerie,
};
