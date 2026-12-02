
const pool = require("../db/pool");

// ==========================================
// UTILIDADES
// ==========================================

const crearError = (mensaje, status = 400) => {
  const error = new Error(mensaje);
  error.status = status;
  return error;
};

// Convierte una cantidad a milésimas para evitar
// errores de precisión con números decimales.
const convertirAMilesimas = (valor, permitirCero = true) => {
  if (
    valor === undefined ||
    valor === null ||
    String(valor).trim() === ""
  ) {
    if (permitirCero) return 0;
    throw crearError("La cantidad es obligatoria");
  }

  const texto = String(valor).trim();

  if (!/^\d+(\.\d{1,3})?$/.test(texto)) {
    throw crearError(
      "La cantidad debe ser numérica y tener máximo 3 decimales"
    );
  }

  const partes = texto.split(".");
  const enteros = Number(partes[0]);
  const decimales = Number((partes[1] || "").padEnd(3, "0"));

  const resultado = enteros * 1000 + decimales;

  if (!Number.isSafeInteger(resultado)) {
    throw crearError("La cantidad ingresada es demasiado grande");
  }

  if (permitirCero && resultado < 0) {
    throw crearError("La cantidad no puede ser negativa");
  }

  if (!permitirCero && resultado <= 0) {
    throw crearError("La cantidad debe ser mayor que cero");
  }

  return resultado;
};

const validarCantidad = (valor) => {
  try {
    convertirAMilesimas(valor, false);
    return true;
  } catch {
    return false;
  }
};

const validarId = (valor) => {
  return (
    valor !== undefined &&
    valor !== null &&
    Number.isInteger(Number(valor)) &&
    Number(valor) > 0
  );
};

// ==========================================
// CONSULTA DE CANTIDADES YA DEVUELTAS
// ==========================================

const obtenerResumenDetalle = async (
  cliente,
  idPrestamo,
  idMaterial
) => {
  const resultado = await cliente.query(
    `
    SELECT
      dp.cantidad,

      dp.id_lote,
      dp.id_serie,
      dp.id_detalle_proveedor,

      dp.cantidad_perdida_aprobada,

      COALESCE(r.cantidad_buena, 0) AS cantidad_buena,
      COALESCE(r.cantidad_danada, 0) AS cantidad_danada,

      COALESCE(
        r.cantidad_bloqueada_vencimiento,
        0
      ) AS cantidad_bloqueada_vencimiento,

      COALESCE(
        r.cantidad_sin_clasificar,
        0
      ) AS cantidad_sin_clasificar,

      COALESCE(
        sp.cantidad_pendiente_perdida,
        0
      ) AS cantidad_pendiente_perdida

    FROM detalle_prestamo dp

    LEFT JOIN LATERAL (
      SELECT
        SUM(dd.cantidad_buena) AS cantidad_buena,
        SUM(dd.cantidad_danada) AS cantidad_danada,

        SUM(
          dd.cantidad_bloqueada_vencimiento
        ) AS cantidad_bloqueada_vencimiento,

        SUM(
          dd.cantidad_sin_clasificar
        ) AS cantidad_sin_clasificar

      FROM devolucion_detalle dd

      WHERE dd.id_prestamo = dp.id_prestamo
        AND dd.id_material = dp.id_material
    ) r ON TRUE

    LEFT JOIN LATERAL (
      SELECT
        SUM(s.cantidad) AS cantidad_pendiente_perdida

      FROM solicitud_perdida s

      WHERE s.id_prestamo = dp.id_prestamo
        AND s.id_material = dp.id_material
        AND s.estado = 'pendiente'
    ) sp ON TRUE

    WHERE dp.id_prestamo = $1
      AND dp.id_material = $2

    FOR UPDATE OF dp
    `,
    [idPrestamo, idMaterial]
  );

  if (resultado.rows.length === 0) {
    throw crearError(
      "El material no pertenece al préstamo",
      404
    );
  }

  const item = resultado.rows[0];

  const cantidadRegistrada =
    Number(item.cantidad_buena) +
    Number(item.cantidad_danada) +
    Number(item.cantidad_bloqueada_vencimiento) +
    Number(item.cantidad_sin_clasificar);

  const cantidadAprobada =
    Number(item.cantidad_perdida_aprobada);

  const cantidadPendientePerdida =
    Number(item.cantidad_pendiente_perdida);

  const cantidadPendiente =
    Number(item.cantidad) -
    cantidadRegistrada -
    cantidadAprobada -
    cantidadPendientePerdida;

  return {
    ...item,
    cantidad_pendiente: Math.max(cantidadPendiente, 0),
  };
};

// ==========================================
// REGISTRAR UN PRÉSTAMO
// ==========================================

const crearPrestamo = async (
  id_usuario,
  id_material,
  cantidad,
  id_lote = null,
  ids_series = [],
  id_detalle_proveedor = null
) => {
  const cliente = await pool.connect();

  let transaccionIniciada = false;

  const seriesSolicitadas = Array.isArray(ids_series)
    ? ids_series.map(Number)
    : ids_series !== null && ids_series !== undefined
      ? [Number(ids_series)]
      : [];

  if (
    seriesSolicitadas.some((id) => !Number.isInteger(id) || id <= 0) ||
    new Set(seriesSolicitadas).size !== seriesSolicitadas.length
  ) {
    cliente.release();
    throw crearError("La selección de series no es válida");
  }

  try {
    await cliente.query("BEGIN");
    transaccionIniciada = true;

    // 1. VALIDAR MATERIAL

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
      throw crearError("Material no encontrado", 404);
    }

    const controlaVencimiento =
      material.rows[0].controla_vencimiento;

    const controlaSerie =
      material.rows[0].controla_serie;

    // 2. VALIDAR CANTIDAD

    if (!validarCantidad(cantidad)) {
      throw crearError(
        "La cantidad debe ser mayor que cero y tener máximo 3 decimales"
      );
    }

    if (controlaVencimiento && controlaSerie) {
      throw crearError(
        "El material no puede controlarse simultáneamente por lote y por serie"
      );
    }

    if (controlaVencimiento && (!id_lote || seriesSolicitadas.length > 0)) {
      throw crearError(
        "Debes seleccionar un lote para solicitar este material"
      );
    }

    if (controlaSerie && (seriesSolicitadas.length === 0 || id_lote)) {
      throw crearError(
        "Debes seleccionar al menos una serie para solicitar este material"
      );
    }

    if (
      controlaSerie &&
      convertirAMilesimas(cantidad, false) !== seriesSolicitadas.length * 1000
    ) {
      throw crearError(
        "La cantidad debe coincidir con las herramientas seleccionadas"
      );
    }

    if (
      !controlaVencimiento &&
      !controlaSerie &&
      (id_lote || seriesSolicitadas.length > 0)
    ) {
      throw crearError(
        "Este material no utiliza control por lote ni por serie"
      );
    }

    let idDetalleProveedor = null;

    // 3. MATERIAL CONTROLADO POR LOTE

    if (controlaVencimiento) {
      const lote = await cliente.query(
        `
        SELECT
          l.id_lote,
          l.id_detalle_proveedor,
          l.cantidad_disponible,
          l.fecha_vencimiento,
          l.estado_revision,
          dp.id_material

        FROM lote_material l

        INNER JOIN detalle_proveedor dp
          ON l.id_detalle_proveedor = dp.id_detalle_proveedor

        WHERE l.id_lote = $1

        FOR UPDATE OF l, dp
        `,
        [id_lote]
      );

      if (lote.rows.length === 0) {
        throw crearError("El lote seleccionado no existe", 404);
      }

      const seleccionado = lote.rows[0];

      if (
        Number(seleccionado.id_material) !== Number(id_material)
      ) {
        throw crearError(
          "El lote seleccionado no pertenece al material solicitado"
        );
      }

      if (seleccionado.estado_revision !== "activo") {
        throw crearError(
          "El lote no está habilitado para préstamos"
        );
      }

      const vencimiento = new Date(seleccionado.fecha_vencimiento);
      const hoy = new Date();

      const fechaVencimiento = new Date(
        vencimiento.getFullYear(),
        vencimiento.getMonth(),
        vencimiento.getDate()
      );

      const fechaActual = new Date(
        hoy.getFullYear(),
        hoy.getMonth(),
        hoy.getDate()
      );

      if (fechaVencimiento < fechaActual) {
        throw crearError(
          "No se pueden prestar unidades de un lote vencido"
        );
      }

      if (
        Number(seleccionado.cantidad_disponible) <
        Number(cantidad)
      ) {
        throw crearError(
          "El lote no tiene suficientes unidades disponibles"
        );
      }

      idDetalleProveedor =
        seleccionado.id_detalle_proveedor;
    }

    // 4. MATERIAL CONTROLADO POR SERIE
    // Cada serie se registra en su propio préstamo para que las
    // devoluciones, el historial y el detalle sigan identificando
    // exactamente una herramienta, sin alterar el esquema existente.

    if (controlaSerie) {
      const consultaSeries = await cliente.query(
        `
        SELECT
          id_serie,
          id_material,
          id_detalle_proveedor,
          estado
        FROM serie_material
        WHERE id_serie = ANY($1::INTEGER[])
        ORDER BY id_serie
        FOR UPDATE
        `,
        [seriesSolicitadas]
      );

      if (consultaSeries.rows.length !== seriesSolicitadas.length) {
        throw crearError(
          "Una o varias herramientas seleccionadas no existen",
          404
        );
      }

      const seriesPorId = new Map(
        consultaSeries.rows.map((serie) => [
          Number(serie.id_serie),
          serie
        ])
      );

      // Conservar el orden de selección enviado desde la interfaz.
      const seriesValidadas = seriesSolicitadas.map((idSerie) => {
        const serie = seriesPorId.get(idSerie);

        if (!serie) {
          throw crearError(
            "Una herramienta seleccionada no existe",
            404
          );
        }

        if (Number(serie.id_material) !== Number(id_material)) {
          throw crearError(
            "Una herramienta seleccionada no pertenece al material solicitado"
          );
        }

        if (serie.estado !== "disponible") {
          throw crearError(
            `La herramienta con serie ${idSerie} ya no está disponible`
          );
        }

        return serie;
      });

      const idsPrestamos = [];

      for (const serie of seriesValidadas) {
        const encabezado = await cliente.query(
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

        const idPrestamoSerie =
          encabezado.rows[0].id_prestamo;

        await cliente.query(
          `
          INSERT INTO detalle_prestamo (
            id_prestamo,
            id_material,
            cantidad,
            id_lote,
            id_serie,
            id_detalle_proveedor
          )
          VALUES ($1, $2, 1, NULL, $3, $4)
          `,
          [
            idPrestamoSerie,
            id_material,
            serie.id_serie,
            serie.id_detalle_proveedor
          ]
        );

        // El trigger existente de movimientos mantiene el stock
        // y el estado de la serie, según la configuración actual.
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
            id_serie,
            id_detalle_proveedor
          )
          VALUES ($1, $2, 1, $3, $4, $5, NULL, $6, $7)
          `,
          [
            idPrestamoSerie,
            id_material,
            "Salida por préstamo",
            id_usuario,
            2,
            serie.id_serie,
            serie.id_detalle_proveedor
          ]
        );

        idsPrestamos.push(idPrestamoSerie);
      }

      await cliente.query("COMMIT");
      transaccionIniciada = false;

      return idsPrestamos;
    }

    // 5. MATERIAL NORMAL
    // Stockia asigna automáticamente el proveedor.

    if (!controlaVencimiento && !controlaSerie) {
      const proveedor = await cliente.query(
        `
        SELECT
          id_detalle_proveedor,
          id_material,
          cantidad
        FROM detalle_proveedor
        WHERE id_material = $1
          AND cantidad >= $2
        ORDER BY
          cantidad DESC,
          fecha_compra ASC NULLS LAST,
          id_detalle_proveedor ASC
        LIMIT 1
        FOR UPDATE
        `,
        [id_material, cantidad]
      );

      if (proveedor.rows.length === 0) {
        throw crearError(
          "No hay un proveedor asociado con existencias suficientes para la cantidad solicitada"
        );
      }

      // Se guarda el proveedor seleccionado automáticamente.
      idDetalleProveedor =
        proveedor.rows[0].id_detalle_proveedor;
    }

    // 6. CREAR PRÉSTAMO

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

    // 7. REGISTRAR DETALLE

    await cliente.query(
      `
      INSERT INTO detalle_prestamo (
        id_prestamo,
        id_material,
        cantidad,
        id_lote,
        id_serie,
        id_detalle_proveedor
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [
        idPrestamo,
        id_material,
        cantidad,
        id_lote || null,
        id_serie || null,
        idDetalleProveedor,
      ]
    );

    // 8. REGISTRAR SALIDA DE INVENTARIO
    // El trigger actualiza automáticamente las existencias.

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
        id_serie,
        id_detalle_proveedor
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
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
        idDetalleProveedor,
      ]
    );

    await cliente.query("COMMIT");
    transaccionIniciada = false;

    return idPrestamo;

  } catch (error) {
    if (transaccionIniciada) {
      await cliente.query("ROLLBACK");
    }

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

      dp.id_detalle_proveedor,
      prv.nombre_proveedor,

      dp.id_lote,
      l.codigo_producto,
      l.fecha_vencimiento,
      l.estado_revision,

      dp.id_serie,
      s.numero_serie,
      s.codigo_producto AS codigo_producto_serie,
      s.tipo_codigo,
      s.estado AS estado_serie,

      m.controla_vencimiento,
      m.controla_serie,

      COALESCE(r.cantidad_buena, 0)
        AS cantidad_devuelta_buena,

      COALESCE(r.cantidad_danada, 0)
        AS cantidad_devuelta_danada,

      COALESCE(r.cantidad_bloqueada, 0)
        AS cantidad_bloqueada_vencimiento,

      COALESCE(r.cantidad_sin_clasificar, 0)
        AS cantidad_sin_clasificar,

      dp.cantidad_perdida_aprobada,

      COALESCE(sp.cantidad_pendiente, 0)
        AS cantidad_perdida_pendiente,

      GREATEST(
        dp.cantidad
        - COALESCE(r.cantidad_buena, 0)
        - COALESCE(r.cantidad_danada, 0)
        - COALESCE(r.cantidad_bloqueada, 0)
        - COALESCE(r.cantidad_sin_clasificar, 0)
        - dp.cantidad_perdida_aprobada
        - COALESCE(sp.cantidad_pendiente, 0),
        0
      ) AS cantidad_pendiente

    FROM prestamo p

    INNER JOIN usuario u
      ON p.id_usuario = u.id_usuario

    INNER JOIN detalle_prestamo dp
      ON p.id_prestamo = dp.id_prestamo

    INNER JOIN material m
      ON dp.id_material = m.id_material

    LEFT JOIN detalle_proveedor dpr
      ON dp.id_detalle_proveedor = dpr.id_detalle_proveedor

    LEFT JOIN proveedor prv
      ON dpr.id_proveedor = prv.id_proveedor

    LEFT JOIN lote_material l
      ON dp.id_lote = l.id_lote

    LEFT JOIN serie_material s
      ON dp.id_serie = s.id_serie

    LEFT JOIN LATERAL (
      SELECT
        SUM(dd.cantidad_buena) AS cantidad_buena,
        SUM(dd.cantidad_danada) AS cantidad_danada,

        SUM(
          dd.cantidad_bloqueada_vencimiento
        ) AS cantidad_bloqueada,

        SUM(
          dd.cantidad_sin_clasificar
        ) AS cantidad_sin_clasificar

      FROM devolucion_detalle dd

      WHERE dd.id_prestamo = dp.id_prestamo
        AND dd.id_material = dp.id_material
    ) r ON TRUE

    LEFT JOIN LATERAL (
      SELECT
        SUM(sl.cantidad) AS cantidad_pendiente

      FROM solicitud_perdida sl

      WHERE sl.id_prestamo = dp.id_prestamo
        AND sl.id_material = dp.id_material
        AND sl.estado = 'pendiente'
    ) sp ON TRUE
  `;

  const parametros = [];

  if (rol === "Instructor") {
    consulta += `
      WHERE p.id_usuario = $1
    `;

    parametros.push(id_usuario);
  }

  consulta += `
    ORDER BY p.id_prestamo DESC, dp.id_material
  `;

  const resultado = await pool.query(
    consulta,
    parametros
  );

  return resultado.rows;
};

// ==========================================
// DEVOLVER PARCIALMENTE UN PRÉSTAMO
// ==========================================

const devolverPrestamo = async (
  id,
  id_usuario,
  detalles,
  observacion = null
) => {
  const cliente = await pool.connect();

  let transaccionIniciada = false;

  try {
    await cliente.query("BEGIN");
    transaccionIniciada = true;

    // 1. VALIDAR PRÉSTAMO Y BLOQUEARLO

    const prestamo = await cliente.query(
      `
      SELECT
        id_prestamo,
        id_usuario,
        estado

      FROM prestamo

      WHERE id_prestamo = $1

      FOR UPDATE
      `,
      [id]
    );

    if (prestamo.rows.length === 0) {
      throw crearError("Préstamo no encontrado", 404);
    }

    if (
      Number(prestamo.rows[0].id_usuario) !== Number(id_usuario)
    ) {
      throw crearError(
        "No tienes permisos para devolver este préstamo",
        403
      );
    }

    // 2. VALIDAR DETALLES RECIBIDOS

    if (!Array.isArray(detalles) || detalles.length === 0) {
      throw crearError(
        "Debes enviar al menos un material para devolver"
      );
    }

    const materialesRecibidos = new Set();

    const detallesNormalizados = detalles.map((item) => {
      if (!validarId(item.id_material)) {
        throw crearError("Hay un material con identificador inválido");
      }

      const idMaterial = Number(item.id_material);

      if (materialesRecibidos.has(idMaterial)) {
        throw crearError(
          "No puedes enviar el mismo material dos veces en una devolución"
        );
      }

      materialesRecibidos.add(idMaterial);

      const buena = convertirAMilesimas(
        item.cantidad_buena ?? 0
      );

      const danada = convertirAMilesimas(
        item.cantidad_danada ?? 0
      );

      const bloqueada = convertirAMilesimas(
        item.cantidad_bloqueada_vencimiento ?? 0
      );

      const total = buena + danada + bloqueada;

      if (total <= 0) {
        throw crearError(
          "Debes registrar una cantidad positiva para devolver"
        );
      }

      const observacionDano =
        item.observacion_dano
          ? String(item.observacion_dano).trim()
          : null;

      if (danada > 0 && !observacionDano) {
        throw crearError(
          "Debes describir el daño de los materiales que ingresan a mantenimiento"
        );
      }

      return {
        id_material: idMaterial,
        cantidad_buena: (buena / 1000).toFixed(3),
        cantidad_danada: (danada / 1000).toFixed(3),
        cantidad_bloqueada_vencimiento:
          (bloqueada / 1000).toFixed(3),
        observacion_dano: observacionDano,
        total_milesimas: total,
        buena_milesimas: buena,
        danada_milesimas: danada,
        bloqueada_milesimas: bloqueada,
      };
    });

    // 3. VALIDAR Y BLOQUEAR DETALLES DEL PRÉSTAMO

    const resultados = [];

    for (const item of detallesNormalizados) {
      const resumen = await obtenerResumenDetalle(
        cliente,
        id,
        item.id_material
      );

      const cantidadDisponible = convertirAMilesimas(
        resumen.cantidad_pendiente,
        true
      );

      if (item.total_milesimas > cantidadDisponible) {
        throw crearError(
          `La cantidad que intentas devolver del material ${item.id_material} supera las unidades pendientes`
        );
      }

      // 4. VALIDAR TIPO DE MATERIAL

      const material = await cliente.query(
        `
        SELECT
          id_material,
          controla_vencimiento,
          controla_serie

        FROM material

        WHERE id_material = $1
        `,
        [item.id_material]
      );

      if (material.rows.length === 0) {
        throw crearError("Material no encontrado", 404);
      }

      const controlaVencimiento =
        material.rows[0].controla_vencimiento;

      const controlaSerie =
        material.rows[0].controla_serie;

      if (controlaVencimiento && controlaSerie) {
        throw crearError(
          "El material no puede tener control por lote y por serie al mismo tiempo"
        );
      }

      if (controlaVencimiento && !resumen.id_lote) {
        throw crearError(
          "El préstamo no tiene asociado el lote correspondiente"
        );
      }

      if (controlaSerie && !resumen.id_serie) {
        throw crearError(
          "El préstamo no tiene asociada la serie correspondiente"
        );
      }

      if (!controlaVencimiento && !controlaSerie &&
          (resumen.id_lote || resumen.id_serie)) {
        throw crearError(
          "El tipo de control del material no coincide con el préstamo"
        );
      }

      // 5. VALIDAR LOTES VENCIDOS O BLOQUEADOS

      if (controlaVencimiento) {
        const lote = await cliente.query(
          `
          SELECT
            id_lote,
            id_detalle_proveedor,
            fecha_vencimiento,
            estado_revision

          FROM lote_material

          WHERE id_lote = $1

          FOR UPDATE
          `,
          [resumen.id_lote]
        );

        if (lote.rows.length === 0) {
          throw crearError("No se encontró el lote del préstamo", 404);
        }

        const loteActual = lote.rows[0];

        const fechaVencimiento = new Date(
          loteActual.fecha_vencimiento
        );

        const hoy = new Date();

        const fechaLote = new Date(
          fechaVencimiento.getFullYear(),
          fechaVencimiento.getMonth(),
          fechaVencimiento.getDate()
        );

        const fechaHoy = new Date(
          hoy.getFullYear(),
          hoy.getMonth(),
          hoy.getDate()
        );

        const loteBloqueado =
          loteActual.estado_revision !== "activo" ||
          fechaLote < fechaHoy;

        if (loteBloqueado) {
          if (
            item.bloqueada_milesimas !== item.total_milesimas
          ) {
            throw crearError(
              "El lote está vencido o bloqueado. Todas sus unidades deben clasificarse como bloqueadas por vencimiento"
            );
          }
        } else if (item.bloqueada_milesimas > 0) {
          throw crearError(
            "No puedes clasificar como vencidas unidades de un lote activo y vigente"
          );
        }
      } else if (item.bloqueada_milesimas > 0) {
        throw crearError(
          "Solo los materiales controlados por lote pueden clasificarse como bloqueados por vencimiento"
        );
      }

      // 6. VALIDAR MATERIALES CONTROLADOS POR SERIE

      if (controlaSerie) {
        if (item.total_milesimas !== 1000) {
          throw crearError(
            "Los materiales controlados por serie se devuelven de una unidad a la vez"
          );
        }

        if (item.bloqueada_milesimas > 0) {
          throw crearError(
            "Un material controlado por serie no puede clasificarse como bloqueado por vencimiento"
          );
        }

        if (
          item.buena_milesimas !== 1000 &&
          item.danada_milesimas !== 1000
        ) {
          throw crearError(
            "La unidad serializada debe clasificarse completamente como buena o dañada"
          );
        }

        const serie = await cliente.query(
          `
          SELECT
            id_serie,
            id_material,
            estado

          FROM serie_material

          WHERE id_serie = $1

          FOR UPDATE
          `,
          [resumen.id_serie]
        );

        if (serie.rows.length === 0) {
          throw crearError("No se encontró la serie del préstamo", 404);
        }

        if (serie.rows[0].estado !== "prestado") {
          throw crearError(
            "La serie no se encuentra actualmente en estado prestado"
          );
        }
      }

      resultados.push({
        ...item,
        resumen,
        controlaVencimiento,
        controlaSerie,
      });
    }

    // 7. CREAR ENCABEZADO DE DEVOLUCIÓN

    const devolucion = await cliente.query(
      `
      INSERT INTO devolucion (
        id_prestamo,
        id_usuario_recibe,
        observacion
      )
      VALUES ($1, $2, $3)

      RETURNING id_devolucion
      `,
      [
        id,
        id_usuario,
        observacion || null,
      ]
    );

    const idDevolucion =
      devolucion.rows[0].id_devolucion;

    // 8. REGISTRAR CADA MATERIAL DEVUELTO

    for (const item of resultados) {
      const resumen = item.resumen;

      const detalleDevolucion = await cliente.query(
        `
        INSERT INTO devolucion_detalle (
          id_devolucion,
          id_prestamo,
          id_material,
          cantidad_buena,
          cantidad_danada,
          observacion_dano,
          cantidad_bloqueada_vencimiento,
          cantidad_sin_clasificar
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 0)

        RETURNING id_devolucion_detalle
        `,
        [
          idDevolucion,
          id,
          item.id_material,
          item.cantidad_buena,
          item.cantidad_danada,
          item.observacion_dano,
          item.cantidad_bloqueada_vencimiento,
        ]
      );

      const idDetalleDevolucion =
        detalleDevolucion.rows[0].id_devolucion_detalle;

      // 9. REGISTRAR UNIDADES DAÑADAS EN MANTENIMIENTO

      if (item.danada_milesimas > 0) {
        if (item.controlaSerie) {
          // La serie queda en mantenimiento.
          await cliente.query(
            `
            UPDATE serie_material

            SET estado = 'mantenimiento'

            WHERE id_serie = $1
              AND estado = 'prestado'
            `,
            [resumen.id_serie]
          );
        }

        await cliente.query(
          `
          INSERT INTO mantenimiento_material (
            id_devolucion_detalle,
            id_material,
            id_detalle_proveedor,
            id_lote,
            id_serie,
            cantidad,
            descripcion_dano,
            estado,
            id_usuario_registra
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'pendiente', $8)
          `,
          [
            idDetalleDevolucion,
            item.id_material,
            resumen.id_detalle_proveedor || null,
            resumen.id_lote || null,
            resumen.id_serie || null,
            item.cantidad_danada,
            item.observacion_dano,
            id_usuario,
          ]
        );
      }

      // 10. REGISTRAR ENTRADA DE UNIDADES BUENAS
      // El trigger actualiza automáticamente el inventario.
      // No se insertan movimientos por unidades dañadas
      // ni por unidades bloqueadas por vencimiento.

      if (item.buena_milesimas > 0) {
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
            id_serie,
            id_detalle_proveedor
          )
          VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8)
          `,
          [
            id,
            item.id_material,
            item.cantidad_buena,
            "Entrada por devolución",
            id_usuario,
            resumen.id_lote || null,
            resumen.id_serie || null,
            resumen.id_detalle_proveedor || null,
          ]
        );
      }

      // 11. ACTUALIZAR CONTADORES DEL DETALLE
      // Las cantidades históricas sin clasificar se contabilizan
      // desde devolucion_detalle y no se duplican aquí.

      await cliente.query(
        `
        UPDATE detalle_prestamo

        SET
          cantidad_devuelta_buena =
            cantidad_devuelta_buena + $3,

          cantidad_devuelta_danada =
            cantidad_devuelta_danada + $4,

          cantidad_bloqueada_vencimiento =
            cantidad_bloqueada_vencimiento + $5

        WHERE id_prestamo = $1
          AND id_material = $2
        `,
        [
          id,
          item.id_material,
          item.cantidad_buena,
          item.cantidad_danada,
          item.cantidad_bloqueada_vencimiento,
        ]
      );
    }

    // 12. RECALCULAR ESTADO GENERAL DEL PRÉSTAMO

    const estadoCalculado = await cliente.query(
      `
      SELECT
        COUNT(*) AS total_detalles,

        SUM(
          dp.cantidad
          - COALESCE(r.cantidad_buena, 0)
          - COALESCE(r.cantidad_danada, 0)
          - COALESCE(r.cantidad_bloqueada, 0)
          - COALESCE(r.cantidad_sin_clasificar, 0)
          - dp.cantidad_perdida_aprobada
        ) AS cantidad_pendiente,

        SUM(
          COALESCE(r.cantidad_buena, 0)
          + COALESCE(r.cantidad_danada, 0)
          + COALESCE(r.cantidad_bloqueada, 0)
          + COALESCE(r.cantidad_sin_clasificar, 0)
          + dp.cantidad_perdida_aprobada
        ) AS cantidad_contabilizada,

        SUM(
          COALESCE(sp.cantidad_pendiente, 0)
        ) AS cantidad_perdida_pendiente

      FROM detalle_prestamo dp

      LEFT JOIN LATERAL (
        SELECT
          SUM(dd.cantidad_buena) AS cantidad_buena,
          SUM(dd.cantidad_danada) AS cantidad_danada,

          SUM(
            dd.cantidad_bloqueada_vencimiento
          ) AS cantidad_bloqueada,

          SUM(
            dd.cantidad_sin_clasificar
          ) AS cantidad_sin_clasificar

        FROM devolucion_detalle dd

        WHERE dd.id_prestamo = dp.id_prestamo
          AND dd.id_material = dp.id_material
      ) r ON TRUE

      LEFT JOIN LATERAL (
        SELECT
          SUM(sl.cantidad) AS cantidad_pendiente

        FROM solicitud_perdida sl

        WHERE sl.id_prestamo = dp.id_prestamo
          AND sl.id_material = dp.id_material
          AND sl.estado = 'pendiente'
      ) sp ON TRUE

      WHERE dp.id_prestamo = $1
      `,
      [id]
    );

    const estado = estadoCalculado.rows[0];

    const pendiente = Number(estado.cantidad_pendiente || 0);
    const contabilizada = Number(
      estado.cantidad_contabilizada || 0
    );

    const perdidasPendientes = Number(
      estado.cantidad_perdida_pendiente || 0
    );

    let nuevoEstado = "pendiente";

    if (
      pendiente <= 0.000001 &&
      perdidasPendientes <= 0.000001
    ) {
      nuevoEstado = "devuelto";
    } else if (contabilizada > 0) {
      nuevoEstado = "parcial";
    }

    
await cliente.query(
  `
  UPDATE prestamo

  SET
    estado = $2::varchar,

    fecha_devolucion = CASE
      WHEN $2::varchar = 'devuelto'::varchar
        THEN COALESCE(fecha_devolucion, CURRENT_TIMESTAMP)
      ELSE NULL
    END

  WHERE id_prestamo = $1
  `,
  [id, nuevoEstado]
);


    await cliente.query("COMMIT");
    transaccionIniciada = false;

    return {
      id_devolucion: idDevolucion,
      id_prestamo: Number(id),
      estado: nuevoEstado,
      materiales_procesados: resultados.length,
      mensaje: "Devolución registrada correctamente",
    };

  } catch (error) {
    if (transaccionIniciada) {
      await cliente.query("ROLLBACK");
    }

    throw error;

  } finally {
    cliente.release();
  }
};

// ==========================================
// HISTORIAL DE PRÉSTAMOS POR USUARIO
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

      dp.id_detalle_proveedor,
      prv.nombre_proveedor,

      dp.id_lote,
      l.codigo_producto,
      l.fecha_vencimiento,
      l.estado_revision,

      dp.id_serie,
      s.numero_serie,
      s.codigo_producto AS codigo_producto_serie,
      s.tipo_codigo,
      s.estado AS estado_serie,

      COALESCE(r.cantidad_buena, 0)
        AS cantidad_devuelta_buena,

      COALESCE(r.cantidad_danada, 0)
        AS cantidad_devuelta_danada,

      COALESCE(r.cantidad_bloqueada, 0)
        AS cantidad_bloqueada_vencimiento,

      COALESCE(r.cantidad_sin_clasificar, 0)
        AS cantidad_sin_clasificar,

      dp.cantidad_perdida_aprobada,

      GREATEST(
        dp.cantidad
        - COALESCE(r.cantidad_buena, 0)
        - COALESCE(r.cantidad_danada, 0)
        - COALESCE(r.cantidad_bloqueada, 0)
        - COALESCE(r.cantidad_sin_clasificar, 0)
        - dp.cantidad_perdida_aprobada,
        0
      ) AS cantidad_pendiente

    FROM prestamo p

    INNER JOIN detalle_prestamo dp
      ON p.id_prestamo = dp.id_prestamo

    INNER JOIN material m
      ON dp.id_material = m.id_material

    LEFT JOIN detalle_proveedor dpr
      ON dp.id_detalle_proveedor = dpr.id_detalle_proveedor

    LEFT JOIN proveedor prv
      ON dpr.id_proveedor = prv.id_proveedor

    LEFT JOIN lote_material l
      ON dp.id_lote = l.id_lote

    LEFT JOIN serie_material s
      ON dp.id_serie = s.id_serie

    LEFT JOIN LATERAL (
      SELECT
        SUM(dd.cantidad_buena) AS cantidad_buena,
        SUM(dd.cantidad_danada) AS cantidad_danada,

        SUM(
          dd.cantidad_bloqueada_vencimiento
        ) AS cantidad_bloqueada,

        SUM(
          dd.cantidad_sin_clasificar
        ) AS cantidad_sin_clasificar

      FROM devolucion_detalle dd

      WHERE dd.id_prestamo = dp.id_prestamo
        AND dd.id_material = dp.id_material
    ) r ON TRUE

    WHERE p.id_usuario = $1

    ORDER BY p.fecha_prestamo DESC, dp.id_material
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
