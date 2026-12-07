import { RouterProvider } from "react-router-dom";
import { router } from "./routes";
import { PerfilProvider } from "./hooks/usePerfil";
import { AudioProvider } from "./hooks/useAudioSettings";
import UniverseBackground from "./components/UniverseBackground";

function App() {
  return (
    <PerfilProvider>
      <AudioProvider>
        <UniverseBackground>
          <RouterProvider router={router} />
        </UniverseBackground>
      </AudioProvider>
    </PerfilProvider>
  );
}

export default App;