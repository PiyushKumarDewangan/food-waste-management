import AppRoutes from "./routes/AppRoutes";
import { PwaProvider } from "./context/PwaContext";
import PwaStatusManager from "./components/common/PwaStatusManager";

function App() {
  return (
    <PwaProvider>
      <AppRoutes />
      <PwaStatusManager />
    </PwaProvider>
  );
}

export default App;