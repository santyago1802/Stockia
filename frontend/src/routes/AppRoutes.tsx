
import { BrowserRouter, Routes, Route } from "react-router-dom";

import Login from "../pages/Login";
import NuevaContraseña from "../pages/nuevaContrasena";
import Devoluciones from "../pages/Devoluciones";
import Usuarios from "../pages/Usuarios";
import Productos from "../pages/Productos";
import Homepages from "../pages/Homepages";
import ProtectedRoute from "./ProtectedRoute";
import Movimientos from "../pages/Movimientos";
import Perfil from "../pages/Perfil";
import Lotes from "../pages/Lotes";

function AppRoutes() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>

        {/* Inicio de sesión */}
        <Route path="/" element={<Login />} />

        {/* Recuperación de contraseña */}
        <Route
          path="/reset-password"
          element={<NuevaContraseña />}
        />

        {/* Dashboard: Coordinador */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute rolPermitido="Coordinador">
              <Homepages />
            </ProtectedRoute>
          }
        />

        {/* Usuarios: Coordinador */}
        <Route
          path="/usuarios"
          element={
            <ProtectedRoute rolPermitido="Coordinador">
              <Usuarios />
            </ProtectedRoute>
          }
        />

        {/* Devoluciones: Instructor */}
        <Route
          path="/devoluciones"
          element={
            <ProtectedRoute rolPermitido="Instructor">
              <Devoluciones />
            </ProtectedRoute>
          }
        />

        {/* Materiales: ambos roles */}
        <Route
          path="/productos"
          element={
            <ProtectedRoute>
              <Productos />
            </ProtectedRoute>
          }
        />

        {/* Gestión y consulta de lotes: ambos roles */}
        <Route
          path="/lotes"
          element={
            <ProtectedRoute>
              <Lotes />
            </ProtectedRoute>
          }
        />

        {/* Movimientos: Coordinador */}
        <Route
          path="/movimientos"
          element={
            <ProtectedRoute rolPermitido="Coordinador">
              <Movimientos />
            </ProtectedRoute>
          }
        />

        {/* Perfil: ambos roles */}
        <Route
          path="/perfil"
          element={
            <ProtectedRoute>
              <Perfil />
            </ProtectedRoute>
          }
        />

        {/* Página no encontrada */}
        <Route
          path="*"
          element={<h1>Página no encontrada</h1>}
        />

      </Routes>
    </BrowserRouter>
  );
}

export default AppRoutes;
