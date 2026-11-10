import { RouterProvider } from "react-router-dom";
import { router } from "./routes";
import { PerfilProvider } from "./hooks/usePerfil";
import UniverseBackground from "./components/UniverseBackground";

function App() {
  return (
    <PerfilProvider>
      <UniverseBackground>
        <RouterProvider router={router} />
      </UniverseBackground>
    </PerfilProvider>
  );
}

export default App;