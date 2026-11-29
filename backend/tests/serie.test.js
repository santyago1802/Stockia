
const pool = require("../db/pool");
const serieService = require("../services/serie.service");

jest.mock("../db/pool", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

jest.mock("../services/serie.service", () => ({
  obtenerSeriesPorMaterial: jest.fn(),
  actualizarSerie: jest.fn(),
}));

const {
  obtenerSeriesPorMaterial,
  actualizarSerie,
} = require("../controllers/serie.controller");

const serieModel = require("../models/serie.model");

// ==========================================
// UTILIDADES
// ==========================================

const crearResponse = () => {
  const res = {};

  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);

  return res;
};

const crearCliente = (respuestas = []) => {
  const query = jest.fn();

  respuestas.forEach((respuesta) => {
    if (respuesta instanceof Error) {
      query.mockRejectedValueOnce(respuesta);
    } else {
      query.mockResolvedValueOnce(respuesta);
    }
  });

  const cliente = {
    query,
    release: jest.fn(),
  };

  pool.connect.mockResolvedValue(cliente);

  return cliente;
};

const serieExistente = {
  id_serie: 1,
  id_material: 5,
  numero_serie: "SERIE-001",
  codigo_producto: "SERIE-001",
  tipo_codigo: "barras",
  estado: "disponible",
  es_temporal: true,
};

const materialConControl = {
  rows: [{ controla_serie: true }],
};

const resultadoVacio = {
  rows: [],
};

const datosActualizacion = {
  numero_serie: "SERIE-NUEVA",
  codigo_producto: "QR-NUEVO",
  tipo_codigo: "QR",
};

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ==========================================
// PRUEBAS DEL CONTROLADOR
// ==========================================

describe("Controlador de series", () => {
  // ==========================================
  // CONSULTAR SERIES POR MATERIAL
  // ==========================================

  describe("obtenerSeriesPorMaterial", () => {
    test("consulta correctamente las series de un material", async () => {
      const series = [
        { id_serie: 1, numero_serie: "SERIE-001" },
        { id_serie: 2, numero_serie: "SERIE-002" },
      ];

      serieService.obtenerSeriesPorMaterial.mockResolvedValue(series);

      const req = {
        params: { id_material: "5" },
      };

      const res = crearResponse();

      await obtenerSeriesPorMaterial(req, res);

      expect(
        serieService.obtenerSeriesPorMaterial
      ).toHaveBeenCalledWith(5);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Series consultadas correctamente",
        series,
      });
    });

    test.each(["abc", "0", "-1", "1.5"])(
      "rechaza el ID de material %s",
      async (id_material) => {
        const req = {
          params: { id_material },
        };

        const res = crearResponse();

        await obtenerSeriesPorMaterial(req, res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
          mensaje: "El ID del material no es válido",
        });

        expect(
          serieService.obtenerSeriesPorMaterial
        ).not.toHaveBeenCalled();
      }
    );

    test("responde 500 si el servicio falla sin proporcionar estado", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      serieService.obtenerSeriesPorMaterial.mockRejectedValue(
        new Error("Error interno")
      );

      const req = {
        params: { id_material: "5" },
      };

      const res = crearResponse();

      await obtenerSeriesPorMaterial(req, res);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Error interno",
      });
    });

    test("utiliza el estado HTTP proporcionado por el servicio", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      const error = new Error("Material no encontrado");
      error.status = 404;

      serieService.obtenerSeriesPorMaterial.mockRejectedValue(error);

      const req = {
        params: { id_material: "5" },
      };

      const res = crearResponse();

      await obtenerSeriesPorMaterial(req, res);

      expect(res.status).toHaveBeenCalledWith(404);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Material no encontrado",
      });
    });

    test("utiliza mensaje predeterminado si el error no tiene mensaje", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      serieService.obtenerSeriesPorMaterial.mockRejectedValue({
        status: 503,
      });

      const req = {
        params: { id_material: "5" },
      };

      const res = crearResponse();

      await obtenerSeriesPorMaterial(req, res);

      expect(res.status).toHaveBeenCalledWith(503);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "No se pudieron consultar las series",
      });
    });
  });

  // ==========================================
  // ACTUALIZAR IDENTIFICADOR
  // ==========================================

  describe("actualizarSerie", () => {
    test("actualiza correctamente un identificador", async () => {
      const serie = {
        id_serie: 1,
        numero_serie: "SERIE-NUEVA",
        codigo_producto: "QR-NUEVO",
        tipo_codigo: "QR",
      };

      serieService.actualizarSerie.mockResolvedValue(serie);

      const req = {
        params: { id_serie: "1" },
        body: datosActualizacion,
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(serieService.actualizarSerie).toHaveBeenCalledWith({
        id_serie: 1,
        numero_serie: "SERIE-NUEVA",
        codigo_producto: "QR-NUEVO",
        tipo_codigo: "QR",
      });

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Identificador actualizado correctamente",
        serie,
      });
    });

    test.each(["abc", "0", "-1", "1.5"])(
      "rechaza el ID de serie %s",
      async (id_serie) => {
        const req = {
          params: { id_serie },
          body: datosActualizacion,
        };

        const res = crearResponse();

        await actualizarSerie(req, res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
          mensaje: "El ID de la serie no es válido",
        });

        expect(serieService.actualizarSerie).not.toHaveBeenCalled();
      }
    );

    test.each([undefined, null, "", "   ", 123])(
      "rechaza un número de serie no válido: %s",
      async (numero_serie) => {
        const req = {
          params: { id_serie: "1" },
          body: {
            ...datosActualizacion,
            numero_serie,
          },
        };

        const res = crearResponse();

        await actualizarSerie(req, res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
          mensaje:
            "El número de serie es obligatorio y no puede superar 150 caracteres",
        });

        expect(serieService.actualizarSerie).not.toHaveBeenCalled();
      }
    );

    test("rechaza números de serie superiores a 150 caracteres", async () => {
      const req = {
        params: { id_serie: "1" },
        body: {
          ...datosActualizacion,
          numero_serie: "A".repeat(151),
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(serieService.actualizarSerie).not.toHaveBeenCalled();
    });

    test("utiliza el número de serie como código si no se envía código de producto", async () => {
      serieService.actualizarSerie.mockResolvedValue({ id_serie: 1 });

      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "  SERIE-002  ",
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(serieService.actualizarSerie).toHaveBeenCalledWith({
        id_serie: 1,
        numero_serie: "SERIE-002",
        codigo_producto: "SERIE-002",
        tipo_codigo: "barras",
      });
    });

    test("utiliza el número de serie si el código enviado está vacío", async () => {
      serieService.actualizarSerie.mockResolvedValue({ id_serie: 1 });

      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "SERIE-003",
          codigo_producto: "   ",
          tipo_codigo: "barras",
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(serieService.actualizarSerie).toHaveBeenCalledWith(
        expect.objectContaining({
          codigo_producto: "SERIE-003",
        })
      );
    });

    test("rechaza códigos de producto superiores a 150 caracteres", async () => {
      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "SERIE-004",
          codigo_producto: "A".repeat(151),
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "El código no puede superar 150 caracteres",
      });

      expect(serieService.actualizarSerie).not.toHaveBeenCalled();
    });

    test("normaliza el tipo QR a mayúsculas", async () => {
      serieService.actualizarSerie.mockResolvedValue({ id_serie: 1 });

      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "SERIE-005",
          codigo_producto: "QR-005",
          tipo_codigo: " qr ",
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(serieService.actualizarSerie).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_codigo: "QR",
        })
      );
    });

    test("normaliza el tipo barras a minúsculas", async () => {
      serieService.actualizarSerie.mockResolvedValue({ id_serie: 1 });

      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "SERIE-006",
          codigo_producto: "BAR-006",
          tipo_codigo: " BARRAS ",
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(serieService.actualizarSerie).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_codigo: "barras",
        })
      );
    });

    test("utiliza barras como tipo predeterminado", async () => {
      serieService.actualizarSerie.mockResolvedValue({ id_serie: 1 });

      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "SERIE-007",
          codigo_producto: "BAR-007",
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(serieService.actualizarSerie).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_codigo: "barras",
        })
      );
    });

    test("rechaza tipos de código diferentes de QR y barras", async () => {
      const req = {
        params: { id_serie: "1" },
        body: {
          numero_serie: "SERIE-008",
          codigo_producto: "COD-008",
          tipo_codigo: "PDF",
        },
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "El tipo de código debe ser QR o barras",
      });

      expect(serieService.actualizarSerie).not.toHaveBeenCalled();
    });

    test("responde 400 si el número de serie está duplicado", async () => {
      const error = new Error("Duplicado");
      error.code = "23505";

      serieService.actualizarSerie.mockRejectedValue(error);

      jest.spyOn(console, "error").mockImplementation(() => {});

      const req = {
        params: { id_serie: "1" },
        body: datosActualizacion,
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(400);

      expect(res.json).toHaveBeenCalledWith({
        mensaje:
          "Ya existe otra herramienta de este material con ese número de serie",
      });
    });

    test("utiliza el estado proporcionado por el servicio ante otros errores", async () => {
      const error = new Error("Herramienta no encontrada");
      error.status = 404;

      serieService.actualizarSerie.mockRejectedValue(error);

      jest.spyOn(console, "error").mockImplementation(() => {});

      const req = {
        params: { id_serie: "1" },
        body: datosActualizacion,
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(404);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Herramienta no encontrada",
      });
    });

    test("responde 500 si ocurre un error sin estado", async () => {
      serieService.actualizarSerie.mockRejectedValue(
        new Error("Error interno")
      );

      jest.spyOn(console, "error").mockImplementation(() => {});

      const req = {
        params: { id_serie: "1" },
        body: datosActualizacion,
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(500);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "Error interno",
      });
    });

    test("utiliza mensaje predeterminado cuando el error no tiene mensaje", async () => {
      serieService.actualizarSerie.mockRejectedValue({
        status: 503,
      });

      jest.spyOn(console, "error").mockImplementation(() => {});

      const req = {
        params: { id_serie: "1" },
        body: datosActualizacion,
      };

      const res = crearResponse();

      await actualizarSerie(req, res);

      expect(res.status).toHaveBeenCalledWith(503);

      expect(res.json).toHaveBeenCalledWith({
        mensaje: "No se pudo actualizar el identificador",
      });
    });
  });
});

// ==========================================
// PRUEBAS DEL MODELO DE SERIES
// ==========================================

describe("Modelo de series", () => {
  // ==========================================
  // CONSULTAR SERIES POR MATERIAL
  // ==========================================

  describe("obtenerSeriesPorMaterial", () => {
    test("consulta las series asociadas a un material", async () => {
      const series = [
        { id_serie: 1, numero_serie: "SERIE-001" },
        { id_serie: 2, numero_serie: "SERIE-002" },
      ];

      pool.query.mockResolvedValue({
        rows: series,
      });

      const resultado =
        await serieModel.obtenerSeriesPorMaterial(5);

      expect(resultado).toEqual(series);

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining("WHERE s.id_material = $1"),
        [5]
      );
    });

    test("ordena las series temporales primero y después por ID", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      await serieModel.obtenerSeriesPorMaterial(5);

      const consulta = pool.query.mock.calls[0][0];

      expect(consulta).toContain("s.es_temporal DESC");
      expect(consulta).toContain("s.id_serie ASC");
    });

    test("devuelve una lista vacía cuando el material no tiene series", async () => {
      pool.query.mockResolvedValue({
        rows: [],
      });

      const resultado =
        await serieModel.obtenerSeriesPorMaterial(99);

      expect(resultado).toEqual([]);
    });
  });

  // ==========================================
  // ACTUALIZAR IDENTIFICADOR
  // ==========================================

  describe("actualizarSerie", () => {
    test("actualiza una serie y confirma la transacción", async () => {
      const serieActualizada = {
        id_serie: 1,
        id_material: 5,
        numero_serie: "SERIE-NUEVA",
        codigo_producto: "QR-NUEVO",
        tipo_codigo: "QR",
        estado: "disponible",
        es_temporal: false,
      };

      const cliente = crearCliente([
        {}, // BEGIN
        { rows: [serieExistente] }, // SELECT serie
        materialConControl, // SELECT material
        resultadoVacio, // SELECT duplicado
        { rows: [serieActualizada] }, // UPDATE
        {}, // COMMIT
      ]);

      const resultado = await serieModel.actualizarSerie({
        id_serie: 1,
        ...datosActualizacion,
      });

      expect(resultado).toEqual(serieActualizada);

      expect(cliente.query).toHaveBeenNthCalledWith(1, "BEGIN");
      expect(cliente.query).toHaveBeenNthCalledWith(6, "COMMIT");

      expect(cliente.query).toHaveBeenCalledTimes(6);
      expect(cliente.release).toHaveBeenCalled();
    });

    test("consulta y bloquea la serie mediante FOR UPDATE", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        resultadoVacio,
        { rows: [{ id_serie: 1 }] },
        {},
      ]);

      await serieModel.actualizarSerie({
        id_serie: 1,
        ...datosActualizacion,
      });

      expect(cliente.query.mock.calls[1][0]).toContain("FOR UPDATE");
      expect(cliente.query.mock.calls[1][1]).toEqual([1]);
    });

    test("responde 404 si la serie no existe", async () => {
      const cliente = crearCliente([
        {},
        { rows: [] },
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 999,
          ...datosActualizacion,
        })
      ).rejects.toMatchObject({
        status: 404,
        message: "No se encontró la herramienta seleccionada",
      });

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("no permite modificar una serie que está prestada", async () => {
      const seriePrestada = {
        ...serieExistente,
        estado: "prestado",
      };

      const cliente = crearCliente([
        {},
        { rows: [seriePrestada] },
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toMatchObject({
        status: 400,
        message:
          "No puedes modificar el identificador de una herramienta que está prestada",
      });

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("rechaza la actualización si el material no existe", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        { rows: [] },
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toMatchObject({
        status: 400,
        message:
          "El material no tiene activado el control por número de serie",
      });

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("rechaza la actualización si el material no controla series", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        { rows: [{ controla_serie: false }] },
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toMatchObject({
        status: 400,
        message:
          "El material no tiene activado el control por número de serie",
      });

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("rechaza números de serie duplicados", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        { rows: [{ id_serie: 2 }] },
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toMatchObject({
        status: 400,
        message:
          "Ya existe otra herramienta de este material con ese número de serie",
      });

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("comprueba los duplicados sin distinguir mayúsculas y minúsculas", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        resultadoVacio,
        { rows: [{ id_serie: 1 }] },
        {},
      ]);

      await serieModel.actualizarSerie({
        id_serie: 1,
        numero_serie: "serie-nueva",
        codigo_producto: "QR-NUEVO",
        tipo_codigo: "QR",
      });

      const consultaDuplicados = cliente.query.mock.calls[3];

      expect(consultaDuplicados[0]).toContain(
        "UPPER(numero_serie) = UPPER($2)"
      );

      expect(consultaDuplicados[1]).toEqual([
        5,
        "serie-nueva",
        1,
      ]);
    });

    test("excluye la propia serie al comprobar duplicados", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        resultadoVacio,
        { rows: [{ id_serie: 1 }] },
        {},
      ]);

      await serieModel.actualizarSerie({
        id_serie: 1,
        ...datosActualizacion,
      });

      const consultaDuplicados = cliente.query.mock.calls[3];

      expect(consultaDuplicados[0]).toContain(
        "id_serie <> $3"
      );
    });

    test("actualiza los datos y desactiva el indicador temporal", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        resultadoVacio,
        { rows: [{ id_serie: 1, es_temporal: false }] },
        {},
      ]);

      await serieModel.actualizarSerie({
        id_serie: 1,
        ...datosActualizacion,
      });

      const consultaActualizacion = cliente.query.mock.calls[4];

      expect(consultaActualizacion[0]).toContain(
        "es_temporal = FALSE"
      );

      expect(consultaActualizacion[1]).toEqual([
        "SERIE-NUEVA",
        "QR-NUEVO",
        "QR",
        1,
      ]);
    });

    test("hace ROLLBACK si falla la consulta inicial", async () => {
      const cliente = crearCliente([
        {},
        new Error("Error al consultar la serie"),
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toThrow("Error al consultar la serie");

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("hace ROLLBACK si falla la consulta del material", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        new Error("Error al consultar el material"),
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toThrow("Error al consultar el material");

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("hace ROLLBACK si falla la comprobación de duplicados", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        new Error("Error al comprobar duplicados"),
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toThrow("Error al comprobar duplicados");

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("hace ROLLBACK si falla la actualización", async () => {
      const cliente = crearCliente([
        {},
        { rows: [serieExistente] },
        materialConControl,
        resultadoVacio,
        new Error("Error al actualizar"),
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 1,
          ...datosActualizacion,
        })
      ).rejects.toThrow("Error al actualizar");

      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("libera la conexión incluso si falla la transacción", async () => {
      const cliente = crearCliente([
        {},
        { rows: [] },
        {},
      ]);

      await expect(
        serieModel.actualizarSerie({
          id_serie: 999,
          ...datosActualizacion,
        })
      ).rejects.toThrow();

      expect(cliente.release).toHaveBeenCalledTimes(1);
    });
  });
});
