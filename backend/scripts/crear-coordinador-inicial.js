
const bcrypt = require("bcrypt");
const readline = require("readline/promises");
const pool = require("../db/pool");

const BASE_ESPERADA = "STOCKIA_DEFINITIVO";

const preguntarContrasena = (mensaje) =>
  new Promise((resolve, reject) => {
    const entrada = process.stdin;

    if (!entrada.isTTY || typeof entrada.setRawMode !== "function") {
      reject(
        new Error(
          "Ejecuta este script desde una terminal interactiva de VS Code."
        )
      );
      return;
    }

    process.stdout.write(mensaje);
    entrada.setRawMode(true);
    entrada.resume();

    let contrasena = "";

    const finalizar = (error) => {
      entrada.removeListener("data", recibir);
      entrada.setRawMode(false);
      entrada.pause();
      process.stdout.write("\n");

      if (error) reject(error);
      else resolve(contrasena);
    };

    const recibir = (dato) => {
      const caracter = dato.toString();

      if (caracter === "\u0003") {
        finalizar(new Error("Proceso cancelado."));
        return;
      }

      if (caracter === "\r" || caracter === "\n") {
        finalizar();
        return;
      }

      if (caracter === "\u007f" || caracter === "\b") {
        contrasena = contrasena.slice(0, -1);
        return;
      }

      if (caracter >= " " && caracter <= "~") {
        contrasena += caracter;
      }
    };

    entrada.on("data", recibir);
  });

const ejecutar = async () => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let cliente;

  try {
    console.log("\nCREACIÓN INICIAL DEL COORDINADOR");
    console.log("--------------------------------");

    const nombre = (await rl.question("Nombre: ")).trim();
    const apellido = (await rl.question("Apellido: ")).trim();
    const documento = (await rl.question("Documento: ")).trim();
    const correo = (await rl.question("Correo: ")).trim().toLowerCase();

    rl.close();

    if (!nombre || !apellido || !documento || !correo) {
      throw new Error("Todos los datos son obligatorios.");
    }

    const contrasena = await preguntarContrasena(
      "Contraseña (no se mostrará): "
    );

    if (contrasena.length < 10) {
      throw new Error("Usa una contraseña de mínimo 10 caracteres.");
    }

    const confirmacion = await preguntarContrasena(
      "Confirma la contraseña: "
    );

    if (contrasena !== confirmacion) {
      throw new Error("Las contraseñas no coinciden.");
    }

    const hash = await bcrypt.hash(contrasena, 10);

    cliente = await pool.connect();

    await cliente.query("BEGIN");

    const conexion = await cliente.query(
      "SELECT current_database() AS base"
    );

    if (conexion.rows[0].base !== BASE_ESPERADA) {
      throw new Error(
        `Base incorrecta. Conectado a: ${conexion.rows[0].base}`
      );
    }

    await cliente.query(
      "LOCK TABLE public.usuario IN EXCLUSIVE MODE"
    );

    const usuarios = await cliente.query(
      "SELECT COUNT(*)::INTEGER AS total FROM public.usuario"
    );

    if (usuarios.rows[0].total !== 0) {
      throw new Error(
        "Ya existe un usuario. El bootstrap no puede ejecutarse."
      );
    }

    const creado = await cliente.query(
      `
      INSERT INTO public.usuario (
        nombre_usuario,
        apellido_usuario,
        documento_usuario,
        correo_usuario,
        contrasena_hash,
        rol
      )
      VALUES ($1, $2, $3, $4, $5, 'Coordinador')
      RETURNING
        id_usuario,
        nombre_usuario,
        apellido_usuario,
        documento_usuario,
        correo_usuario,
        rol
      `,
      [nombre, apellido, documento, correo, hash]
    );

    await cliente.query("COMMIT");

    console.log("\nCoordinador creado correctamente:");
    console.table(creado.rows);
    console.log("Ya puedes iniciar sesión en Stockia.");
  } catch (error) {
    if (cliente) {
      await cliente.query("ROLLBACK").catch(() => {});
    }

    console.error("\nNo se creó el usuario:", error.message);
    process.exitCode = 1;
  } finally {
    if (cliente) cliente.release();

    rl.close();
    await pool.end();
  }
};

ejecutar();
