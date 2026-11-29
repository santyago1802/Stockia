
const movimientoService = require("../services/movimiento.service");
const pool = require("../db/pool");

jest.mock("../services/movimiento.service", () => ({
  obtenerMovimientos: jest.fn(),
  obtenerResumenMovimientos: jest.fn(),
  registrarEntrada: jest.fn(),
  obtenerMovimientosPorUsuario: jest.fn(),
}));

jest.mock("../db/pool", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

const {
  obtenerMovimientos,
  registrarEntrada,
  obtenerMovimientosPorUsuario,
} = require("../controllers/movimiento.controller");

const movimientoModel = require("../models/movimiento.model");

// ==========================================
// UTILIDADES PARA LAS PRUEBAS
// ==========================================

const crearResponse = () => {
  const res = {};

  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);

  return res;
};

const crearRequest = (datos = {}) => ({
  query: {},
  body: {},
  usuario: { id_usuario: 1 },
  ...datos,
});

beforeEach(() => {
  jest.clearAllMocks();
});

// ==========================================
// PRUEBAS DEL CONTROLADOR
// ==========================================

describe("Controlador de movimientos", () => {
  // ------------------------------------------
  // CONSULTAR MOVIMIENTOS
  // ------------------------------------------

  describe("obtenerMovimientos", () => {
    test("consulta movimientos y resumen sin filtros", async () => {
      const movimientos = [{ id_movimiento: 1 }];
      const resumen = {
        total_movimientos: 1,
        total_entradas: 5,
        total_salidas: 2,
      };

      movimientoService.obtenerMovimientos.mockResolvedValue(movimientos);
      movimientoService.obtenerResumenMovimientos.mockResolvedValue(resumen);

      const req = crearRequest();
      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(movimientoService.obtenerMovimientos).toHaveBeenCalledWith({
        mes: null,
        anio: null,
        tipo: null,
      });

      expect(movimientoService.obtenerResumenMovimientos).toHaveBeenCalledWith({
        mes: null,
        anio: null,
        tipo: null,
      });

      expect(res.json).toHaveBeenCalledWith({
        movimientos,
        resumen,
      });
    });

    test("consulta movimientos aplicando todos los filtros", async () => {
      movimientoService.obtenerMovimientos.mockResolvedValue([]);
      movimientoService.obtenerResumenMovimientos.mockResolvedValue({});

      const req = crearRequest({
        query: {
          mes: "11",
          anio: "2026",
          tipo: "ENTRADA",
        },
      });

      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(movimientoService.obtenerMovimientos).toHaveBeenCalledWith({
        mes: 11,
        anio: 2026,
        tipo: "entrada",
      });

      expect(movimientoService.obtenerResumenMovimientos).toHaveBeenCalledWith({
        mes: 11,
        anio: 2026,
        tipo: "entrada",
      });

      expect(res.json).toHaveBeenCalled();
    });

    test("acepta el tipo salida en minúsculas", async () => {
      movimientoService.obtenerMovimientos.mockResolvedValue([]);
      movimientoService.obtenerResumenMovimientos.mockResolvedValue({});

      const req = crearRequest({
        query: { tipo: "salida" },
      });

      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(movimientoService.obtenerMovimientos).toHaveBeenCalledWith({
        mes: null,
        anio: null,
        tipo: "salida",
      });
    });

    test.each(["0", "13", "abc", "1.5"])(
      "rechaza el mes %s",
      async (mes) => {
        const req = crearRequest({
          query: { mes },
        });

        const res = crearResponse();

        await obtenerMovimientos(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          mensaje: "El mes debe ser un número entre 1 y 12",
        });

        expect(movimientoService.obtenerMovimientos).not.toHaveBeenCalled();
      }
    );

    test("rechaza un año inferior a 2000", async () => {
      const req = crearRequest({
        query: { anio: "1999" },
      });

      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "El año no es válido",
      });
    });

    test("rechaza un año superior a 2100", async () => {
      const req = crearRequest({
        query: { anio: "2101" },
      });

      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    test("rechaza un año que no sea entero", async () => {
      const req = crearRequest({
        query: { anio: "2026.5" },
      });

      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    test.each(["compra", "devolucion", "otro"])(
      "rechaza el tipo de movimiento %s",
      async (tipo) => {
        const req = crearRequest({
          query: { tipo },
        });

        const res = crearResponse();

        await obtenerMovimientos(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          mensaje: "El tipo debe ser entrada o salida",
        });

        expect(movimientoService.obtenerMovimientos).not.toHaveBeenCalled();
      }
    );

    test("responde 500 si falla la consulta de movimientos", async () => {
      const errorOriginal = console.error;
      console.error = jest.fn();

      movimientoService.obtenerMovimientos.mockRejectedValue(
        new Error("Error de consulta")
      );

      const req = crearRequest();
      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Error al consultar los movimientos",
      });

      console.error = errorOriginal;
    });

    test("responde 500 si falla la consulta del resumen", async () => {
      const errorOriginal = console.error;
      console.error = jest.fn();

      movimientoService.obtenerMovimientos.mockResolvedValue([]);
      movimientoService.obtenerResumenMovimientos.mockRejectedValue(
        new Error("Error en resumen")
      );

      const req = crearRequest();
      const res = crearResponse();

      await obtenerMovimientos(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Error al consultar los movimientos",
      });

      console.error = errorOriginal;
    });
  });

  // ------------------------------------------
  // REGISTRAR ENTRADA
  // ------------------------------------------

  describe("registrarEntrada", () => {
    test("registra una entrada correctamente", async () => {
      const movimiento = {
        id_movimiento: 1,
        id_material: 5,
        cantidad: 10,
        id_usuario: 1,
      };

      movimientoService.registrarEntrada.mockResolvedValue(movimiento);

      const req = crearRequest({
        body: {
          id_material: "5",
          cantidad: "10",
          observacion: "Compra de materiales",
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(movimientoService.registrarEntrada).toHaveBeenCalledWith({
        id_material: 5,
        cantidad: 10,
        observacion: "Compra de materiales",
        id_usuario: 1,
      });

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Entrada de inventario registrada correctamente",
        movimiento,
      });
    });

    test("rechaza un ID de material no válido", async () => {
      const req = crearRequest({
        body: {
          id_material: "abc",
          cantidad: 10,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Debes seleccionar un material válido",
      });

      expect(movimientoService.registrarEntrada).not.toHaveBeenCalled();
    });

    test("rechaza un ID de material igual a cero", async () => {
      const req = crearRequest({
        body: {
          id_material: 0,
          cantidad: 10,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    test.each(["0", "-5", "abc", "1.5"])(
      "rechaza la cantidad %s",
      async (cantidad) => {
        const req = crearRequest({
          body: {
            id_material: 1,
            cantidad,
          },
        });

        const res = crearResponse();

        await registrarEntrada(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
          mensaje: "La cantidad debe ser un número entero mayor que cero",
        });

        expect(movimientoService.registrarEntrada).not.toHaveBeenCalled();
      }
    );

    test("rechaza una observación que no sea texto", async () => {
      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
          observacion: 123,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "La observación no puede superar los 500 caracteres",
      });
    });

    test("rechaza una observación superior a 500 caracteres", async () => {
      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
          observacion: "A".repeat(501),
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    test("utiliza la observación predeterminada cuando no se envía", async () => {
      movimientoService.registrarEntrada.mockResolvedValue({
        id_movimiento: 2,
      });

      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(movimientoService.registrarEntrada).toHaveBeenCalledWith({
        id_material: 1,
        cantidad: 5,
        observacion: "Reposición de inventario",
        id_usuario: 1,
      });

      expect(res.status).toHaveBeenCalledWith(201);
    });

    test("recorta los espacios de la observación", async () => {
      movimientoService.registrarEntrada.mockResolvedValue({
        id_movimiento: 3,
      });

      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
          observacion: "  Reposición  ",
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(movimientoService.registrarEntrada).toHaveBeenCalledWith(
        expect.objectContaining({
          observacion: "Reposición",
        })
      );
    });

    test("utiliza la observación predeterminada cuando se envía texto vacío", async () => {
      movimientoService.registrarEntrada.mockResolvedValue({
        id_movimiento: 4,
      });

      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
          observacion: "   ",
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(movimientoService.registrarEntrada).toHaveBeenCalledWith(
        expect.objectContaining({
          observacion: "Reposición de inventario",
        })
      );
    });

    test("responde 401 si no se puede identificar al usuario", async () => {
      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
        },
        usuario: {
          id_usuario: "abc",
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "No se pudo identificar al usuario de la sesión",
      });

      expect(movimientoService.registrarEntrada).not.toHaveBeenCalled();
    });

    test("responde 401 si el ID del usuario es cero", async () => {
      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
        },
        usuario: {
          id_usuario: 0,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    test("responde 400 si el material o usuario no existe", async () => {
      movimientoService.registrarEntrada.mockRejectedValue({
        code: "23503",
      });

      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "El material o el usuario seleccionado no existe",
      });
    });

    test("responde 500 ante un error inesperado al registrar", async () => {
      const errorOriginal = console.error;
      console.error = jest.fn();

      movimientoService.registrarEntrada.mockRejectedValue(
        new Error("Error interno")
      );

      const req = crearRequest({
        body: {
          id_material: 1,
          cantidad: 5,
        },
      });

      const res = crearResponse();

      await registrarEntrada(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "No se pudo registrar la entrada de inventario",
      });

      console.error = errorOriginal;
    });
  });

  // ------------------------------------------
  // MOVIMIENTOS RECIENTES DEL USUARIO
  // ------------------------------------------

  describe("obtenerMovimientosPorUsuario", () => {
    test("consulta los movimientos del usuario autenticado", async () => {
      const movimientos = [
        { id_movimiento: 1 },
        { id_movimiento: 2 },
      ];

      movimientoService.obtenerMovimientosPorUsuario.mockResolvedValue(
        movimientos
      );

      const req = crearRequest();
      const res = crearResponse();

      await obtenerMovimientosPorUsuario(req, res);

      expect(
        movimientoService.obtenerMovimientosPorUsuario
      ).toHaveBeenCalledWith(1);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Movimientos recientes consultados correctamente",
        movimientos,
      });
    });

    test("responde 401 si el usuario no tiene un ID válido", async () => {
      const req = crearRequest({
        usuario: {
          id_usuario: "incorrecto",
        },
      });

      const res = crearResponse();

      await obtenerMovimientosPorUsuario(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "No se pudo identificar al usuario de la sesión",
      });

      expect(
        movimientoService.obtenerMovimientosPorUsuario
      ).not.toHaveBeenCalled();
    });

    test("responde 401 si el ID del usuario es negativo", async () => {
      const req = crearRequest({
        usuario: {
          id_usuario: -1,
        },
      });

      const res = crearResponse();

      await obtenerMovimientosPorUsuario(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    test("responde 500 si falla la consulta de movimientos recientes", async () => {
      const errorOriginal = console.error;
      console.error = jest.fn();

      movimientoService.obtenerMovimientosPorUsuario.mockRejectedValue(
        new Error("Error de consulta")
      );

      const req = crearRequest();
      const res = crearResponse();

      await obtenerMovimientosPorUsuario(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        mensaje: "No se pudieron consultar los movimientos recientes",
      });

      console.error = errorOriginal;
    });
  });
});

// ==========================================
// PRUEBAS DEL MODELO DE MOVIMIENTOS
// ==========================================

describe("Modelo de movimientos", () => {
  // ------------------------------------------
  // CONSULTAR MOVIMIENTOS
  // ------------------------------------------

  describe("obtenerMovimientos", () => {
    test("consulta todos los movimientos sin filtros", async () => {
      const filas = [{ id_movimiento: 1 }];

      pool.query.mockResolvedValue({
        rows: filas,
      });

      const resultado = await movimientoModel.obtenerMovimientos({
        mes: null,
        anio: null,
        tipo: null,
      });

      expect(resultado).toEqual(filas);

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("WHERE 1 = 1"),
        []
      );

      expect(pool.query.mock.calls[0][0]).toContain(
        "ORDER BY m.fecha_movimiento DESC, m.id_movimiento DESC"
      );
    });

    test("aplica filtro por mes", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await movimientoModel.obtenerMovimientos({
        mes: "11",
        anio: null,
        tipo: null,
      });

      expect(pool.query.mock.calls[0][0]).toContain(
        "EXTRACT(MONTH FROM m.fecha_movimiento) = $1"
      );

      expect(pool.query.mock.calls[0][1]).toEqual([11]);
    });

    test("aplica filtro por año", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await movimientoModel.obtenerMovimientos({
        mes: null,
        anio: "2026",
        tipo: null,
      });

      expect(pool.query.mock.calls[0][0]).toContain(
        "EXTRACT(YEAR FROM m.fecha_movimiento) = $1"
      );

      expect(pool.query.mock.calls[0][1]).toEqual([2026]);
    });

    test("aplica filtro por tipo", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await movimientoModel.obtenerMovimientos({
        mes: null,
        anio: null,
        tipo: "ENTRADA",
      });

      expect(pool.query.mock.calls[0][0]).toContain(
        "LOWER(tm.tipo_movimiento) = $1"
      );

      expect(pool.query.mock.calls[0][1]).toEqual(["entrada"]);
    });

    test("aplica correctamente los tres filtros en orden", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await movimientoModel.obtenerMovimientos({
        mes: "11",
        anio: "2026",
        tipo: "SALIDA",
      });

      const [consulta, valores] = pool.query.mock.calls[0];

      expect(consulta).toContain(
        "EXTRACT(MONTH FROM m.fecha_movimiento) = $1"
      );

      expect(consulta).toContain(
        "EXTRACT(YEAR FROM m.fecha_movimiento) = $2"
      );

      expect(consulta).toContain(
        "LOWER(tm.tipo_movimiento) = $3"
      );

      expect(valores).toEqual([11, 2026, "salida"]);
    });
  });

  // ------------------------------------------
  // RESUMEN DE MOVIMIENTOS
  // ------------------------------------------

  describe("obtenerResumenMovimientos", () => {
    test("obtiene el resumen general", async () => {
      const resumen = {
        total_movimientos: 10,
        total_entradas: 20,
        total_salidas: 5,
      };

      pool.query.mockResolvedValue({
        rows: [resumen],
      });

      const resultado =
        await movimientoModel.obtenerResumenMovimientos({
          mes: null,
          anio: null,
          tipo: null,
        });

      expect(resultado).toEqual(resumen);

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("COUNT(*)::INTEGER"),
        []
      );
    });

    test("aplica filtro por mes al resumen", async () => {
      pool.query.mockResolvedValue({
        rows: [{ total_movimientos: 0 }],
      });

      await movimientoModel.obtenerResumenMovimientos({
        mes: "5",
        anio: null,
        tipo: null,
      });

      expect(pool.query.mock.calls[0][0]).toContain(
        "EXTRACT(MONTH FROM m.fecha_movimiento) = $1"
      );

      expect(pool.query.mock.calls[0][1]).toEqual([5]);
    });

    test("aplica filtro por año al resumen", async () => {
      pool.query.mockResolvedValue({
        rows: [{}],
      });

      await movimientoModel.obtenerResumenMovimientos({
        mes: null,
        anio: "2026",
        tipo: null,
      });

      expect(pool.query.mock.calls[0][0]).toContain(
        "EXTRACT(YEAR FROM m.fecha_movimiento) = $1"
      );

      expect(pool.query.mock.calls[0][1]).toEqual([2026]);
    });

    test("aplica filtro por tipo al resumen", async () => {
      pool.query.mockResolvedValue({
        rows: [{}],
      });

      await movimientoModel.obtenerResumenMovimientos({
        mes: null,
        anio: null,
        tipo: "SALIDA",
      });

      expect(pool.query.mock.calls[0][0]).toContain(
        "LOWER(tm.tipo_movimiento) = $1"
      );

      expect(pool.query.mock.calls[0][1]).toEqual(["salida"]);
    });

    test("aplica los tres filtros al resumen", async () => {
      pool.query.mockResolvedValue({
        rows: [{}],
      });

      await movimientoModel.obtenerResumenMovimientos({
        mes: "6",
        anio: "2026",
        tipo: "ENTRADA",
      });

      expect(pool.query.mock.calls[0][1]).toEqual([
        6,
        2026,
        "entrada",
      ]);
    });
  });

  // ------------------------------------------
  // REGISTRAR ENTRADA
  // ------------------------------------------

  describe("registrarEntrada", () => {
    test("registra una entrada y devuelve el movimiento", async () => {
      const movimiento = {
        id_movimiento: 10,
        id_material: 2,
        cantidad: 5,
        observacion: "Reposición",
        id_usuario: 1,
      };

      pool.query.mockResolvedValue({
        rowCount: 1,
        rows: [movimiento],
      });

      const resultado = await movimientoModel.registrarEntrada({
        id_material: 2,
        cantidad: 5,
        observacion: "Reposición",
        id_usuario: 1,
      });

      expect(resultado).toEqual(movimiento);

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO movimiento"),
        [2, 5, "Reposición", 1]
      );
    });

    test("utiliza observación predeterminada si no se proporciona", async () => {
      pool.query.mockResolvedValue({
        rowCount: 1,
        rows: [{ id_movimiento: 11 }],
      });

      await movimientoModel.registrarEntrada({
        id_material: 2,
        cantidad: 5,
        id_usuario: 1,
      });

      expect(pool.query.mock.calls[0][1]).toEqual([
        2,
        5,
        "Reposición de inventario",
        1,
      ]);
    });

    test("lanza error si no existe el tipo de movimiento Entrada", async () => {
      pool.query.mockResolvedValue({
        rowCount: 0,
        rows: [],
      });

      await expect(
        movimientoModel.registrarEntrada({
          id_material: 2,
          cantidad: 5,
          observacion: "Reposición",
          id_usuario: 1,
        })
      ).rejects.toThrow(
        "No se encontró el tipo de movimiento Entrada"
      );
    });
  });

  // ------------------------------------------
  // MOVIMIENTOS POR USUARIO
  // ------------------------------------------

  describe("obtenerMovimientosPorUsuario", () => {
    test("consulta los movimientos del usuario", async () => {
      const movimientos = [
        { id_movimiento: 5 },
        { id_movimiento: 4 },
      ];

      pool.query.mockResolvedValue({
        rows: movimientos,
      });

      const resultado =
        await movimientoModel.obtenerMovimientosPorUsuario(7);

      expect(resultado).toEqual(movimientos);

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("WHERE m.id_usuario = $1"),
        [7]
      );
    });

    test("limita el resultado a los últimos 10 movimientos", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await movimientoModel.obtenerMovimientosPorUsuario(1);

      expect(pool.query.mock.calls[0][0]).toContain("LIMIT 10");
    });

    test("ordena los movimientos del más reciente al más antiguo", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await movimientoModel.obtenerMovimientosPorUsuario(1);

      expect(pool.query.mock.calls[0][0]).toContain(
        "m.fecha_movimiento DESC"
      );

      expect(pool.query.mock.calls[0][0]).toContain(
        "m.id_movimiento DESC"
      );
    });
  });
});
