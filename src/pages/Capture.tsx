import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { saveScreenshot } from "../lib/db";

interface MonitorCapture {
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  is_primary: boolean;
  image_base64: string;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Phase = "loading" | "monitor-select" | "cropping" | "naming" | "saving";

export default function Capture() {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const [phase, setPhase] = useState<Phase>("loading");
  const [monitors, setMonitors] = useState<MonitorCapture[]>([]);
  const [selectedMonitor, setSelectedMonitor] = useState<MonitorCapture | null>(null);
  const [screenshotName, setScreenshotName] = useState("");
  const [croppedBase64, setCroppedBase64] = useState<string | null>(null);

  // Estado do drag para selecionar a área
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [selection, setSelection] = useState<Rect | null>(null);
  const isDragging = useRef(false);

  // Carrega screenshot ao entrar na página
  const loadCapture = useCallback(async () => {
    setPhase("loading");
    try {
      const win = getCurrentWindow();
      await win.setAlwaysOnTop(true);
      await win.setFullscreen(true);
      await win.setFocus();

      const captures = await invoke<MonitorCapture[]>("capture_screens");
      setMonitors(captures);

      if (captures.length === 1) {
        setSelectedMonitor(captures[0]);
        setPhase("cropping");
      } else {
        setPhase("monitor-select");
      }
    } catch (e) {
      console.error("Erro ao capturar:", e);
      handleCancel();
    }
  }, []);

  useEffect(() => {
    // Escuta evento disparado pelo atalho global
    const unlisten = listen<MonitorCapture[]>("screenshot-ready", (event) => {
      setMonitors(event.payload);
      if (event.payload.length === 1) {
        setSelectedMonitor(event.payload[0]);
        setPhase("cropping");
      } else {
        setPhase("monitor-select");
      }
    });

    // Se a página for acessada diretamente, captura na hora
    loadCapture();

    return () => {
      unlisten.then((fn) => fn());
    };
  }, [loadCapture]);

  // Desenha o screenshot no canvas ao selecionar monitor
  useEffect(() => {
    if (phase !== "cropping" || !selectedMonitor) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new window.Image();
    img.onload = () => {
      // Fundo escuro
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Calcula escala para caber na tela
      const scaleX = canvas.width / selectedMonitor.width;
      const scaleY = canvas.height / selectedMonitor.height;
      const scale = Math.min(scaleX, scaleY);
      const offsetX = (canvas.width - selectedMonitor.width * scale) / 2;
      const offsetY = (canvas.height - selectedMonitor.height * scale) / 2;

      ctx.drawImage(
        img,
        offsetX,
        offsetY,
        selectedMonitor.width * scale,
        selectedMonitor.height * scale
      );

      // Overlay semi-transparente sobre a imagem
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    img.src = `data:image/png;base64,${selectedMonitor.image_base64}`;
  }, [phase, selectedMonitor]);

  // Redesenha seleção no canvas
  useEffect(() => {
    if (phase !== "cropping" || !selectedMonitor || !selection) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new window.Image();
    img.onload = () => {
      const scaleX = canvas.width / selectedMonitor.width;
      const scaleY = canvas.height / selectedMonitor.height;
      const scale = Math.min(scaleX, scaleY);
      const offsetX = (canvas.width - selectedMonitor.width * scale) / 2;
      const offsetY = (canvas.height - selectedMonitor.height * scale) / 2;

      // Fundo escuro
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Screenshot
      ctx.drawImage(
        img,
        offsetX,
        offsetY,
        selectedMonitor.width * scale,
        selectedMonitor.height * scale
      );

      // Overlay escuro fora da seleção
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Recorte claro dentro da seleção
      const { x, y, w, h } = selection;
      ctx.clearRect(x, y, w, h);
      ctx.drawImage(
        img,
        ((x - offsetX) / scale),
        ((y - offsetY) / scale),
        w / scale,
        h / scale,
        x,
        y,
        w,
        h
      );

      // Borda da seleção
      ctx.strokeStyle = "#a855f7";
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.strokeRect(x, y, w, h);

      // Dimensões da seleção
      const realW = Math.round(w / scale);
      const realH = Math.round(h / scale);
      ctx.fillStyle = "#a855f7";
      ctx.font = "bold 13px system-ui";
      ctx.fillText(`${realW} × ${realH}`, x + 4, y - 6);
    };
    img.src = `data:image/png;base64,${selectedMonitor.image_base64}`;
  }, [selection, phase, selectedMonitor]);

  function getCanvasPos(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function handleMouseDown(e: React.MouseEvent<HTMLCanvasElement>) {
    const pos = getCanvasPos(e);
    dragStart.current = pos;
    isDragging.current = true;
    setSelection(null);
  }

  function handleMouseMove(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!isDragging.current || !dragStart.current) return;
    const pos = getCanvasPos(e);
    const x = Math.min(dragStart.current.x, pos.x);
    const y = Math.min(dragStart.current.y, pos.y);
    const w = Math.abs(pos.x - dragStart.current.x);
    const h = Math.abs(pos.y - dragStart.current.y);
    setSelection({ x, y, w, h });
  }

  function handleMouseUp() {
    isDragging.current = false;
  }

  function handleCancel() {
    invoke("restore_window").catch(console.error);
    navigate("/");
  }

  function cropAndProceed() {
    if (!selection || !selectedMonitor || !canvasRef.current) return;
    if (selection.w < 5 || selection.h < 5) return;

    const canvas = canvasRef.current;
    const scaleX = canvas.width / selectedMonitor.width;
    const scaleY = canvas.height / selectedMonitor.height;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (canvas.width - selectedMonitor.width * scale) / 2;
    const offsetY = (canvas.height - selectedMonitor.height * scale) / 2;

    // Cria canvas auxiliar para o recorte
    const crop = document.createElement("canvas");
    crop.width = Math.round(selection.w / scale);
    crop.height = Math.round(selection.h / scale);
    const ctx = crop.getContext("2d")!;

    const img = new window.Image();
    img.onload = () => {
      ctx.drawImage(
        img,
        (selection.x - offsetX) / scale,
        (selection.y - offsetY) / scale,
        selection.w / scale,
        selection.h / scale,
        0,
        0,
        crop.width,
        crop.height
      );
      const dataUrl = crop.toDataURL("image/png");
      const b64 = dataUrl.replace("data:image/png;base64,", "");
      setCroppedBase64(b64);
      setPhase("naming");
    };
    img.src = `data:image/png;base64,${selectedMonitor.image_base64}`;
  }

  async function handleSave() {
    if (!croppedBase64) return;
    setPhase("saving");

    try {
      const result = await invoke<{ file_path: string; width: number; height: number }>(
        "save_screenshot",
        {
          imageBase64: croppedBase64,
          name: screenshotName.trim() || null,
        }
      );

      await saveScreenshot(
        screenshotName.trim() || null,
        result.file_path,
        result.width,
        result.height
      );

      await invoke("restore_window");
      navigate("/");
    } catch (e) {
      console.error("Erro ao salvar:", e);
      alert("Erro ao salvar o print.");
      setPhase("naming");
    }
  }

  // ---- RENDER ----

  if (phase === "loading") {
    return (
      <div className="fixed inset-0 bg-black/90 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white text-sm">Capturando tela...</p>
        </div>
      </div>
    );
  }

  if (phase === "monitor-select") {
    return (
      <div className="fixed inset-0 bg-black/80 flex items-center justify-center">
        <div className="bg-gray-900 border border-gray-700 rounded-2xl p-8 max-w-lg w-full">
          <h2 className="text-white font-bold text-xl mb-2">
            Selecione o monitor
          </h2>
          <p className="text-gray-400 text-sm mb-6">
            Escolha qual tela você quer capturar
          </p>
          <div className="grid grid-cols-2 gap-3 mb-6">
            {monitors.map((m, i) => (
              <button
                key={i}
                onClick={() => {
                  setSelectedMonitor(m);
                  setPhase("cropping");
                }}
                className="border border-gray-700 hover:border-violet-500 rounded-xl p-4 text-left transition-colors group"
              >
                <div className="w-full aspect-video bg-gray-800 rounded-lg mb-3 overflow-hidden">
                  <img
                    src={`data:image/png;base64,${m.image_base64}`}
                    alt={m.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="text-sm font-medium text-white group-hover:text-violet-300 transition-colors">
                  {m.name}
                  {m.is_primary && (
                    <span className="ml-2 text-xs text-violet-400">
                      (Principal)
                    </span>
                  )}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {m.width} × {m.height}
                </p>
              </button>
            ))}
          </div>
          <button
            onClick={handleCancel}
            className="w-full py-2 rounded-lg border border-gray-700 text-gray-400 hover:text-white transition-colors text-sm"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (phase === "naming" && croppedBase64) {
    return (
      <div className="fixed inset-0 bg-black/80 flex items-center justify-center">
        <div className="bg-gray-900 border border-gray-700 rounded-2xl p-8 w-full max-w-md">
          <h2 className="text-white font-bold text-xl mb-1">Salvar captura</h2>
          <p className="text-gray-400 text-sm mb-5">
            Dê um nome ao print (opcional)
          </p>

          {/* Preview do recorte */}
          <div className="mb-5 rounded-xl overflow-hidden border border-gray-700 bg-gray-800 max-h-48 flex items-center justify-center">
            <img
              src={`data:image/png;base64,${croppedBase64}`}
              alt="Preview"
              className="max-w-full max-h-48 object-contain"
            />
          </div>

          <input
            type="text"
            placeholder="Nome do print (ex: tela-login)"
            value={screenshotName}
            onChange={(e) => setScreenshotName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
            autoFocus
            className="w-full bg-gray-800 border border-gray-700 focus:border-violet-500 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none text-sm mb-4"
          />

          <div className="flex gap-3">
            <button
              onClick={() => {
                setPhase("cropping");
                setSelection(null);
                setCroppedBase64(null);
              }}
              className="flex-1 py-2.5 rounded-lg border border-gray-700 text-gray-400 hover:text-white transition-colors text-sm"
            >
              Voltar
            </button>
            <button
              onClick={handleSave}
              className="flex-1 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium transition-colors text-sm"
            >
              Salvar
            </button>
          </div>

          <button
            onClick={handleCancel}
            className="mt-3 w-full text-center text-xs text-gray-600 hover:text-gray-400 transition-colors"
          >
            Cancelar e descartar
          </button>
        </div>
      </div>
    );
  }

  if (phase === "saving") {
    return (
      <div className="fixed inset-0 bg-black/90 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white text-sm">Salvando print...</p>
        </div>
      </div>
    );
  }

  // Phase: cropping
  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 overflow-hidden select-none"
      style={{ cursor: "crosshair" }}
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      />

      {/* Instruções */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-gray-900/90 border border-gray-700 px-4 py-2 rounded-full text-sm text-gray-300 pointer-events-none backdrop-blur-sm">
        Arraste para selecionar a área · <kbd className="text-gray-500">Esc</kbd> para cancelar
      </div>

      {/* Botões de ação */}
      {selection && selection.w > 10 && selection.h > 10 && (
        <div
          className="absolute pointer-events-auto"
          style={{
            left: Math.max(0, selection.x + selection.w - 150),
            top: selection.y + selection.h + 8,
          }}
        >
          <div className="flex gap-2">
            <button
              onClick={() => {
                setSelection(null);
                isDragging.current = false;
              }}
              className="px-3 py-1.5 rounded-lg bg-gray-800 text-gray-300 text-sm hover:bg-gray-700 border border-gray-700"
            >
              Limpar
            </button>
            <button
              onClick={cropAndProceed}
              className="px-4 py-1.5 rounded-lg bg-violet-600 text-white text-sm font-medium hover:bg-violet-500"
            >
              Confirmar
            </button>
          </div>
        </div>
      )}

      {/* Botão cancelar */}
      <button
        onClick={handleCancel}
        className="absolute top-4 right-4 px-4 py-2 rounded-lg bg-gray-900/90 border border-gray-700 text-gray-300 text-sm hover:bg-gray-800 backdrop-blur-sm"
      >
        Cancelar (Esc)
      </button>
    </div>
  );
}
