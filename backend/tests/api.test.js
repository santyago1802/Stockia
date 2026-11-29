process.env.JWT_SECRET = "secreto_de_prueba";

// Reemplaza ../db/pool por un doble falso
jest.mock("../db/pool", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

// Reemplaza bcrypt: cada test decide si la contraseña es correcta
jest.mock("bcrypt", () => ({
  compare: jest.fn(),
  hash:jest.fn()
}));

const request = require("supertest");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("../db/pool");
const app = require("../app");

// Token válido para las rutas protegidas
const token = jwt.sign(
  { id_usuario: 1, rol: "Coordinador" },
  "secreto_de_prueba"
);
const auth = `Bearer ${token}`;

// Cliente falso de la conexión dedicada: responde en el orden indicado
function clienteConRespuestas(respuestas) {
  const query = jest.fn();
  respuestas.forEach((r) => query.mockResolvedValueOnce(r));

  const cliente = { query, release: jest.fn() };
  pool.connect.mockResolvedValue(cliente);

  return cliente;
}

beforeEach(() => {
  jest.resetAllMocks();

  bcrypt.hash.mockResolvedValue("hash_generado_de_prueba");
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("GET /api/health", () => {
  test("responde 200 cuando PostgreSQL está disponible", async () => {
    pool.query.mockResolvedValue({ rows: [{ "?column?": 1 }] });

    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body.mensaje).toBe("Backend y PostgreSQL conectados");
  });

  test("responde 500 cuando PostgreSQL falla", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    pool.query.mockRejectedValue(new Error("conexión rechazada"));

    const res = await request(app).get("/api/health");

    expect(res.status).toBe(500);
    expect(res.body.mensaje).toBe("Error al conectar PostgreSQL");
  });
});

describe("POST /api/login", () => {
  test("responde 400 si falta la contraseña", async () => {
    const res = await request(app)
      .post("/api/login")
      .send({ documento: "123456" });

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("responde 401 si el documento no existe", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .post("/api/login")
      .send({ documento: "999", contrasena: "cualquiera" });

    expect(res.status).toBe(401);
    expect(res.body.mensaje).toMatch(/incorrectos/);
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  test("responde 401 si la contraseña es incorrecta", async () => {
    pool.query.mockResolvedValue({
      rows: [
        {
          id_usuario: 1,
          contrasena_hash: "hash_falso",
          rol: "Coordinador",
        },
      ],
    });

    bcrypt.compare.mockResolvedValue(false);

    const res = await request(app)
      .post("/api/login")
      .send({ documento: "123", contrasena: "mala" });

    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test("responde 200 con un token válido si las credenciales son correctas", async () => {
    pool.query.mockResolvedValue({
      rows: [
        {
          id_usuario: 7,
          nombre_usuario: "Ana",
          apellido_usuario: "Pérez",
          contrasena_hash: "hash_falso",
          rol: "Coordinador",
        },
      ],
    });

    bcrypt.compare.mockResolvedValue(true);

    const res = await request(app)
      .post("/api/login")
      .send({ documento: "123", contrasena: "buena" });

    expect(res.status).toBe(200);

    const datos = jwt.verify(res.body.token, "secreto_de_prueba");

    expect(datos.id_usuario).toBe(7);
    expect(datos.rol).toBe("Coordinador");
    expect(res.body.usuario.contrasena_hash).toBeUndefined();
  });
});

describe("POST /api/prestamos", () => {
  test("rechaza una cantidad negativa", async () => {
    const clienteFalso = {
      query: jest.fn().mockResolvedValue({ rows: [{ id_prestamo: 1 }] }),
      release: jest.fn(),
    };

    pool.connect.mockResolvedValue(clienteFalso);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({
        id_usuario: 1,
        id_material: 1,
        cantidad: -5,
      });

    expect(res.status).toBe(400);
  });
});

describe("Rutas de consulta (GET)", () => {
  const rutas = [
    "/api/usuarios",
    "/api/materiales",
    "/api/prestamos",
  ];

  test.each(rutas)(
    "GET %s responde 200 con la lista de la base",
    async (ruta) => {
      const filas = [{ id: 1 }, { id: 2 }];
      pool.query.mockResolvedValue({ rows: filas });

      const res = await request(app)
        .get(ruta)
        .set("Authorization", auth);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(filas);
    }
  );

  test.each(rutas)(
    "GET %s responde 500 si la base falla",
    async (ruta) => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      pool.query.mockRejectedValue(new Error("fallo de conexión"));

      const res = await request(app)
        .get(ruta)
        .set("Authorization", auth);

      expect(res.status).toBe(500);

      if (ruta === "/api/materiales") {
        expect(res.body.mensaje).toMatch(/No se pudieron obtener/);
      } else {
        expect(res.body.mensaje).toMatch(/No se pudieron consultar/);
      }
    }
  );
});
describe("POST /api/prestamos (registro)", () => {
  const datosValidos = {
    id_usuario: 1,
    id_material: 1,
    cantidad: 5,
    id_detalle_proveedor: 1,
  };

  test("responde 400 si falta el material", async () => {
    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({
        id_usuario: 1,
        cantidad: 5,
      });

    expect(res.status).toBe(400);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  // NUEVA PRUEBA
  test("responde 400 si el lote seleccionado no es válido", async () => {
    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosValidos, id_lote: "lote-invalido" });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("El lote seleccionado no es válido");
    expect(pool.connect).not.toHaveBeenCalled();
  });

  // NUEVA PRUEBA
  test("responde 400 si el número de serie seleccionado no es válido", async () => {
    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosValidos, id_serie: 0 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("El número de serie seleccionado no es válido");
    expect(pool.connect).not.toHaveBeenCalled();
  });

  // NUEVA PRUEBA
  test("responde 400 si el proveedor seleccionado no es válido", async () => {
    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosValidos, id_detalle_proveedor: -1 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("El proveedor seleccionado no es válido");
    expect(pool.connect).not.toHaveBeenCalled();
  });

  // NUEVA PRUEBA
  test("responde 400 si se seleccionan lote y serie al mismo tiempo", async () => {
    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosValidos, id_lote: 1, id_serie: 1 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/lote y un número de serie/);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test("responde 201 y confirma la transacción con COMMIT", async () => {
    const consulta = jest.fn();

    // 1. BEGIN
    consulta.mockResolvedValueOnce({});

    // 2. Consulta del material
    consulta.mockResolvedValueOnce({
      rows: [
        {
          controla_vencimiento: false,
          controla_serie: false,
        },
      ],
    });

    // 3. Consulta del proveedor asociado y su stock
    consulta.mockResolvedValueOnce({
      rows: [
        {
          id_detalle_proveedor: 1,
          id_material: 1,
          cantidad: 10,
        },
      ],
    });

    // 4. Inserción del préstamo
    consulta.mockResolvedValueOnce({
      rows: [{ id_prestamo: 10 }],
    });

    // 5. Inserción del detalle del préstamo
    consulta.mockResolvedValueOnce({});

    // 6. Registro del movimiento
    consulta.mockResolvedValueOnce({});

    // 7. COMMIT
    consulta.mockResolvedValueOnce({});

    const clienteFalso = {
      query: consulta,
      release: jest.fn(),
    };

    pool.connect.mockResolvedValue(clienteFalso);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosValidos);

    expect(res.status).toBe(201);
    expect(res.body.id_prestamo).toBe(10);

    expect(consulta).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(consulta).toHaveBeenNthCalledWith(7, "COMMIT");
    expect(consulta).toHaveBeenCalledTimes(7);

    expect(clienteFalso.release).toHaveBeenCalled();
  });

  test("hace ROLLBACK y libera la conexión si falla una consulta", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});

    const consulta = jest.fn();

    consulta.mockResolvedValueOnce({}); // BEGIN
    consulta.mockRejectedValueOnce(new Error("fallo en consulta"));
    consulta.mockResolvedValueOnce({}); // ROLLBACK

    const clienteFalso = {
      query: consulta,
      release: jest.fn(),
    };

    pool.connect.mockResolvedValue(clienteFalso);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosValidos);

    expect(res.status).toBe(500);
    expect(consulta).toHaveBeenCalledWith("ROLLBACK");
    expect(consulta).not.toHaveBeenCalledWith("COMMIT");
    expect(clienteFalso.release).toHaveBeenCalled();
  });

  test("no expone detalles internos de la base en el error 500", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});

    const consulta = jest.fn();

    consulta.mockResolvedValueOnce({}); // BEGIN

    consulta.mockRejectedValueOnce(
      new Error("password authentication failed for user postgres")
    );

    consulta.mockResolvedValueOnce({}); // ROLLBACK

    const clienteFalso = {
      query: consulta,
      release: jest.fn(),
    };

    pool.connect.mockResolvedValue(clienteFalso);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosValidos);

    expect(res.status).toBe(500);
    expect(res.body.mensaje).not.toMatch(/password authentication/);
    expect(res.body.mensaje).not.toMatch(/postgres/);
  });
});
describe("PUT /api/prestamos/:id/devolver", () => {
  // NUEVA PRUEBA
  test("responde 400 si el ID del préstamo no es válido", async () => {
    const res = await request(app)
      .put("/api/prestamos/abc/devolver")
      .set("Authorization", auth);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("El ID del préstamo no es válido");
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test("responde 404 si el préstamo no existe", async () => {
    const cliente = clienteConRespuestas([
      {}, // BEGIN
      { rows: [] }, // SELECT: no hay préstamo
      {}, // ROLLBACK
    ]);

    const res = await request(app)
      .put("/api/prestamos/999/devolver")
      .set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("responde 400 si el préstamo ya fue devuelto", async () => {
    const cliente = clienteConRespuestas([
      {}, // BEGIN
      {
        rows: [
          {
            estado: "devuelto",
            id_usuario: 1,
          },
        ],
      },
      {}, // ROLLBACK
    ]);

    const res = await request(app)
      .put("/api/prestamos/5/devolver")
      .set("Authorization", auth);

    expect(res.status).toBe(400);
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("responde 200 y confirma con COMMIT cuando todo sale bien", async () => {
    const cliente = clienteConRespuestas([
      {}, // BEGIN
      {
        rows: [
          {
            estado: "pendiente",
            id_usuario: 1,
          },
        ],
      },
      {
        rows: [
          {
            id_material: 3,
            cantidad: 5,
          },
        ],
      }, // Detalle del préstamo
      {}, // INSERT movimiento
      {}, // UPDATE estado
      {}, // COMMIT
    ]);

    const res = await request(app)
      .put("/api/prestamos/5/devolver")
      .set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(cliente.query).toHaveBeenCalledWith("COMMIT");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("usa una conexión dedicada (pool.connect) para la transacción", async () => {
    clienteConRespuestas([
      {}, // BEGIN
      {
        rows: [
          {
            estado: "pendiente",
            id_usuario: 1,
          },
        ],
      },
      {
        rows: [
          {
            id_material: 3,
            cantidad: 5,
          },
        ],
      },
      {}, // INSERT movimiento
      {}, // UPDATE estado
      {}, // COMMIT
    ]);

    await request(app)
      .put("/api/prestamos/5/devolver")
      .set("Authorization", auth);

    // BEGIN y COMMIT deben ir por la misma conexión
    expect(pool.connect).toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalledWith("BEGIN");
    expect(pool.query).not.toHaveBeenCalledWith("COMMIT");
  });
});

describe("Seguridad: rutas protegidas", () => {
  const rutasProtegidas = [
    "/api/usuarios",
    "/api/materiales",
    "/api/prestamos",
  ];

  test.each(rutasProtegidas)(
    "GET %s rechaza peticiones sin token",
    async (ruta) => {
      pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

      const res = await request(app).get(ruta);

      expect(res.status).toBe(401);
    }
  );

  test("rechaza un token inválido", async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    const res = await request(app)
      .get("/api/usuarios")
      .set("Authorization", "Bearer token_falso");

    expect(res.status).toBe(401);
  });
});
describe("Administración de usuarios", () => {
  const datosUsuario = {
    nombre_usuario: "  Carlos  ",
    apellido_usuario: "  Pérez  ",
    documento_usuario: "  123456789  ",
    correo_usuario: "  CARLOS@CORREO.COM  ",
    contrasena: "ClaveSegura123",
    rol: "Instructor",
  };

  test("GET /api/usuarios consulta todos los usuarios", async () => {
    const usuarios = [
      {
        id_usuario: 1,
        nombre_usuario: "Ana",
        apellido_usuario: "Pérez",
        documento_usuario: "123",
        correo_usuario: "ana@correo.com",
        rol: "Coordinador",
      },
    ];

    pool.query.mockResolvedValue({ rows: usuarios });

    const res = await request(app)
      .get("/api/usuarios")
      .set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(usuarios);
  });

  test("GET /api/usuarios responde 500 si falla la consulta", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    pool.query.mockRejectedValue(new Error("Error de PostgreSQL"));

    const res = await request(app)
      .get("/api/usuarios")
      .set("Authorization", auth);

    expect(res.status).toBe(500);
    expect(res.body.mensaje).toBe("No se pudieron consultar los usuarios");
  });

  test("POST /api/usuarios responde 400 si faltan campos obligatorios", async () => {
    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", auth)
      .send({
        nombre_usuario: "Carlos",
        apellido_usuario: "Pérez",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("Todos los campos son obligatorios");
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("POST /api/usuarios rechaza un rol diferente de Coordinador o Instructor", async () => {
    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", auth)
      .send({
        ...datosUsuario,
        rol: "Administrador",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("El rol seleccionado no es válido");
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("POST /api/usuarios rechaza contraseñas de menos de 8 caracteres", async () => {
    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", auth)
      .send({
        ...datosUsuario,
        contrasena: "1234567",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "La contraseña debe tener mínimo 8 caracteres"
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("POST /api/usuarios crea un usuario correctamente", async () => {
    const usuarioCreado = {
      id_usuario: 10,
      nombre_usuario: "Carlos",
      apellido_usuario: "Pérez",
      documento_usuario: "123456789",
      correo_usuario: "carlos@correo.com",
      rol: "Instructor",
    };

    pool.query.mockResolvedValue({ rows: [usuarioCreado] });

    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", auth)
      .send(datosUsuario);

    expect(res.status).toBe(201);
    expect(res.body.mensaje).toBe("Usuario creado correctamente");
    expect(res.body.usuario).toEqual(usuarioCreado);

    const parametros = pool.query.mock.calls[0][1];

    expect(parametros[0]).toBe("Carlos");
    expect(parametros[1]).toBe("Pérez");
    expect(parametros[2]).toBe("123456789");
    expect(parametros[3]).toBe("carlos@correo.com");
    expect(parametros[4]).not.toBe(datosUsuario.contrasena);
    expect(parametros[5]).toBe("Instructor");
  });

  test("POST /api/usuarios responde 409 si el documento o correo ya existe", async () => {
    const error = new Error("Violación de restricción única");
    error.code = "23505";

    pool.query.mockRejectedValue(error);

    jest.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", auth)
      .send(datosUsuario);

    expect(res.status).toBe(409);
    expect(res.body.mensaje).toBe(
      "El documento o correo electrónico ya está registrado"
    );
  });

  test("POST /api/usuarios responde 500 ante un error inesperado", async () => {
    pool.query.mockRejectedValue(new Error("Error interno"));

    jest.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", auth)
      .send(datosUsuario);

    expect(res.status).toBe(500);
    expect(res.body.mensaje).toBe("No se pudo crear el usuario");
  });
});
describe("Perfil del usuario", () => {
  const usuario = {
    id_usuario: 1,
    nombre_usuario: "Laura",
    apellido_usuario: "García",
    documento_usuario: "123456",
    correo_usuario: "laura@correo.com",
    rol: "Coordinador",
  };

  test("GET /api/usuarios/perfil consulta el perfil autenticado", async () => {
    pool.query.mockResolvedValue({ rows: [usuario] });

    const res = await request(app)
      .get("/api/usuarios/perfil")
      .set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body.mensaje).toBe("Perfil consultado correctamente");
    expect(res.body.usuario).toEqual(usuario);
    expect(pool.query.mock.calls[0][1]).toEqual([1]);
  });

  test("GET /api/usuarios/perfil responde 404 si el perfil no existe", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .get("/api/usuarios/perfil")
      .set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe("No se encontró el perfil del usuario");
  });

  test("GET /api/usuarios/perfil responde 500 si falla PostgreSQL", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    pool.query.mockRejectedValue(new Error("Error de conexión"));

    const res = await request(app)
      .get("/api/usuarios/perfil")
      .set("Authorization", auth);

    expect(res.status).toBe(500);
  });

  test("PUT /api/usuarios/perfil actualiza los datos personales", async () => {
    const actualizado = {
      ...usuario,
      nombre_usuario: "Laura Sofía",
      apellido_usuario: "Herrera",
      correo_usuario: "laura.sofia@correo.com",
    };

    pool.query.mockResolvedValue({ rows: [actualizado] });

    const res = await request(app)
      .put("/api/usuarios/perfil")
      .set("Authorization", auth)
      .send({
        nombre_usuario: " Laura Sofía ",
        apellido_usuario: " Herrera ",
        correo_usuario: " LAURA.SOFIA@CORREO.COM ",
      });

    expect(res.status).toBe(200);
    expect(res.body.mensaje).toBe("Perfil actualizado correctamente");
    expect(res.body.usuario).toEqual(actualizado);

    expect(pool.query.mock.calls[0][1]).toEqual([
      "Laura Sofía",
      "Herrera",
      "laura.sofia@correo.com",
      1,
    ]);
  });

  test("PUT /api/usuarios/perfil responde 400 si faltan datos personales", async () => {
    const res = await request(app)
      .put("/api/usuarios/perfil")
      .set("Authorization", auth)
      .send({
        nombre_usuario: "",
        apellido_usuario: "Herrera",
        correo_usuario: "laura@correo.com",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Nombre, apellido y correo son obligatorios"
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("PUT /api/usuarios/perfil rechaza un correo inválido", async () => {
    const res = await request(app)
      .put("/api/usuarios/perfil")
      .set("Authorization", auth)
      .send({
        nombre_usuario: "Laura",
        apellido_usuario: "Herrera",
        correo_usuario: "correo-invalido",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("El correo electrónico no es válido");
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("PUT /api/usuarios/perfil responde 404 si no encuentra el usuario", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .put("/api/usuarios/perfil")
      .set("Authorization", auth)
      .send({
        nombre_usuario: "Laura",
        apellido_usuario: "Herrera",
        correo_usuario: "laura@correo.com",
      });

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe("No se encontró el perfil del usuario");
  });

  test("PUT /api/usuarios/perfil responde 409 si el correo está duplicado", async () => {
    const error = new Error("Correo duplicado");
    error.code = "23505";

    pool.query.mockRejectedValue(error);

    jest.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app)
      .put("/api/usuarios/perfil")
      .set("Authorization", auth)
      .send({
        nombre_usuario: "Laura",
        apellido_usuario: "Herrera",
        correo_usuario: "laura@correo.com",
      });

    expect(res.status).toBe(409);
    expect(res.body.mensaje).toBe(
      "El correo electrónico ya está registrado"
    );
  });
});
describe("Cambio de contraseña", () => {
  test("PUT /api/usuarios/perfil/contrasena rechaza datos incompletos", async () => {
    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .set("Authorization", auth)
      .send({
        contrasenaActual: "",
        nuevaContrasena: "NuevaClave123",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "La contraseña actual y la nueva contraseña son obligatorias"
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("rechaza una nueva contraseña de menos de 8 caracteres", async () => {
    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .set("Authorization", auth)
      .send({
        contrasenaActual: "ClaveActual123",
        nuevaContrasena: "1234567",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "La nueva contraseña debe tener al menos 8 caracteres"
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("responde 404 si el usuario no existe", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .set("Authorization", auth)
      .send({
        contrasenaActual: "ClaveActual123",
        nuevaContrasena: "NuevaClave123",
      });

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe("No se encontró el usuario");
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  test("rechaza el cambio si la contraseña actual es incorrecta", async () => {
    pool.query.mockResolvedValue({
      rows: [{ contrasena_hash: "hash_actual" }],
    });

    bcrypt.compare.mockResolvedValue(false);

    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .set("Authorization", auth)
      .send({
        contrasenaActual: "ClaveIncorrecta123",
        nuevaContrasena: "NuevaClave123",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe("La contraseña actual es incorrecta");
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test("actualiza la contraseña cuando la actual es correcta", async () => {
    pool.query
      .mockResolvedValueOnce({
        rows: [{ contrasena_hash: "hash_actual" }],
      })
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 1 }],
      });

    bcrypt.compare.mockResolvedValue(true);

    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .set("Authorization", auth)
      .send({
        contrasenaActual: "ClaveActual123",
        nuevaContrasena: "NuevaClave123",
      });

    expect(res.status).toBe(200);
    expect(res.body.mensaje).toBe("Contraseña actualizada correctamente");
    expect(bcrypt.compare).toHaveBeenCalledWith(
      "ClaveActual123",
      "hash_actual"
    );
    expect(pool.query).toHaveBeenCalledTimes(2);

    const parametrosActualizacion = pool.query.mock.calls[1][1];

    expect(parametrosActualizacion[0]).not.toBe("NuevaClave123");
    expect(parametrosActualizacion[1]).toBe(1);
  });

  test("responde 500 si no se logra actualizar la contraseña", async () => {
    pool.query
      .mockResolvedValueOnce({
        rows: [{ contrasena_hash: "hash_actual" }],
      })
      .mockResolvedValueOnce({
        rows: [],
      });

    bcrypt.compare.mockResolvedValue(true);

    jest.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .set("Authorization", auth)
      .send({
        contrasenaActual: "ClaveActual123",
        nuevaContrasena: "NuevaClave123",
      });

    expect(res.status).toBe(500);
  });
});
describe("Seguridad de las rutas de usuarios", () => {
  const tokenInstructor = jwt.sign(
    { id_usuario: 2, rol: "Instructor" },
    "secreto_de_prueba"
  );

  test("GET /api/usuarios rechaza el acceso de un Instructor", async () => {
    const res = await request(app)
      .get("/api/usuarios")
      .set("Authorization", `Bearer ${tokenInstructor}`);

    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("POST /api/usuarios rechaza el acceso de un Instructor", async () => {
    const res = await request(app)
      .post("/api/usuarios")
      .set("Authorization", `Bearer ${tokenInstructor}`)
      .send({
        nombre_usuario: "Carlos",
        apellido_usuario: "Pérez",
        documento_usuario: "123",
        correo_usuario: "carlos@correo.com",
        contrasena: "ClaveSegura123",
        rol: "Instructor",
      });

    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("GET /api/usuarios/perfil rechaza peticiones sin token", async () => {
    const res = await request(app).get("/api/usuarios/perfil");

    expect(res.status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("PUT /api/usuarios/perfil rechaza peticiones sin token", async () => {
    const res = await request(app)
      .put("/api/usuarios/perfil")
      .send({
        nombre_usuario: "Laura",
        apellido_usuario: "Herrera",
        correo_usuario: "laura@correo.com",
      });

    expect(res.status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("PUT /api/usuarios/perfil/contrasena rechaza peticiones sin token", async () => {
    const res = await request(app)
      .put("/api/usuarios/perfil/contrasena")
      .send({
        contrasenaActual: "ClaveActual123",
        nuevaContrasena: "NuevaClave123",
      });

    expect(res.status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });
});


describe("Gestión de materiales", () => {
  const datosMaterial = {
    nombre_material: "Taladro",
    descripcion_material: "Taladro eléctrico",
    id_categoria: 1,
    id_proveedor: 2,
    stock_minimo: 5,
    cantidad: 20,
  };

  const materialCreado = [
    { id_material: 10 },
  ];

  // ==========================================
  // CONSULTAR MATERIALES
  // ==========================================

  describe("GET /api/materiales", () => {
    test("consulta correctamente los materiales", async () => {
      const materiales = [
        {
          id_material: 1,
          nombre_material: "Taladro",
          stock_actual: 10,
          stock_minimo: 2,
        },
      ];

      pool.query.mockResolvedValue({ rows: materiales });

      const res = await request(app)
        .get("/api/materiales")
        .set("Authorization", auth);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(materiales);
      expect(pool.query).toHaveBeenCalled();
    });

    test("responde 500 si falla la consulta de materiales", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      pool.query.mockRejectedValue(
        new Error("Error interno de PostgreSQL")
      );

      const res = await request(app)
        .get("/api/materiales")
        .set("Authorization", auth);

      expect(res.status).toBe(500);
      expect(res.body.mensaje).toBe(
        "No se pudieron obtener los materiales"
      );
    });
  });

  // ==========================================
  // CREAR MATERIAL
  // ==========================================

  describe("POST /api/materiales", () => {
    test("responde 400 si faltan campos obligatorios", async () => {
      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(
        "Todos los campos obligatorios deben estar completos"
      );
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test("responde 400 si controla_vencimiento no es booleano", async () => {
      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send({
          ...datosMaterial,
          controla_vencimiento: "si",
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(
        "El campo controla_vencimiento debe ser verdadero o falso"
      );
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test("responde 400 si controla_serie no es booleano", async () => {
      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send({
          ...datosMaterial,
          controla_serie: 1,
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(
        "El campo controla_serie debe ser verdadero o falso"
      );
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test("rechaza controles de vencimiento y serie simultáneos", async () => {
      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send({
          ...datosMaterial,
          controla_vencimiento: true,
          controla_serie: true,
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toMatch(
        /simultáneamente control de vencimiento/
      );
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test("crea un material correctamente y confirma la transacción", async () => {
      const cliente = clienteConRespuestas([
        {}, // BEGIN
        { rows: materialCreado }, // INSERT material
        {}, // INSERT detalle_proveedor
        {}, // COMMIT
      ]);

      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send(datosMaterial);

      expect(res.status).toBe(201);
      expect(res.body.mensaje).toBe(
        "Material creado correctamente"
      );
      expect(res.body.id_material).toBe(10);

      expect(cliente.query).toHaveBeenCalledWith("BEGIN");
      expect(cliente.query).toHaveBeenCalledWith("COMMIT");
      expect(cliente.query).toHaveBeenCalledTimes(4);
      expect(cliente.release).toHaveBeenCalled();
    });
        test("crea un material con los controles desactivados por defecto", async () => {
      const cliente = clienteConRespuestas([
        {},
        { rows: [{ id_material: 11 }] },
        {},
        {},
      ]);

      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send(datosMaterial);

      expect(res.status).toBe(201);

      const consultaInsercion = cliente.query.mock.calls[1];

      expect(consultaInsercion[1]).toEqual([
        "Taladro",
        "Taladro eléctrico",
        1,
        false,
        false,
      ]);
    });

    test("registra el control de vencimiento cuando está activado", async () => {
      const cliente = clienteConRespuestas([
        {},
        { rows: [{ id_material: 12 }] },
        {},
        {},
      ]);

      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send({
          ...datosMaterial,
          controla_vencimiento: true,
        });

      expect(res.status).toBe(201);

      expect(cliente.query.mock.calls[1][1]).toEqual([
        "Taladro",
        "Taladro eléctrico",
        1,
        true,
        false,
      ]);
    });

    test("hace rollback si falla el registro del material", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      const cliente = clienteConRespuestas([
        {}, // BEGIN
        Promise.reject(new Error("Error de inserción")),
        {}, // ROLLBACK
      ]);

      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send(datosMaterial);

      expect(res.status).toBe(500);
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("libera la conexión si falla una operación de creación", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      const cliente = clienteConRespuestas([
        {},
        { rows: [{ id_material: 13 }] },
        Promise.reject(new Error("Error en detalle proveedor")),
        {},
      ]);

      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", auth)
        .send(datosMaterial);

      expect(res.status).toBe(500);
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });
  });

  // ==========================================
  // ACTUALIZAR MATERIAL
  // ==========================================

  describe("PUT /api/materiales/:id", () => {
    test("responde 400 si faltan campos obligatorios", async () => {
      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro actualizado",
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(
        "Los campos obligatorios deben estar completos"
      );
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test("responde 400 si controla_vencimiento no es booleano", async () => {
      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
          controla_vencimiento: "true",
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(
        "El campo controla_vencimiento debe ser verdadero o falso"
      );
    });

    test("responde 400 si controla_serie no es booleano", async () => {
      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
          controla_serie: "no",
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(
        "El campo controla_serie debe ser verdadero o falso"
      );
    });

    test("actualiza un material correctamente", async () => {
      const cliente = clienteConRespuestas([
        {}, // BEGIN
        {
          rows: [
            {
              id_material: 10,
              controla_vencimiento: false,
              controla_serie: false,
            },
          ],
        }, // SELECT actual
        {}, // UPDATE material
        {}, // UPDATE detalle_proveedor
        {}, // COMMIT
      ]);

      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro actualizado",
          descripcion_material: "Descripción actualizada",
          id_categoria: 2,
          stock_minimo: 8,
        });

      expect(res.status).toBe(200);
      expect(res.body.mensaje).toBe(
        "Material actualizado correctamente"
      );
      expect(res.body.material).toEqual({
        id_material: 10,
        controla_vencimiento: false,
        controla_serie: false,
      });

      expect(cliente.query).toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });
        test("responde 404 si el material no existe", async () => {
      const cliente = clienteConRespuestas([
        {}, // BEGIN
        { rows: [] }, // SELECT
        {}, // ROLLBACK
      ]);

      jest.spyOn(console, "error").mockImplementation(() => {});

      const res = await request(app)
        .put("/api/materiales/999")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
        });

      expect(res.status).toBe(404);
      expect(res.body.mensaje).toBe("Material no encontrado");
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("rechaza activar simultáneamente ambos controles", async () => {
      const cliente = clienteConRespuestas([
        {},
        {
          rows: [
            {
              id_material: 10,
              controla_vencimiento: false,
              controla_serie: false,
            },
          ],
        },
        {}, // ROLLBACK
      ]);

      jest.spyOn(console, "error").mockImplementation(() => {});

      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
          controla_vencimiento: true,
          controla_serie: true,
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toMatch(
        /simultáneamente control de vencimiento/
      );
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    });

    test("no permite desactivar vencimiento si existen lotes", async () => {
      const cliente = clienteConRespuestas([
        {},
        {
          rows: [
            {
              id_material: 10,
              controla_vencimiento: true,
              controla_serie: false,
            },
          ],
        },
        { rows: [{ total: 2 }] },
        {},
      ]);

      jest.spyOn(console, "error").mockImplementation(() => {});

      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
          controla_vencimiento: false,
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toMatch(/lotes registrados/);
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    });

    test("no permite desactivar series si existen series registradas", async () => {
      const cliente = clienteConRespuestas([
        {},
        {
          rows: [
            {
              id_material: 10,
              controla_vencimiento: false,
              controla_serie: true,
            },
          ],
        },
        { rows: [{ total: 3 }] },
        {},
      ]);

      jest.spyOn(console, "error").mockImplementation(() => {});

      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
          controla_serie: false,
        });

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toMatch(/series registradas/);
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    });

    test("conserva los controles actuales cuando no se envían", async () => {
      const cliente = clienteConRespuestas([
        {},
        {
          rows: [
            {
              id_material: 10,
              controla_vencimiento: true,
              controla_serie: false,
            },
          ],
        },
        {},
        {},
        {},
      ]);

      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro actualizado",
          id_categoria: 1,
          stock_minimo: 5,
        });

      expect(res.status).toBe(200);
      expect(res.body.material.controla_vencimiento).toBe(true);
      expect(res.body.material.controla_serie).toBe(false);
    });

    test("hace rollback si falla la actualización", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      const cliente = clienteConRespuestas([
        {},
        {
          rows: [
            {
              id_material: 10,
              controla_vencimiento: false,
              controla_serie: false,
            },
          ],
        },
        Promise.reject(new Error("Error al actualizar material")),
        {},
      ]);

      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", auth)
        .send({
          nombre_material: "Taladro actualizado",
          id_categoria: 1,
          stock_minimo: 5,
        });

      expect(res.status).toBe(500);
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
      expect(cliente.release).toHaveBeenCalled();
    });
  });

  // ==========================================
  // PROVEEDORES POR MATERIAL
  // ==========================================

  describe("GET /api/materiales/:id_material/proveedores", () => {
    test.each(["abc", "0", "-1", "1.5"])(
      "responde 400 si el ID %s no es válido",
      async (id) => {
        const res = await request(app)
          .get(`/api/materiales/${id}/proveedores`)
          .set("Authorization", auth);

        expect(res.status).toBe(400);
        expect(res.body.mensaje).toBe(
          "El ID del material no es válido"
        );
        expect(pool.query).not.toHaveBeenCalled();
      }
    );

    test("consulta los proveedores asociados al material", async () => {
      const proveedores = [
        {
          id_detalle_proveedor: 1,
          id_material: 10,
          nombre_material: "Taladro",
          id_proveedor: 2,
          nombre_proveedor: "Proveedor A",
          stock_general: 20,
        },
      ];

      pool.query.mockResolvedValue({ rows: proveedores });

      const res = await request(app)
        .get("/api/materiales/10/proveedores")
        .set("Authorization", auth);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(proveedores);
      expect(pool.query).toHaveBeenCalledWith(
        expect.any(String),
        [10]
      );
    });

    test("responde 500 si falla la consulta de proveedores", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});

      pool.query.mockRejectedValue(
        new Error("Error de PostgreSQL")
      );

      const res = await request(app)
        .get("/api/materiales/10/proveedores")
        .set("Authorization", auth);

      expect(res.status).toBe(500);
      expect(res.body.mensaje).toBe(
        "No se pudieron consultar los proveedores"
      );
    });
  });

  // ==========================================
  // PERMISOS DE MATERIAL
  // ==========================================

  describe("Permisos de materiales", () => {
    const tokenInstructor = jwt.sign(
      { id_usuario: 2, rol: "Instructor" },
      "secreto_de_prueba"
    );

    test("permite al Instructor consultar materiales", async () => {
      pool.query.mockResolvedValue({ rows: [] });
            const res = await request(app)
        .get("/api/materiales")
        .set("Authorization", `Bearer ${tokenInstructor}`);

      expect(res.status).toBe(200);
    });

    test("impide al Instructor crear materiales", async () => {
      const res = await request(app)
        .post("/api/materiales")
        .set("Authorization", `Bearer ${tokenInstructor}`)
        .send(datosMaterial);

      expect(res.status).toBe(403);
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test("impide al Instructor actualizar materiales", async () => {
      const res = await request(app)
        .put("/api/materiales/10")
        .set("Authorization", `Bearer ${tokenInstructor}`)
        .send({
          nombre_material: "Taladro",
          id_categoria: 1,
          stock_minimo: 5,
        });

      expect(res.status).toBe(403);
      expect(pool.connect).not.toHaveBeenCalled();
    });
  });
});


// ==========================================
// PRUEBAS DEL MÓDULO DE LOTES
// ==========================================

describe("GET /api/lotes/material/:id_material", () => {
  test("responde 400 si el ID del material no es válido", async () => {
    const res = await request(app)
      .get("/api/lotes/material/abc")
      .set("Authorization", auth);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El ID del material no es válido"
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  test("consulta correctamente los lotes de un material", async () => {
    const lotes = [
      { id_lote: 1, codigo_producto: "LOTE-001" },
      { id_lote: 2, codigo_producto: "LOTE-002" },
    ];

    pool.query.mockResolvedValue({ rows: lotes });

    const res = await request(app)
      .get("/api/lotes/material/1")
      .set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body.mensaje).toBe(
      "Lotes consultados correctamente"
    );
    expect(res.body.lotes).toEqual(lotes);
    expect(pool.query).toHaveBeenCalled();
  });

  test("responde correctamente cuando el material no tiene lotes", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .get("/api/lotes/material/1")
      .set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body.lotes).toEqual([]);
  });

  test("responde 500 cuando ocurre un error al consultar los lotes", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});

    pool.query.mockRejectedValue(
      new Error("Error de PostgreSQL")
    );

    const res = await request(app)
      .get("/api/lotes/material/1")
      .set("Authorization", auth);

    expect(res.status).toBe(500);
    expect(res.body.mensaje).toBe("Error de PostgreSQL");
  });
});

// ==========================================
// BÚSQUEDA DE LOTES POR CÓDIGO
// ==========================================

describe("GET /api/lotes/codigo/:codigo_producto", () => {
  test("responde 400 si el código está vacío", async () => {
    const res = await request(app)
      .get("/api/lotes/codigo/%20%20%20")
      .set("Authorization", auth);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Debes proporcionar un código de producto válido"
    );
  });

  test("responde 400 si el código supera los 150 caracteres", async () => {
    const codigo = "A".repeat(151);

    const res = await request(app)
      .get(`/api/lotes/codigo/${codigo}`)
      .set("Authorization", auth);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Debes proporcionar un código de producto válido"
    );
  });

  test("encuentra correctamente los lotes por código", async () => {
    const lotes = [
      {
        id_lote: 1,
        codigo_producto: "QR-001",
        tipo_codigo: "QR",
      },
    ];

    pool.query.mockResolvedValue({ rows: lotes });

    const res = await request(app)
      .get("/api/lotes/codigo/QR-001")
      .set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body.mensaje).toBe(
      "Código identificado correctamente"
    );
    expect(res.body.lotes).toEqual(lotes);
  });

  test("responde 404 cuando no encuentra lotes asociados al código", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .get("/api/lotes/codigo/NO-EXISTE")
      .set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe(
      "No se encontraron lotes asociados a este código"
    );
    expect(res.body.lotes).toEqual([]);
  });

  test("responde 500 cuando falla la búsqueda por código", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});

    pool.query.mockRejectedValue(
      new Error("Error de PostgreSQL")
    );

    const res = await request(app)
      .get("/api/lotes/codigo/QR-001")
      .set("Authorization", auth);

    expect(res.status).toBe(500);
    expect(res.body.mensaje).toBe("Error de PostgreSQL");
  });
});

// ==========================================
// REGISTRO DE LOTES
// ==========================================

describe("POST /api/lotes", () => {
  const datosLoteValidos = {
    id_detalle_proveedor: 1,
    codigo_producto: "QR-LOTE-001",
    tipo_codigo: "QR",
    fecha_vencimiento: "2099-12-31",
    cantidad_disponible: 5,
  };
    test("responde 400 si el proveedor y material no son válidos", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        id_detalle_proveedor: -1,
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El proveedor y material seleccionados no son válidos"
    );
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test("responde 400 si el código del producto está vacío", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        codigo_producto: "   ",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/código del producto es obligatorio/);
  });

  test("responde 400 si el código supera los 150 caracteres", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        codigo_producto: "A".repeat(151),
      });

    expect(res.status).toBe(400);
  });

  test("responde 400 si el tipo de código no es QR ni barras", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        tipo_codigo: "PDF",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El tipo de código debe ser QR o barras"
    );
  });

  test("normaliza el tipo de código QR a mayúsculas", async () => {
    const cliente = clienteConRespuestas([
      {}, // BEGIN
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      }, // Detalle proveedor y material
      {
        rows: [{ cantidad_asignada: 0 }],
      }, // Cantidad asignada
      {
        rows: [
          {
            id_lote: 1,
            codigo_producto: "QR-001",
          },
        ],
      }, // INSERT
      {}, // COMMIT
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        tipo_codigo: "qr",
      });

    expect(res.status).toBe(201);
    expect(cliente.query).toHaveBeenNthCalledWith(
      4,
      expect.any(String),
      [
        1,
        "QR-LOTE-001",
        "QR",
        "2099-12-31",
        5,
      ]
    );
  });

  test("normaliza el tipo de código barras", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      },
      { rows: [{ cantidad_asignada: 0 }] },
      { rows: [{ id_lote: 1 }] },
      {},
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        tipo_codigo: "BARRAS",
      });

    expect(res.status).toBe(201);

    expect(cliente.query).toHaveBeenNthCalledWith(
      4,
      expect.any(String),
      [
        1,
        "QR-LOTE-001",
        "barras",
        "2099-12-31",
        5,
      ]
    );
  });

  test("responde 400 si la fecha de vencimiento tiene formato incorrecto", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        fecha_vencimiento: "31-12-2099",
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "La fecha de vencimiento no tiene un formato válido"
    );
  });

  test("responde 400 si la fecha no existe en el calendario", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        fecha_vencimiento: "2099-02-30",
      });

    expect(res.status).toBe(400);
  });

  test("responde 400 si la cantidad no es un entero positivo", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        cantidad_disponible: -5,
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/número entero mayor que cero/);
  });

  test("registra correctamente un lote y confirma la transacción", async () => {
    const loteCreado = {
      id_lote: 10,
      codigo_producto: "QR-LOTE-001",
      cantidad_disponible: 5,
      estado_revision: "activo",
    };

    const cliente = clienteConRespuestas([
      {}, // BEGIN
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      }, // Detalle proveedor y material
      {
        rows: [{ cantidad_asignada: 2 }],
      }, // Cantidad asignada
      {
        rows: [loteCreado],
      }, // INSERT
      {}, // COMMIT
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send(datosLoteValidos);

    expect(res.status).toBe(201);
    expect(res.body.mensaje).toBe(
      "Lote registrado correctamente"
    );
    expect(res.body.lote).toEqual(loteCreado);

    expect(cliente.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(cliente.query).toHaveBeenNthCalledWith(5, "COMMIT");
    expect(cliente.release).toHaveBeenCalled();
  });
    test("recorta los espacios del código antes de registrarlo", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      },
      { rows: [{ cantidad_asignada: 0 }] },
      { rows: [{ id_lote: 1 }] },
      {},
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        codigo_producto: "  QR-001  ",
      });

    expect(res.status).toBe(201);

    expect(cliente.query).toHaveBeenNthCalledWith(
      4,
      expect.any(String),
      [
        1,
        "QR-001",
        "QR",
        "2099-12-31",
        5,
      ]
    );
  });

  test("responde 404 si no existe el registro del proveedor y material", async () => {
    const cliente = clienteConRespuestas([
      {}, // BEGIN
      { rows: [] }, // Detalle inexistente
      {}, // ROLLBACK
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send(datosLoteValidos);

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe(
      "No se encontró el registro del proveedor y material"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza el registro si el material no controla vencimiento", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: false,
          },
        ],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send(datosLoteValidos);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Este material no tiene activado el control de vencimiento"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza el lote si supera el inventario general disponible", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      },
      {
        rows: [{ cantidad_asignada: 8 }],
      },
      {}, // ROLLBACK
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        cantidad_disponible: 5,
      });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(
      /No puedes asignar 5 unidades/
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("permite registrar un lote cuando la cantidad no supera el inventario", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      },
      {
        rows: [{ cantidad_asignada: 5 }],
      },
      {
        rows: [{ id_lote: 2 }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        cantidad_disponible: 5,
      });

    expect(res.status).toBe(201);
    expect(cliente.query).toHaveBeenCalledWith("COMMIT");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("configura el estado bloqueado para lotes vencidos mediante la consulta SQL", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      },
      { rows: [{ cantidad_asignada: 0 }] },
      { rows: [{ id_lote: 3, estado_revision: "bloqueado" }] },
      {},
    ]);

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send({
        ...datosLoteValidos,
        fecha_vencimiento: "2000-01-01",
      });

    expect(res.status).toBe(201);

    const consultaInsercion = cliente.query.mock.calls[3][0];

    expect(consultaInsercion).toMatch(/'bloqueado'/);
    expect(consultaInsercion).toMatch(/'activo'/);
  });

  test.each([
    ["23503", "El registro del proveedor o material no existe"],
    [
      "23514",
      "Los datos del lote no cumplen las restricciones de la base de datos",
    ],
    ["23505", "Ya existe un registro con esos datos únicos"],
  ])(
    "responde 400 con el mensaje correspondiente para el error PostgreSQL %s",
    async (codigo, mensajeEsperado) => {
      const cliente = clienteConRespuestas([
        {},
        {
          rows: [
            {
              id_detalle_proveedor: 1,
              id_material: 1,
              cantidad: 10,
              controla_vencimiento: true,
            },
          ],
        },
        { rows: [{ cantidad_asignada: 0 }] },
      ]);

      cliente.query.mockRejectedValueOnce(
        Object.assign(new Error("Error de PostgreSQL"), {
          code: codigo,
        })
      );

      jest.spyOn(console, "error").mockImplementation(() => {});

      const res = await request(app)
        .post("/api/lotes")
        .set("Authorization", auth)
        .send(datosLoteValidos);

      expect(res.status).toBe(400);
      expect(res.body.mensaje).toBe(mensajeEsperado);
      expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
      expect(cliente.release).toHaveBeenCalled();
    }
  );

  test("responde 500 y ejecuta ROLLBACK ante un error inesperado", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});

    const cliente = clienteConRespuestas([
      {},
      {
        rows: [
          {
            id_detalle_proveedor: 1,
            id_material: 1,
            cantidad: 10,
            controla_vencimiento: true,
          },
        ],
      },
      { rows: [{ cantidad_asignada: 0 }] },
    ]);

    cliente.query.mockRejectedValueOnce(
      new Error("Error interno de PostgreSQL")
    );

    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", auth)
      .send(datosLoteValidos);

    expect(res.status).toBe(500);
    expect(res.body.mensaje).toBe(
      "Error interno de PostgreSQL"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });
});
// ==========================================
// SEGURIDAD Y PERMISOS DEL MÓDULO DE LOTES
// ==========================================

describe("Seguridad: rutas de lotes", () => {
  const datosLoteValidos = {
    id_detalle_proveedor: 1,
    codigo_producto: "QR-LOTE-001",
    tipo_codigo: "QR",
    fecha_vencimiento: "2099-12-31",
    cantidad_disponible: 5,
  };

  const tokenInstructor = jwt.sign(
    { id_usuario: 2, rol: "Instructor" },
    "secreto_de_prueba"
  );

  test("GET de lotes rechaza peticiones sin token", async () => {
    const res = await request(app)
      .get("/api/lotes/material/1");

    expect(res.status).toBe(401);
  });

  test("GET de búsqueda por código rechaza peticiones sin token", async () => {
    const res = await request(app)
      .get("/api/lotes/codigo/QR-001");

    expect(res.status).toBe(401);
  });

  test("Instructor puede consultar lotes de un material", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .get("/api/lotes/material/1")
      .set("Authorization", `Bearer ${tokenInstructor}`);

    expect(res.status).toBe(200);
  });

  test("Instructor puede buscar lotes por código", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .get("/api/lotes/codigo/QR-001")
      .set("Authorization", `Bearer ${tokenInstructor}`);

    expect(res.status).toBe(404);
  });

  test("Instructor no puede registrar lotes", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .set("Authorization", `Bearer ${tokenInstructor}`)
      .send(datosLoteValidos);

    expect(res.status).toBe(403);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test("POST de lotes rechaza peticiones sin token", async () => {
    const res = await request(app)
      .post("/api/lotes")
      .send(datosLoteValidos);

    expect(res.status).toBe(401);
    expect(pool.connect).not.toHaveBeenCalled();
  });
});
// ==========================================
// COBERTURA ADICIONAL DEL MODELO DE PRÉSTAMOS
// ==========================================

describe("Reglas de negocio del modelo de préstamos", () => {
  const datosPrestamoBase = {
    id_material: 1,
    cantidad: 2,
    id_detalle_proveedor: 1,
  };

  const materialNormal = {
    id_material: 1,
    controla_vencimiento: false,
    controla_serie: false,
  };

  test("responde 404 si el material no existe", async () => {
    const cliente = clienteConRespuestas([
      {},
      { rows: [] },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosPrestamoBase);

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe("Material no encontrado");
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.query).not.toHaveBeenCalledWith("COMMIT");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza un material que tenga activos ambos controles", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: true,
          controla_serie: true,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosPrestamoBase);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El material no puede tener control por lote y por serie al mismo tiempo"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("exige seleccionar un lote para materiales con control de vencimiento", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: true,
          controla_serie: false,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosPrestamoBase);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Debes seleccionar un lote para solicitar este material"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("responde 404 si el lote seleccionado no existe", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: true,
          controla_serie: false,
        }],
      },
      { rows: [] },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosPrestamoBase, id_lote: 7 });

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe("El lote seleccionado no existe");
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza un lote que pertenece a otro material", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: true,
          controla_serie: false,
        }],
      },
      {
        rows: [{
          id_lote: 7,
          id_material: 9,
          id_detalle_proveedor: 1,
          cantidad_disponible: 10,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosPrestamoBase, id_lote: 7 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El lote seleccionado no pertenece al material solicitado"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza un lote con existencias insuficientes", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: true,
          controla_serie: false,
        }],
      },
      {
        rows: [{
          id_lote: 7,
          id_material: 1,
          id_detalle_proveedor: 1,
          cantidad_disponible: 1,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosPrestamoBase, id_lote: 7 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El lote no tiene suficientes unidades disponibles"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("exige seleccionar una serie para materiales con control por serie", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: false,
          controla_serie: true,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosPrestamoBase, cantidad: 1 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Debes seleccionar un número de serie para solicitar este material"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("limita a una unidad los préstamos controlados por número de serie", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: false,
          controla_serie: true,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosPrestamoBase, id_serie: 3, cantidad: 2 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Los materiales controlados por número de serie se solicitan de una unidad a la vez"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("responde 404 si el número de serie no existe", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: false,
          controla_serie: true,
        }],
      },
      { rows: [] },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ id_material: 1, cantidad: 1, id_serie: 3 });

    expect(res.status).toBe(404);
    expect(res.body.mensaje).toBe(
      "El número de serie seleccionado no existe"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });
    test("rechaza una serie que pertenece a otro material", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: false,
          controla_serie: true,
        }],
      },
      {
        rows: [{
          id_serie: 3,
          id_material: 9,
          id_detalle_proveedor: 1,
          estado: "disponible",
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ id_material: 1, cantidad: 1, id_serie: 3 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El número de serie seleccionado no pertenece al material solicitado"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza una serie que no está disponible", async () => {
    const cliente = clienteConRespuestas([
      {},
      {
        rows: [{
          id_material: 1,
          controla_vencimiento: false,
          controla_serie: true,
        }],
      },
      {
        rows: [{
          id_serie: 3,
          id_material: 1,
          id_detalle_proveedor: 1,
          estado: "prestado",
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ id_material: 1, cantidad: 1, id_serie: 3 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El número de serie seleccionado no está disponible para préstamo"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("exige proveedor cuando el material no utiliza lotes ni series", async () => {
    const cliente = clienteConRespuestas([
      {},
      { rows: [materialNormal] },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ id_material: 1, cantidad: 2 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Debes seleccionar el proveedor del material"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza un proveedor que no está asociado al material", async () => {
    const cliente = clienteConRespuestas([
      {},
      { rows: [materialNormal] },
      { rows: [] },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosPrestamoBase);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El proveedor seleccionado no está asociado al material"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza un proveedor sin existencias suficientes", async () => {
    const cliente = clienteConRespuestas([
      {},
      { rows: [materialNormal] },
      {
        rows: [{
          id_detalle_proveedor: 1,
          id_material: 1,
          cantidad: 1,
        }],
      },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send(datosPrestamoBase);

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "El proveedor seleccionado no tiene suficientes existencias"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });

  test("rechaza seleccionar lote o serie para un material sin esos controles", async () => {
    const cliente = clienteConRespuestas([
      {},
      { rows: [materialNormal] },
      {},
    ]);

    const res = await request(app)
      .post("/api/prestamos")
      .set("Authorization", auth)
      .send({ ...datosPrestamoBase, id_lote: 4 });

    expect(res.status).toBe(400);
    expect(res.body.mensaje).toBe(
      "Este material no utiliza control de lotes ni de números de serie"
    );
    expect(cliente.query).toHaveBeenCalledWith("ROLLBACK");
    expect(cliente.release).toHaveBeenCalled();
  });
});