
import { Link } from "react-router-dom";

function Sidebar() {
  const usuarioGuardado = localStorage.getItem("usuario");

  let rol = "";

  if (usuarioGuardado) {
    try {
      const usuario = JSON.parse(usuarioGuardado);
      rol = usuario.rol;
    } catch (error) {
      console.error("Error al leer el usuario:", error);
    }
  }

  return (
    <aside className="sidebar">
      <ul>

        {rol === "Coordinador" && (
          <li>
            <Link to="/dashboard">
              Dashboard
            </Link>
          </li>
        )}

        {rol === "Instructor" && (
          <li>
            <Link to="/devoluciones">
              Devoluciones
            </Link>
          </li>
        )}

        {rol === "Coordinador" && (
          <li>
            <Link to="/usuarios">
              Usuarios
            </Link>
          </li>
        )}

        <li>
          <Link to="/productos">
            Materiales
          </Link>
        </li>

        {(rol === "Coordinador" || rol === "Instructor") && (
          <li>
            <Link to="/lotes">
              Gestión de lotes
            </Link>
          </li>
        )}

      </ul>
    </aside>
  );
}

export default Sidebar;
