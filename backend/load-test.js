
const autocannon = require("autocannon");

const url = "http://localhost:3000/api/health";
const tiemposRespuesta = [];

const opciones = {
  url,
  connections: 150,
  duration: 30,
  pipelining: 1,
  method: "GET",
  headers: {
    Accept: "application/json"
  }
};

function calcularPercentil(valores, percentil) {
  if (valores.length === 0) return null;

  const ordenados = [...valores].sort((a, b) => a - b);
  const posicion = Math.ceil(percentil * ordenados.length) - 1;

  return ordenados[Math.max(0, posicion)];
}

console.log("======================================");
console.log(" PRUEBA DE CARGA - STOCKIA");
console.log("======================================");
console.log(`Endpoint: ${url}`);
console.log(`Usuarios concurrentes: ${opciones.connections}`);
console.log(`Duración: ${opciones.duration} segundos`);
console.log("Iniciando prueba...\n");

const prueba = autocannon(opciones, (error, resultado) => {
  if (error) {
    console.error("Error durante la prueba:", error);
    process.exitCode = 1;
    return;
  }

  const p95 = calcularPercentil(tiemposRespuesta, 0.95);

  console.log("\n======================================");
  console.log(" RESULTADOS DE LA PRUEBA");
  console.log("======================================");

  console.log(`Solicitudes totales: ${resultado.requests.total}`);
  console.log(`Solicitudes por segundo (RPS): ${resultado.requests.average}`);
  console.log(`Tiempo promedio: ${resultado.latency.average} ms`);
  console.log(`Tiempo p95: ${p95 === null ? "No disponible" : p95 + " ms"}`);
  console.log(`Tiempo máximo: ${resultado.latency.max} ms`);
  console.log(`Errores: ${resultado.errors}`);
  console.log(`Respuestas 2xx: ${resultado["2xx"]}`);
  console.log(`Respuestas 4xx: ${resultado["4xx"]}`);
  console.log(`Respuestas 5xx: ${resultado["5xx"]}`);

  console.log("--------------------------------------");

  if (p95 === null) {
    console.log("RESULTADO: No fue posible calcular p95.");
  } else if (p95 < 1500) {
    console.log("RESULTADO: CUMPLE la meta de p95.");
  } else {
    console.log("RESULTADO: NO CUMPLE la meta de p95.");
  }

  console.log("======================================");
});

prueba.on("response", (client, statusCode, resBytes, responseTime) => {
  if (typeof responseTime === "number") {
    tiemposRespuesta.push(responseTime);
  }
});
