import { HashRouter, Routes, Route } from "react-router-dom";
import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { useNavigate } from "react-router-dom";
import Gallery from "./pages/Gallery";
import Capture from "./pages/Capture";
import Editor from "./pages/Editor";

function AppRouter() {
  const navigate = useNavigate();

  useEffect(() => {
    // Quando o atalho global é acionado, vai para a página de captura
    const unlisten = listen("screenshot-ready", () => {
      navigate("/capture");
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [navigate]);

  return (
    <Routes>
      <Route path="/" element={<Gallery />} />
      <Route path="/capture" element={<Capture />} />
      <Route path="/editor/:id" element={<Editor />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AppRouter />
    </HashRouter>
  );
}
