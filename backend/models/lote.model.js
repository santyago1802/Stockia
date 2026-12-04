
const pool = require("../db/pool");

// ==========================================
// CONSULTAR LOTES DE UN MATERIAL
// ==========================================

const obtenerLotesPorMaterial = async (id_material) => {
  const resultado = await pool.query(
    `
    SELECT
      l.id_lote,
      l.id_detalle_proveedor,
      dp.id_material,
      m.nombre_material,
      p.nombre_proveedor,
      l.codigo_producto,
      l.tipo_codigo,
      l.fecha_ingreso,
      l.fecha_vencimiento,
      l.cantidad_disponible,
      l.estado_revision,
      l.fecha_revision,
      l.fecha_registro,

      CASE
        WHEN l.fecha_vencimiento < CURRENT_DATE
          THEN 'vencido'
        WHEN l.fecha_vencimiento <= CURRENT_DATE + 15
          THEN 'por_vencer'
        ELSE 'vigente'
      END AS estado_vencimiento

    FROM lote_material l

    INNER JOIN detalle_proveedor dp
      ON l.id_detalle_proveedor = dp.id_detalle_proveedor

    INNER JOIN material m
      ON dp.id_material = m.id_material

    INNER JOIN proveedor p
      ON dp.id_proveedor = p.id_proveedor

    WHERE dp.id_material = $1

    ORDER BY
      l.fecha_vencimiento ASC,
      l.id_lote ASC
    `,
    [id_material]
  );

  return resultado.rows;
};

// ==========================================
// BUSCAR LOTES POR CÓDIGO QR O DE BARRAS
// ==========================================

const buscarLotesPorCodigo = async (codigo_producto) => {
  const resultado = await pool.query(
    `
    SELECT
      l.id_lote,
      l.id_detalle_proveedor,
      dp.id_material,
      m.nombre_material,
      p.nombre_proveedor,
      l.codigo_producto,
      l.tipo_codigo,
      l.fecha_ingreso,
      l.fecha_vencimiento,
      l.cantidad_disponible,
      l.estado_revision,

      CASE
        WHEN l.fecha_vencimiento < CURRENT_DATE
          THEN 'vencido'
        WHEN l.fecha_vencimiento <= CURRENT_DATE + 15
          THEN 'por_vencer'
        ELSE 'vigente'
      END AS estado_vencimiento,

      CASE
        WHEN l.fecha_vencimiento < CURRENT_DATE
          THEN FALSE
        WHEN l.estado_revision IS DISTINCT FROM 'activo'
          THEN FALSE
        WHEN l.cantidad_disponible <= 0
          THEN FALSE
        ELSE TRUE
      END AS disponible_para_solicitud

    FROM lote_material l

    INNER JOIN detalle_proveedor dp
      ON l.id_detalle_proveedor = dp.id_detalle_proveedor

    INNER JOIN material m
      ON dp.id_material = m.id_material

    INNER JOIN proveedor p
      ON dp.id_proveedor = p.id_proveedor

    WHERE l.codigo_producto = $1
      AND m.controla_vencimiento = TRUE

    ORDER BY
      l.fecha_vencimiento ASC,
      l.id_lote ASC
    `,
    [codigo_producto]
  );

  return resultado.rows;
};

// ==========================================
// REGISTRAR UN LOTE
// ==========================================

const crearLote = async ({
  id_detalle_proveedor,
  codigo_producto,
  tipo_codigo,
  fecha_vencimiento,
  cantidad_disponible,
  id_usuario,
  registrar_entrada = false,
}) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    // ==========================================
    // 1. VALIDAR DATOS RECIBIDOS
    // ==========================================

    if (
      !Number.isInteger(Number(id_detalle_proveedor)) ||
      Number(id_detalle_proveedor) <= 0
    ) {
      const error = new Error(
        "El registro del proveedor no es válido"
      );
      error.status = 400;
      throw error;
    }

    if (
      !codigo_producto ||
      typeof codigo_producto !== "string" ||
      codigo_producto.trim().length === 0 ||
      codigo_producto.length > 150
    ) {
      const error = new Error(
        "Debes registrar un código original válido"
      );
      error.status = 400;
      throw error;
    }

    if (!["QR", "barras"].includes(tipo_codigo)) {
      const error = new Error(
        "El tipo de código debe ser QR o barras"
      );
      error.status = 400;
      throw error;
    }

    const cantidadLote = Number(cantidad_disponible);
    if (
      !Number.isFinite(cantidadLote) ||
      cantidadLote <= 0 ||
      !/^\d+(\.\d{1,3})?$/.test(String(cantidad_disponible))
    ) {
      const error = new Error(
        "La cantidad del lote debe ser mayor que cero y admitir máximo 3 decimales"
      );
      error.status = 400;
      throw error;
    }

    // Validar formato y existencia de la fecha.
    if (
      typeof fecha_vencimiento !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fecha_vencimiento)
    ) {
      const error = new Error(
        "La fecha de vencimiento debe tener el formato YYYY-MM-DD"
      );
      error.status = 400;
      throw error;
    }

    const fechaValidada = new Date(
      `${fecha_vencimiento}T00:00:00.000Z`
    );

    if (
      Number.isNaN(fechaValidada.getTime()) ||
      fechaValidada.toISOString().slice(0, 10) !== fecha_vencimiento
    ) {
      const error = new Error(
        "La fecha de vencimiento no es válida"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 2. BLOQUEAR Y CONSULTAR INVENTARIO GENERAL
    // ==========================================

    const detalle = await cliente.query(
      `
      SELECT
        dp.id_detalle_proveedor,
        dp.id_material,
        dp.cantidad,
        m.nombre_material,
        m.controla_vencimiento

      FROM detalle_proveedor dp

      INNER JOIN material m
        ON dp.id_material = m.id_material

      WHERE dp.id_detalle_proveedor = $1

      FOR UPDATE OF dp
      `,
      [id_detalle_proveedor]
    );

    if (detalle.rows.length === 0) {
      const error = new Error(
        "No se encontró el registro del proveedor y material"
      );
      error.status = 404;
      throw error;
    }

    const material = detalle.rows[0];

    if (!material.controla_vencimiento) {
      const error = new Error(
        "Este material no tiene activado el control de vencimiento"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 3. CONSULTAR CANTIDAD YA ASIGNADA A LOTES
    // ==========================================

    const asignacion = await cliente.query(
      `
      SELECT
        COALESCE(SUM(cantidad_disponible), 0)::NUMERIC
          AS cantidad_asignada

      FROM lote_material

      WHERE id_detalle_proveedor = $1
      `,
      [id_detalle_proveedor]
    );

    const cantidadAsignada = Number(
      asignacion.rows[0].cantidad_asignada
    );

    const cantidadGeneral = Number(material.cantidad);

    const cantidadNueva = Number(cantidad_disponible);

    // ==========================================
    // 4. VALIDAR ORIGEN DE LA CANTIDAD
    // ==========================================

    // registrar_entrada=true se usa exclusivamente para la primera
    // entrada física del material. El lote nace en cero y el movimiento
    // incrementa lote + detalle_proveedor mediante el trigger.
    // En modo asignación, la cantidad ya existe en detalle_proveedor.

    if (!registrar_entrada && cantidadAsignada + cantidadNueva > cantidadGeneral) {
      const error = new Error(
        `No puedes asignar ${cantidadNueva} unidades. ` +
        `El inventario general tiene ${cantidadGeneral} unidades ` +
        `y ya hay ${cantidadAsignada} asignadas a otros lotes.`
      );

      error.status = 400;
      throw error;
    }

    // ==========================================
    // 5. REGISTRAR EL LOTE
    // ==========================================

    // Los lotes que ya llegan vencidos quedan bloqueados.
    // Los demás quedan activos para su revisión y uso.

    const resultado = await cliente.query(
      `
      INSERT INTO lote_material (
        id_detalle_proveedor,
        codigo_producto,
        tipo_codigo,
        fecha_ingreso,
        fecha_vencimiento,
        cantidad_disponible,
        estado_revision
      )
      VALUES (
        $1,
        $2,
        $3,
        CURRENT_DATE,
        $4,
        $5,
        CASE
          WHEN $4::DATE < CURRENT_DATE
            THEN 'bloqueado'
          ELSE 'activo'
        END
      )
      RETURNING *
      `,
      [
        id_detalle_proveedor,
        codigo_producto.trim(),
        tipo_codigo,
        fecha_vencimiento,
        registrar_entrada ? 0 : cantidadNueva,
      ]
    );

    let loteCreado = resultado.rows[0];

    if (registrar_entrada) {
      if (!Number.isInteger(Number(id_usuario)) || Number(id_usuario) <= 0) {
        const error = new Error("No se pudo identificar al usuario que registra la entrada");
        error.status = 401;
        throw error;
      }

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
            $6,
            NULL
          FROM tipo_movimiento tm
          WHERE LOWER(tm.tipo_movimiento) = 'entrada'
          RETURNING id_movimiento
        `,
        [
          material.id_material,
          cantidadNueva,
          "Entrada inicial registrada mediante lote",
          Number(id_usuario),
          Number(id_detalle_proveedor),
          loteCreado.id_lote,
        ]
      );

      if (entrada.rowCount !== 1) {
        const error = new Error("No se encontró el tipo de movimiento Entrada.");
        error.status = 500;
        throw error;
      }

      const loteActualizado = await cliente.query(
        `SELECT * FROM lote_material WHERE id_lote = $1`,
        [loteCreado.id_lote]
      );
      loteCreado = loteActualizado.rows[0];
    }

    await cliente.query("COMMIT");

    return loteCreado;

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
  obtenerLotesPorMaterial,
  buscarLotesPorCodigo,
  crearLote,
};
