const pool = require("../db/pool");

// ==========================================
// ESTADOS FÍSICOS PERMITIDOS
// ==========================================

const ESTADOS_FISICOS = [
  "bueno",
  "regular",
  "danado",
  "inservible",
];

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
      s.estado_fisico,
      s.observaciones,
      s.fecha_registro

    FROM serie_material s

    INNER JOIN material m
      ON s.id_material = m.id_material

    INNER JOIN detalle_proveedor dp
      ON s.id_detalle_proveedor = dp.id_detalle_proveedor

    INNER JOIN proveedor p
      ON dp.id_proveedor = p.id_proveedor

    WHERE s.id_material = $1

    ORDER BY s.id_serie ASC
    `,
    [id_material]
  );

  return resultado.rows;
};

// ==========================================
// REGISTRAR NUEVA HERRAMIENTA POR SERIE
// No modifica el stock general
// ==========================================

const registrarSerie = async ({
  id_material,
  id_detalle_proveedor,
  numero_serie,
  codigo_producto,
  tipo_codigo,
  observaciones,
}) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    // 1. VALIDAR MATERIAL Y CONTROL DE SERIES

    const material = await cliente.query(
      `
      SELECT
        id_material,
        controla_serie
      FROM material
      WHERE id_material = $1
      FOR UPDATE
      `,
      [id_material]
    );

    if (material.rows.length === 0) {
      const error = new Error("No se encontró el material seleccionado");
      error.status = 404;
      throw error;
    }

    if (!material.rows[0].controla_serie) {
      const error = new Error(
        "El material no tiene activado el control por número de serie"
      );
      error.status = 400;
      throw error;
    }

    // 2. VALIDAR QUE EL DETALLE DEL PROVEEDOR
    // CORRESPONDA AL MATERIAL SELECCIONADO

    const detalleProveedor = await cliente.query(
      `
      SELECT id_detalle_proveedor
      FROM detalle_proveedor
      WHERE id_detalle_proveedor = $1
        AND id_material = $2
      `,
      [id_detalle_proveedor, id_material]
    );

    if (detalleProveedor.rows.length === 0) {
      const error = new Error(
        "El proveedor seleccionado no está asociado a este material"
      );
      error.status = 400;
      throw error;
    }

    // 3. VALIDAR NÚMERO DE SERIE DUPLICADO
    // Dentro del mismo material

    const duplicado = await cliente.query(
      `
      SELECT id_serie
      FROM serie_material
      WHERE id_material = $1
        AND UPPER(numero_serie) = UPPER($2)
      LIMIT 1
      `,
      [id_material, numero_serie]
    );

    if (duplicado.rows.length > 0) {
      const error = new Error(
        "Ya existe una herramienta de este material con ese número de serie"
      );
      error.status = 400;
      throw error;
    }

    // 4. REGISTRAR HERRAMIENTA
    // No se actualiza detalle_proveedor ni el stock general

    const resultado = await cliente.query(
      `
      INSERT INTO serie_material (
        id_material,
        id_detalle_proveedor,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        estado,
        estado_fisico,
        observaciones
      )
      VALUES ($1, $2, $3, $4, $5, 'disponible', 'bueno', $6)

      RETURNING
        id_serie,
        id_material,
        id_detalle_proveedor,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        estado,
        estado_fisico,
        observaciones,
        fecha_registro
      `,
      [
        id_material,
        id_detalle_proveedor,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        observaciones,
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

    const consulta = await cliente.query(
      `
      SELECT
        id_serie,
        id_material,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        estado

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

    if (serie.estado === "prestado") {
      const error = new Error(
        "No puedes modificar el identificador de una herramienta que está prestada"
      );
      error.status = 400;
      throw error;
    }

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

    const resultado = await cliente.query(
      `
      UPDATE serie_material
      SET
        numero_serie = $1,
        codigo_producto = $2,
        tipo_codigo = $3

      WHERE id_serie = $4

      RETURNING
        id_serie,
        id_material,
        id_detalle_proveedor,
        numero_serie,
        codigo_producto,
        tipo_codigo,
        estado,
        estado_fisico,
        observaciones,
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
// ACTUALIZAR ESTADO FÍSICO DE UNA SERIE
// ==========================================

const actualizarEstadoFisicoSerie = async ({
  id_serie,
  estado_fisico,
}) => {
  if (!ESTADOS_FISICOS.includes(estado_fisico)) {
    const error = new Error(
      "El estado físico seleccionado no es válido"
    );
    error.status = 400;
    throw error;
  }

  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    const consulta = await cliente.query(
      `
      SELECT
        id_serie,
        id_material,
        estado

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

    if (serie.estado === "prestado") {
      const error = new Error(
        "No puedes modificar el estado físico de una herramienta que está prestada"
      );
      error.status = 400;
      throw error;
    }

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

    const resultado = await cliente.query(
      `
      UPDATE serie_material
      SET estado_fisico = $1

      WHERE id_serie = $2

      RETURNING
        id_serie,
        id_material,
        estado,
        estado_fisico
      `,
      [
        estado_fisico,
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
  registrarSerie,
  actualizarSerie,
  actualizarEstadoFisicoSerie,
};
