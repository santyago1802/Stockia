const pool = require("../db/pool");

// ==========================================
// REGISTRAR UN PRÉSTAMO
// ==========================================

const crearPrestamo = async (
  id_usuario,
  id_material,
  cantidad,
  id_lote = null,
  id_serie = null
) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    // ==========================================
    // 1. VALIDAR MATERIAL
    // ==========================================

    const material = await cliente.query(
      `
      SELECT
        id_material,
        controla_vencimiento,
        controla_serie
      FROM material
      WHERE id_material = $1
      FOR UPDATE
      `,
      [id_material]
    );

    if (material.rows.length === 0) {
      const error = new Error("Material no encontrado");
      error.status = 404;
      throw error;
    }

    const controlaVencimiento =
      material.rows[0].controla_vencimiento;

    const controlaSerie =
      material.rows[0].controla_serie;

    // Validar cantidad.
    if (!Number.isInteger(Number(cantidad)) || Number(cantidad) <= 0) {
      const error = new Error(
        "La cantidad solicitada debe ser un número entero mayor que cero"
      );
      error.status = 400;
      throw error;
    }

    // Un material no puede manejar simultáneamente lotes y series.
    if (controlaVencimiento && controlaSerie) {
      const error = new Error(
        "El material no puede tener control por lote y por serie al mismo tiempo"
      );
      error.status = 400;
      throw error;
    }

    // Los materiales con vencimiento requieren lote y no usan series.
    if (controlaVencimiento && (!id_lote || id_serie)) {
      const error = new Error(
        "Debes seleccionar un lote para solicitar este material"
      );
      error.status = 400;
      throw error;
    }

    // Los materiales con control por serie requieren una serie específica.
    if (controlaSerie && (!id_serie || id_lote)) {
      const error = new Error(
        "Debes seleccionar un número de serie para solicitar este material"
      );
      error.status = 400;
      throw error;
    }

    // Un material serializado se presta de forma individual.
    if (controlaSerie && Number(cantidad) !== 1) {
      const error = new Error(
        "Los materiales controlados por número de serie se solicitan de una unidad a la vez"
      );
      error.status = 400;
      throw error;
    }

    // Los materiales normales no deben utilizar lotes ni series.
    if (!controlaVencimiento && !controlaSerie && (id_lote || id_serie)) {
      const error = new Error(
        "Este material no utiliza control de lotes ni de números de serie"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 2. VALIDAR LOTE O NÚMERO DE SERIE
    // ==========================================

    if (controlaVencimiento) {
      const lote = await cliente.query(
        `
        SELECT
          l.id_lote,
          l.id_detalle_proveedor,
          l.cantidad_disponible,
          l.fecha_vencimiento,
          dp.id_material
        FROM lote_material l
        INNER JOIN detalle_proveedor dp
          ON l.id_detalle_proveedor = dp.id_detalle_proveedor
        WHERE l.id_lote = $1
        FOR UPDATE OF l
        `,
        [id_lote]
      );

      if (lote.rows.length === 0) {
        const error = new Error("El lote seleccionado no existe");
        error.status = 404;
        throw error;
      }

      const loteSeleccionado = lote.rows[0];

      // Comprobar que el lote pertenezca al material solicitado.
      if (
        Number(loteSeleccionado.id_material) !== Number(id_material)
      ) {
        const error = new Error(
          "El lote seleccionado no pertenece al material solicitado"
        );
        error.status = 400;
        throw error;
      }

      // Comprobar disponibilidad.
      if (
        Number(loteSeleccionado.cantidad_disponible) <
        Number(cantidad)
      ) {
        const error = new Error(
          "El lote no tiene suficientes unidades disponibles"
        );
        error.status = 400;
        throw error;
      }

      if (Number(loteSeleccionado.cantidad_disponible) <= 0) {
        const error = new Error(
          "El lote seleccionado no tiene existencias disponibles"
        );
        error.status = 400;
        throw error;
      }

      // La validación de vencimiento y bloqueo por revisión
      // también se realiza en el trigger de movimientos.
    }

    // ==========================================
    // VALIDAR NÚMERO DE SERIE
    // ==========================================

    if (controlaSerie) {
      const serie = await cliente.query(
        `
        SELECT
          id_serie,
          id_material,
          id_detalle_proveedor,
          numero_serie,
          codigo_producto,
          estado
        FROM serie_material
        WHERE id_serie = $1
        FOR UPDATE
        `,
        [id_serie]
      );

      if (serie.rows.length === 0) {
        const error = new Error(
          "El número de serie seleccionado no existe"
        );
        error.status = 404;
        throw error;
      }

      const serieSeleccionada = serie.rows[0];

      // Comprobar que la serie pertenezca al material solicitado.
      if (
        Number(serieSeleccionada.id_material) !== Number(id_material)
      ) {
        const error = new Error(
          "El número de serie seleccionado no pertenece al material solicitado"
        );
        error.status = 400;
        throw error;
      }

      // Comprobar disponibilidad de la serie.
      if (serieSeleccionada.estado !== "disponible") {
        const error = new Error(
          "El número de serie seleccionado no está disponible para préstamo"
        );
        error.status = 400;
        throw error;
      }
    }

    // ==========================================
    // 3. CREAR PRÉSTAMO
    // ==========================================

    const prestamo = await cliente.query(
      `
      INSERT INTO prestamo (
        id_usuario,
        fecha_prestamo,
        estado
      )
      VALUES ($1, CURRENT_TIMESTAMP, 'pendiente')
      RETURNING id_prestamo
      `,
      [id_usuario]
    );

    const idPrestamo = prestamo.rows[0].id_prestamo;

    // ==========================================
    // 4. REGISTRAR DETALLE DEL PRÉSTAMO
    // ==========================================

    await cliente.query(
      `
      INSERT INTO detalle_prestamo (
        id_prestamo,
        id_material,
        cantidad,
        id_lote,
        id_serie
      )
      VALUES ($1, $2, $3, $4, $5)
      `,
      [
        idPrestamo,
        id_material,
        cantidad,
        id_lote || null,
        id_serie || null,
      ]
    );

    // ==========================================
    // 5. REGISTRAR SALIDA DE INVENTARIO
    // ==========================================

    // El trigger actualiza:
    // - El inventario general del proveedor.
    // - La cantidad disponible del lote, cuando corresponde.
    // - El estado de la serie, cuando corresponde.
    // - Las validaciones de vencimiento, lote y disponibilidad.

    await cliente.query(
      `
      INSERT INTO movimiento (
        id_prestamo,
        id_material,
        cantidad,
        observacion,
        id_usuario,
        id_tipo_movimiento,
        id_lote,
        id_serie
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        idPrestamo,
        id_material,
        cantidad,
        "Salida por préstamo",
        id_usuario,
        2,
        id_lote || null,
        id_serie || null,
      ]
    );

    await cliente.query("COMMIT");

    return idPrestamo;

  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;

  } finally {
    cliente.release();
  }
};

// ==========================================
// CONSULTAR PRÉSTAMOS
// ==========================================

const obtenerPrestamos = async (id_usuario, rol) => {
  let consulta = `
    SELECT
      p.id_prestamo,
      p.id_usuario,
      u.nombre_usuario,
      p.fecha_prestamo,
      p.fecha_devolucion,
      p.estado,
      dp.id_material,
      m.nombre_material,
      dp.cantidad,
      dp.id_lote,
      l.codigo_producto,
      l.fecha_vencimiento,
      dp.id_serie,
      s.numero_serie,
      s.codigo_producto AS codigo_producto_serie,
      s.tipo_codigo,
      s.estado AS estado_serie
    FROM prestamo p
    INNER JOIN usuario u
      ON p.id_usuario = u.id_usuario
    INNER JOIN detalle_prestamo dp
      ON p.id_prestamo = dp.id_prestamo
    INNER JOIN material m
      ON dp.id_material = m.id_material
    LEFT JOIN lote_material l
      ON dp.id_lote = l.id_lote
    LEFT JOIN serie_material s
      ON dp.id_serie = s.id_serie
  `;

  const parametros = [];

  // Los instructores solo consultan sus propios préstamos.
  if (rol === "Instructor") {
    consulta += `
      WHERE p.id_usuario = $1
    `;

    parametros.push(id_usuario);
  }

  consulta += `
    ORDER BY p.id_prestamo DESC
  `;

  const resultado = await pool.query(consulta, parametros);

  return resultado.rows;
};

// ==========================================
// DEVOLVER UN PRÉSTAMO
// ==========================================

const devolverPrestamo = async (id, id_usuario) => {
  const cliente = await pool.connect();

  try {
    await cliente.query("BEGIN");

    // ==========================================
    // 1. BUSCAR Y BLOQUEAR EL PRÉSTAMO
    // ==========================================

    const prestamo = await cliente.query(
      `
      SELECT
        estado,
        id_usuario
      FROM prestamo
      WHERE id_prestamo = $1
      FOR UPDATE
      `,
      [id]
    );

    if (prestamo.rows.length === 0) {
      const error = new Error("Préstamo no encontrado");
      error.status = 404;
      throw error;
    }

    // ==========================================
    // 2. VERIFICAR PROPIETARIO
    // ==========================================

    if (
      Number(prestamo.rows[0].id_usuario) !== Number(id_usuario)
    ) {
      const error = new Error(
        "No tienes permisos para devolver este préstamo"
      );
      error.status = 403;
      throw error;
    }

    // ==========================================
    // 3. VERIFICAR ESTADO
    // ==========================================

    if (prestamo.rows[0].estado === "devuelto") {
      const error = new Error("Este préstamo ya fue devuelto");
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 4. OBTENER DETALLE Y LOTE O SERIE ORIGINAL
    // ==========================================

    const detalle = await cliente.query(
      `
      SELECT
        id_material,
        cantidad,
        id_lote,
        id_serie
      FROM detalle_prestamo
      WHERE id_prestamo = $1
      `,
      [id]
    );

    if (detalle.rows.length === 0) {
      const error = new Error(
        "El préstamo no tiene materiales asociados"
      );
      error.status = 400;
      throw error;
    }

    // ==========================================
    // 5. REGISTRAR ENTRADA POR DEVOLUCIÓN
    // ==========================================

    // Se devuelve cada material al mismo lote o número de serie
    // del que salió. El trigger restituye el inventario y actualiza
    // el estado de la serie cuando corresponde.

    for (const item of detalle.rows) {
      await cliente.query(
        `
        INSERT INTO movimiento (
          id_prestamo,
          id_material,
          cantidad,
          observacion,
          id_usuario,
          id_tipo_movimiento,
          id_lote,
          id_serie
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [
          id,
          item.id_material,
          item.cantidad,
          "Entrada por devolución",
          id_usuario,
          1,
          item.id_lote || null,
          item.id_serie || null,
        ]
      );
    }

    // ==========================================
    // 6. ACTUALIZAR ESTADO DEL PRÉSTAMO
    // ==========================================

    await cliente.query(
      `
      UPDATE prestamo
      SET
        estado = 'devuelto',
        fecha_devolucion = CURRENT_TIMESTAMP
      WHERE id_prestamo = $1
      `,
      [id]
    );

    await cliente.query("COMMIT");

  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;

  } finally {
    cliente.release();
  }
};

// ==========================================
// HISTORIAL DE PRÉSTAMOS PARA MI PERFIL
// ==========================================

const obtenerHistorialPorUsuario = async (id_usuario) => {
  const resultado = await pool.query(
    `
    SELECT
      p.id_prestamo,
      p.fecha_prestamo,
      p.fecha_devolucion,
      p.estado,
      dp.id_material,
      m.nombre_material,
      dp.cantidad,
      dp.id_lote,
      l.codigo_producto,
      l.fecha_vencimiento,
      dp.id_serie,
      s.numero_serie,
      s.codigo_producto AS codigo_producto_serie,
      s.tipo_codigo,
      s.estado AS estado_serie
    FROM prestamo p
    INNER JOIN detalle_prestamo dp
      ON p.id_prestamo = dp.id_prestamo
    INNER JOIN material m
      ON dp.id_material = m.id_material
    LEFT JOIN lote_material l
      ON dp.id_lote = l.id_lote
    LEFT JOIN serie_material s
      ON dp.id_serie = s.id_serie
    WHERE p.id_usuario = $1
    ORDER BY p.fecha_prestamo DESC
    `,
    [id_usuario]
  );

  return resultado.rows;
};

// ==========================================
// EXPORTAR FUNCIONES
// ==========================================

module.exports = {
  crearPrestamo,
  obtenerPrestamos,
  devolverPrestamo,
  obtenerHistorialPorUsuario,
};