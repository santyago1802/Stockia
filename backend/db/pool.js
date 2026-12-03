
const path = require("path");

// Cargar el .env ubicado en la carpeta backend
require("dotenv").config({
    path: path.resolve(__dirname, "../.env"),
});

const { Pool } = require("pg");

// Verificar que las variables necesarias estén cargadas
const requiredVariables = [
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
];

const missingVariables = requiredVariables.filter(
    (variable) => !process.env[variable]
);

if (missingVariables.length > 0) {
    throw new Error(
        `Faltan variables de entorno: ${missingVariables.join(", ")}`
    );
}

const isLocalHost =
    process.env.DB_HOST === "127.0.0.1" ||
    process.env.DB_HOST === "localhost";

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: isLocalHost ? false : { rejectUnauthorized: false },
});

// ==========================================
// VALIDAR CONEXIÓN Y ESTRUCTURA DE STOCKIA
// ==========================================

const validarConexionStockia = async () => {
    let cliente;

    try {
        cliente = await pool.connect();

        const resultadoConexion = await cliente.query(`
            SELECT
                current_database() AS base_actual,
                current_schema() AS esquema_actual,
                current_user AS usuario_actual
        `);

        const conexion = resultadoConexion.rows[0];

        console.log("------------------------------------------");
        console.log("CONEXIÓN POSTGRESQL DE STOCKIA");
        console.log("------------------------------------------");
        console.log("Base configurada:", process.env.DB_NAME);
        console.log("Base conectada:", conexion.base_actual);
        console.log("Esquema actual:", conexion.esquema_actual);
        console.log("Host configurado:", process.env.DB_HOST);

        if (conexion.base_actual !== process.env.DB_NAME) {
            console.error(
                "ADVERTENCIA: La base conectada no coincide con DB_NAME."
            );
        }

        const resultadoColumna = await cliente.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'material'
              AND column_name = 'unidad_medida'
        `);

        if (resultadoColumna.rowCount === 0) {
            console.error("------------------------------------------");
            console.error("ERROR DE ESTRUCTURA DE STOCKIA");
            console.error(
                "La base conectada no tiene public.material.unidad_medida."
            );
            console.error(
                "Verifica la base y la rama de Neon configuradas en el .env."
            );
            console.error("------------------------------------------");
        } else {
            console.log(
                "Validación correcta: material.unidad_medida existe."
            );
        }

        console.log("------------------------------------------");
    } catch (error) {
        console.error(
            "No se pudo validar la conexión de Stockia:",
            error.message
        );
    } finally {
        if (cliente) {
            cliente.release();
        }
    }
};

// Ejecutar la validación al iniciar el backend
validarConexionStockia();

module.exports = pool;
